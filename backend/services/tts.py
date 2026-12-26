from __future__ import annotations

import asyncio
import importlib.util
import inspect
import json
import logging
import os
import re
import shutil
import tempfile
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import httpx

from config import MEDIA_DIR, PROJECT_ROOT, settings
from models import AppRuntimeConfig

logger = logging.getLogger(__name__)

_LOCAL_TTS_LOCK = asyncio.Lock()
_MLX_F5_COMPAT_APPLIED = False
_MARKDOWN_CLEAN_RE = re.compile(r"[*_`#>\[\]]+")
_ELEVENLABS_API_BASE = "https://api.elevenlabs.io/v1"

F5_SAMPLE_RATE = 24_000
MAX_F5_REF_SECONDS = 10.0
F5_MAX_TOTAL_SECONDS = 41.5
F5_CHUNK_SILENCE_SECONDS = 0.12

DEFAULT_ELEVENLABS_MODEL_ID = "eleven_flash_v2_5"
DEFAULT_ELEVENLABS_STABILITY = 0.40
DEFAULT_ELEVENLABS_SIMILARITY_BOOST = 0.85
DEFAULT_ELEVENLABS_STYLE = 0.0
DEFAULT_ELEVENLABS_USE_SPEAKER_BOOST = True
DEFAULT_ELEVENLABS_SPEED = 1.0


class TTSError(RuntimeError):
    """Raised when voice synthesis fails or a TTS backend is misconfigured."""


def _read_dotenv_key(env_path: Path, key: str) -> str:
    """Safely parse a single key from a `.env` file without mutating os.environ or logging values."""
    try:
        if not env_path.is_file():
            return ""
        raw_text = env_path.read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""

    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export ") :].strip()
        if "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() != key:
            continue
        val = v.strip()
        if len(val) >= 2 and val[0] == val[-1] and val[0] in ("'", '"'):
            val = val[1:-1]
        elif " #" in val:
            val = val.split(" #", 1)[0].strip()
        return val.strip()
    return ""


def resolve_elevenlabs_api_key(override: str | None = None) -> str:
    """
    Resolve the ElevenLabs API key dynamically:
    1. Explicit `override` (if non-empty)
    2. Live `PROJECT_ROOT / ".env"` (`ELEVENLABS_API_KEY=...`, picks up keys written after startup)
    3. `os.environ.get("ELEVENLABS_API_KEY")`
    4. Cached `settings.elevenlabs_api_key`
    """
    if override and override.strip():
        return override.strip()

    dotenv_val = _read_dotenv_key(PROJECT_ROOT / ".env", "ELEVENLABS_API_KEY")
    if dotenv_val:
        return dotenv_val

    env_val = os.environ.get("ELEVENLABS_API_KEY", "").strip()
    if env_val:
        return env_val

    return (settings.elevenlabs_api_key or "").strip()


def _extract_elevenlabs_error_detail(resp: httpx.Response) -> str:
    try:
        data = resp.json()
        if isinstance(data, dict):
            detail = data.get("detail")
            if isinstance(detail, dict):
                msg = detail.get("message") or detail.get("status")
                if msg:
                    return str(msg)
            elif isinstance(detail, str) and detail.strip():
                return detail.strip()
            elif isinstance(detail, list) and detail:
                return str(detail[0])
            if data.get("message"):
                return str(data["message"])
    except ValueError:
        pass
    return (resp.text or "").strip()[:350] or f"HTTP {resp.status_code}"


def _clamp_float(value: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, float(value)))


def _cfg_float(cfg: Any, attr: str, default: float) -> float:
    val = getattr(cfg, attr, None)
    if val is None:
        return default
    try:
        return float(val)
    except (TypeError, ValueError):
        return default


def _cfg_bool(cfg: Any, attr: str, default: bool) -> bool:
    val = getattr(cfg, attr, None)
    if val is None:
        return default
    return bool(val)


def _clean_text_for_speech(text: str) -> str:
    cleaned = _MARKDOWN_CLEAN_RE.sub("", text or "")
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if cleaned and cleaned[-1] not in ".!?;:":
        cleaned += "."
    return cleaned


def _resolve_existing_path(path_like: Path | str | None) -> Path | None:
    if path_like is None:
        return None
    raw = Path(path_like)
    if raw.is_file():
        return raw
    if not raw.is_absolute():
        for base in (MEDIA_DIR, PROJECT_ROOT):
            candidate = base / raw
            if candidate.is_file():
                return candidate
    return None


def _is_24khz_mono_wav(path: Path) -> bool:
    if path.suffix.lower() != ".wav":
        return False
    try:
        import soundfile as sf

        info = sf.info(str(path))
        return info.samplerate == F5_SAMPLE_RATE and info.channels == 1
    except Exception:
        return False


def _wav_duration_seconds(path: Path | None) -> float:
    if path is None or not path.is_file():
        return 0.0
    try:
        import soundfile as sf

        info = sf.info(str(path))
        if info.samplerate > 0:
            return float(info.frames) / float(info.samplerate)
    except Exception:
        pass
    return 0.0


def _trim_audio_to_24k_mono_sync(
    src_wav: Path,
    dst_wav: Path,
    max_seconds: float = MAX_F5_REF_SECONDS,
) -> tuple[float, float, bool]:
    """
    Read `src_wav`, ensure strictly 1D float32 mono at 24kHz, trim leading silence when
    over `max_seconds`, slice to at most `max_seconds`, and write `dst_wav`.
    Returns `(original_duration_s, output_duration_s, was_trimmed)`.
    """
    import numpy as np
    import soundfile as sf

    audio, sr = sf.read(str(src_wav), dtype="float32", always_2d=False)
    audio = np.asarray(audio, dtype=np.float32)
    if audio.ndim > 1:
        audio = np.mean(audio, axis=1, dtype=np.float32)
    audio = np.ascontiguousarray(audio, dtype=np.float32)

    if sr <= 0 or audio.size == 0:
        return 0.0, 0.0, False

    if sr != F5_SAMPLE_RATE:
        target_len = max(1, int(round(audio.size * (F5_SAMPLE_RATE / float(sr)))))
        old_x = np.linspace(0.0, 1.0, num=audio.size, endpoint=False)
        new_x = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        audio = np.interp(new_x, old_x, audio).astype(np.float32)
        sr = F5_SAMPLE_RATE

    orig_duration = float(audio.size) / float(sr)
    max_samples = int(round(max_seconds * sr))
    was_trimmed = audio.size > max_samples

    if was_trimmed:
        start_sample = 0
        frame_len = max(1, int(round(sr * 0.02)))  # 20ms RMS analysis frames
        n_frames = audio.size // frame_len
        if n_frames > 0:
            frames = audio[: n_frames * frame_len].reshape(n_frames, frame_len)
            frame_rms = np.sqrt(np.mean(frames * frames, axis=1))
            peak_rms = float(np.max(frame_rms))
            if peak_rms > 0.0:
                threshold = max(0.005, peak_rms * 0.08)
                active = np.flatnonzero(frame_rms >= threshold)
                if active.size > 0:
                    candidate_start = max(0, int(active[0]) * frame_len - int(round(sr * 0.1)))
                    # Only advance start if enough audio remains after leading silence
                    min_remaining = min(max_samples, int(round(sr * 3.0)))
                    if audio.size - candidate_start >= min_remaining:
                        start_sample = candidate_start
        audio = audio[start_sample : start_sample + max_samples]

    out_duration = float(audio.size) / float(sr)
    sf.write(str(dst_wav), audio, F5_SAMPLE_RATE, subtype="PCM_16")
    return orig_duration, out_duration, was_trimmed


def _chunk_text_for_f5(text: str, max_chars: int = 160) -> list[str]:
    """
    Split text into natural sentence/clause chunks <= `max_chars` so each F5-TTS pass
    stays comfortably within ~12-15s of speech and well inside the 4096-frame limit.
    """
    clean = (text or "").strip()
    if not clean:
        return []

    def _split_long_segment(segment: str) -> list[str]:
        seg = segment.strip()
        if len(seg) <= max_chars:
            return [seg] if seg else []

        # Try splitting on clause delimiters first (, ; : — -)
        clauses = [c.strip() for c in re.split(r"(?<=[,;:])\s+|\s+[—-]\s+", seg) if c.strip()]
        if len(clauses) > 1:
            packed: list[str] = []
            buf = ""
            for clause in clauses:
                candidate = f"{buf} {clause}".strip() if buf else clause
                if len(candidate) <= max_chars:
                    buf = candidate
                else:
                    if buf:
                        packed.append(buf)
                    if len(clause) <= max_chars:
                        buf = clause
                    else:
                        packed.extend(_split_by_words(clause))
                        buf = ""
            if buf:
                packed.append(buf)
            return packed

        return _split_by_words(seg)

    def _split_by_words(segment: str) -> list[str]:
        words = segment.split()
        out: list[str] = []
        buf = ""
        for w in words:
            candidate = f"{buf} {w}".strip() if buf else w
            if len(candidate) <= max_chars or not buf:
                buf = candidate
            else:
                out.append(buf)
                buf = w
        if buf:
            out.append(buf)
        return out

    sentences = [s.strip() for s in re.split(r"(?<=[.!?;:])\s+", clean) if s.strip()]
    if not sentences:
        sentences = [clean]

    chunks: list[str] = []
    current = ""
    for sent in sentences:
        if len(sent) > max_chars:
            if current:
                chunks.append(current)
                current = ""
            chunks.extend(_split_long_segment(sent))
            continue

        candidate = f"{current} {sent}".strip() if current else sent
        if len(candidate) <= max_chars:
            current = candidate
        else:
            if current:
                chunks.append(current)
            current = sent

    if current:
        chunks.append(current)

    final_chunks: list[str] = []
    for ch in chunks:
        ch = ch.strip()
        if not ch:
            continue
        if ch[-1] not in ".!?;:":
            ch += "."
        final_chunks.append(ch)
    return final_chunks


def _estimate_f5_total_duration(
    chunk: str,
    ref_duration: float,
    ref_text: str,
    speed: float = 1.0,
) -> float:
    """
    Compute explicit total duration (ref_audio + generated speech) in seconds so
    `f5_tts_mlx` never collapses to 1 mel frame (~85ms) when `ref_text` is empty or short.
    """
    eff_speed = max(0.5, float(speed or 1.0))
    base_sec = max(2.2, len(chunk) / (13.0 * eff_speed) + 0.75)

    clean_ref = (ref_text or "").strip()
    if len(clean_ref) >= 12 and ref_duration > 0.5:
        ratio_sec = ref_duration * (len(chunk) / float(len(clean_ref))) / eff_speed
        clamped_ratio = max(base_sec * 0.75, min(base_sec * 1.45, ratio_sec))
        gen_seconds = 0.5 * base_sec + 0.5 * clamped_ratio
    else:
        gen_seconds = base_sec

    min_total = min(F5_MAX_TOTAL_SECONDS, ref_duration + 2.0)
    total_sec = min(F5_MAX_TOTAL_SECONDS, ref_duration + gen_seconds)
    return float(max(min_total, total_sec))


def _scale_ref_text_for_trim(
    ref_text: str,
    orig_duration: float,
    trimmed_duration: float,
) -> str:
    """Proportionally truncate a long transcript at word boundaries when reference audio was trimmed."""
    clean = (ref_text or "").strip()
    if not clean:
        return ""
    if trimmed_duration <= 0.0:
        return clean

    words = clean.split()
    if not words:
        return ""

    max_reasonable_words = max(1, int(round(trimmed_duration * 3.5)))
    if orig_duration > trimmed_duration:
        fraction = max(0.05, min(1.0, trimmed_duration / orig_duration))
        prop_words = max(1, int(round(len(words) * fraction)))
        keep_count = min(len(words), prop_words, max_reasonable_words)
    else:
        keep_count = min(len(words), max_reasonable_words)

    scaled = " ".join(words[:keep_count]).rstrip(",;:-")
    return scaled.strip()


async def normalize_reference_audio(src_path: Path, dst_wav_path: Path) -> Path:
    """
    Convert an uploaded or recorded reference voice sample to 24kHz mono 16-bit PCM WAV
    via `ffmpeg` (optimal for F5-TTS MLX), falling back to a direct copy if `ffmpeg` is
    unavailable or the source cannot be decoded.
    """
    src = Path(src_path)
    dst = Path(dst_wav_path)
    dst.parent.mkdir(parents=True, exist_ok=True)

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        if src.resolve() != dst.resolve():
            shutil.copyfile(src, dst)
        return dst

    same_file = src.exists() and dst.exists() and src.resolve() == dst.resolve()
    target = dst.with_name(f"{dst.stem}.norm.tmp.wav") if same_file else dst

    proc = await asyncio.create_subprocess_exec(
        ffmpeg_bin,
        "-y",
        "-i",
        str(src),
        "-ac",
        "1",
        "-ar",
        "24000",
        "-sample_fmt",
        "s16",
        str(target),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    _, stderr_bytes = await proc.communicate()

    if proc.returncode == 0 and target.is_file() and target.stat().st_size > 0:
        if same_file:
            os.replace(target, dst)
        return dst

    if same_file and target.exists():
        target.unlink(missing_ok=True)

    logger.warning(
        "ffmpeg audio normalization failed (rc=%s), copying raw file instead: %s",
        proc.returncode,
        stderr_bytes.decode("utf-8", errors="replace")[:300],
    )
    if src.resolve() != dst.resolve():
        shutil.copyfile(src, dst)
    return dst


class BaseTTSProvider(ABC):
    name: str = "base"

    @abstractmethod
    async def synthesize(
        self,
        text: str,
        output_path: Path,
        ref_audio_path: Path | None = None,
        ref_text: str = "",
        voice_id: str = "",
    ) -> Path | None:
        """Synthesize spoken audio and return the actual saved audio Path, or None if disabled."""


class DisabledTTSProvider(BaseTTSProvider):
    name = "disabled"

    async def synthesize(
        self,
        text: str,
        output_path: Path,
        ref_audio_path: Path | None = None,
        ref_text: str = "",
        voice_id: str = "",
    ) -> Path | None:
        del text, output_path, ref_audio_path, ref_text, voice_id
        return None


def _ensure_mlx_f5_compat() -> None:
    """
    Idempotent runtime compatibility shim for `f5-tts-mlx==0.2.6` on `mlx>=0.33`.
    Newer MLX versions strictly require Python `int` elements in `shape: Sequence[int]`
    and Python `float` for `scaled_dot_product_attention(..., scale=...)`, whereas
    `f5_tts_mlx` passes 0-D `mx.array` scalars inside shape tuples (e.g., `cfm.py:372`).
    """
    global _MLX_F5_COMPAT_APPLIED
    if _MLX_F5_COMPAT_APPLIED:
        return

    import mlx.core as mx

    def _coerce_shape(shape: Any) -> Any:
        if isinstance(shape, mx.array):
            return (int(shape.item()),)
        if isinstance(shape, (tuple, list)):
            if any(isinstance(d, mx.array) for d in shape):
                return tuple(
                    int(d.item()) if isinstance(d, mx.array) else int(d)
                    for d in shape
                )
        return shape

    def _wrap_shape_arg(fn: Any) -> Any:
        if getattr(fn, "_lifepaths_mlx_compat", False):
            return fn

        def _wrapped(*args: Any, **kwargs: Any) -> Any:
            if args:
                coerced = _coerce_shape(args[0])
                if coerced is not args[0]:
                    args = (coerced, *args[1:])
            elif "shape" in kwargs:
                coerced = _coerce_shape(kwargs["shape"])
                if coerced is not kwargs["shape"]:
                    kwargs = {**kwargs, "shape": coerced}
            return fn(*args, **kwargs)

        _wrapped._lifepaths_mlx_compat = True  # type: ignore[attr-defined]
        return _wrapped

    mx.random.normal = _wrap_shape_arg(mx.random.normal)
    mx.zeros = _wrap_shape_arg(mx.zeros)
    mx.ones = _wrap_shape_arg(mx.ones)
    mx.full = _wrap_shape_arg(mx.full)

    if hasattr(mx, "fast") and hasattr(mx.fast, "scaled_dot_product_attention"):
        orig_sdpa = mx.fast.scaled_dot_product_attention
        if not getattr(orig_sdpa, "_lifepaths_mlx_compat", False):

            def _wrapped_sdpa(*args: Any, **kwargs: Any) -> Any:
                if "scale" in kwargs and isinstance(kwargs["scale"], mx.array):
                    kwargs = {**kwargs, "scale": float(kwargs["scale"].item())}
                elif len(args) >= 4 and isinstance(args[3], mx.array):
                    args_list = list(args)
                    args_list[3] = float(args_list[3].item())
                    args = tuple(args_list)
                return orig_sdpa(*args, **kwargs)

            _wrapped_sdpa._lifepaths_mlx_compat = True  # type: ignore[attr-defined]
            mx.fast.scaled_dot_product_attention = _wrapped_sdpa

    _MLX_F5_COMPAT_APPLIED = True


class LocalF5TTSProvider(BaseTTSProvider):
    """
    Apple Silicon native zero-shot voice cloning TTS provider.
    Prefers `f5_tts_mlx` (MLX on unified M1-M4 memory) and falls back to `f5-tts_infer-cli`
    (PyTorch MPS) when available.
    """

    name = "f5_tts"

    def __init__(
        self,
        quantization: int | None = None,
        speed: float | None = None,
    ) -> None:
        self.quantization = settings.f5_tts_quantization if quantization is None else quantization
        self.speed = settings.f5_tts_speed if speed is None else speed
        self._last_orig_ref_duration: float = 0.0

    async def _prepare_ref_wav(
        self, ref_audio_path: Path | None
    ) -> tuple[Path | None, Path | None, bool]:
        """
        Ensure reference audio is strictly 24kHz mono WAV and <= `MAX_F5_REF_SECONDS` (12.0s)
        so `f5_tts_mlx` stays well inside its 4096-frame `max_duration` limit.
        Never mutates the original stored reference file.
        Returns `(usable_wav_path, temp_file_to_cleanup_or_None, was_trimmed)`.
        """
        resolved = _resolve_existing_path(ref_audio_path)
        if resolved is None:
            return None, None, False

        working_wav = resolved
        cleanup_tmp: Path | None = None

        if not _is_24khz_mono_wav(resolved):
            fd, tmp_name = tempfile.mkstemp(prefix="lifepaths_ref_", suffix=".wav")
            os.close(fd)
            cleanup_tmp = Path(tmp_name)
            await normalize_reference_audio(resolved, cleanup_tmp)
            working_wav = cleanup_tmp

        try:
            import soundfile as sf

            info = await asyncio.to_thread(sf.info, str(working_wav))
            duration = (float(info.frames) / float(info.samplerate)) if info.samplerate > 0 else 0.0
            needs_trim = duration > MAX_F5_REF_SECONDS
            needs_format_fix = info.samplerate != F5_SAMPLE_RATE or info.channels != 1
        except Exception as exc:
            logger.warning("Could not inspect reference WAV %s (%s); passing as-is.", working_wav, exc)
            return working_wav, cleanup_tmp, False

        if not needs_trim and not needs_format_fix:
            return working_wav, cleanup_tmp, False

        if cleanup_tmp is not None:
            dst_wav = cleanup_tmp
        else:
            fd, trim_name = tempfile.mkstemp(prefix="lifepaths_ref_trim_", suffix=".wav")
            os.close(fd)
            dst_wav = Path(trim_name)
            cleanup_tmp = dst_wav

        orig_dur, out_dur, was_trimmed = await asyncio.to_thread(
            _trim_audio_to_24k_mono_sync,
            working_wav,
            dst_wav,
            MAX_F5_REF_SECONDS,
        )
        self._last_orig_ref_duration = orig_dur
        if was_trimmed:
            logger.info(
                "Trimmed F5-TTS reference audio from %.2fs to %.2fs (max %.1fs).",
                orig_dur,
                out_dur,
                MAX_F5_REF_SECONDS,
            )
        return dst_wav, cleanup_tmp, was_trimmed

    def _run_f5_tts_mlx_sync(
        self,
        text: str,
        output_path: Path,
        ref_wav: Path | None,
        ref_text: str,
    ) -> Path:
        _ensure_mlx_f5_compat()
        import numpy as np
        import soundfile as sf
        from f5_tts_mlx.generate import generate as f5_generate

        sig = inspect.signature(f5_generate)
        params = sig.parameters
        eff_speed = float(self.speed) if self.speed else 1.0
        clean_ref_text = (ref_text or "").strip()

        ref_duration = (
            _wav_duration_seconds(ref_wav)
            if (ref_wav is not None and ref_wav.is_file())
            else 5.33
        )
        if ref_duration <= 0.0:
            ref_duration = 5.33

        chunks = _chunk_text_for_f5(text, max_chars=160)
        if not chunks:
            raise TTSError("No speakable text provided to f5_tts_mlx.")

        def _synth_one_chunk(chunk_text: str, target_wav: Path) -> None:
            kwargs: dict[str, Any] = {}
            if "generation_text" in params:
                kwargs["generation_text"] = chunk_text
            elif "text" in params:
                kwargs["text"] = chunk_text
            else:
                kwargs["generation_text"] = chunk_text

            if "output_path" in params:
                kwargs["output_path"] = str(target_wav)

            if "duration" in params:
                kwargs["duration"] = _estimate_f5_total_duration(
                    chunk=chunk_text,
                    ref_duration=ref_duration,
                    ref_text=clean_ref_text,
                    speed=eff_speed,
                )

            if ref_wav is not None and ref_wav.is_file():
                if "ref_audio_path" in params:
                    kwargs["ref_audio_path"] = str(ref_wav)
                elif "ref_audio" in params:
                    kwargs["ref_audio"] = str(ref_wav)

                if "ref_audio_text" in params:
                    kwargs["ref_audio_text"] = clean_ref_text
                elif "ref_text" in params:
                    kwargs["ref_text"] = clean_ref_text

            if self.quantization in (4, 8):
                if "quantization_bits" in params:
                    kwargs["quantization_bits"] = self.quantization
                elif "quantization" in params:
                    kwargs["quantization"] = self.quantization

            if "speed" in params and eff_speed:
                kwargs["speed"] = eff_speed

            result = f5_generate(**kwargs)
            if not target_wav.is_file() and result is not None:
                try:
                    audio_arr = np.asarray(result, dtype=np.float32)
                    sf.write(str(target_wav), audio_arr, F5_SAMPLE_RATE, subtype="PCM_16")
                except Exception as exc:
                    raise TTSError(f"f5_tts_mlx generated audio but failed to write WAV: {exc}") from exc

            if not target_wav.is_file() or target_wav.stat().st_size == 0:
                raise TTSError("f5_tts_mlx finished without producing an audio chunk.")

        if len(chunks) == 1:
            _synth_one_chunk(chunks[0], output_path)
        else:
            silence_gap = np.zeros(
                int(round(F5_CHUNK_SILENCE_SECONDS * F5_SAMPLE_RATE)), dtype=np.float32
            )
            segments: list[np.ndarray] = []
            with tempfile.TemporaryDirectory(prefix="lifepaths_f5_chunks_") as tmp_dir:
                tmp_root = Path(tmp_dir)
                for idx, chunk_text in enumerate(chunks):
                    chunk_wav = tmp_root / f"chunk_{idx:03d}.wav"
                    _synth_one_chunk(chunk_text, chunk_wav)
                    wave_arr, sr = sf.read(str(chunk_wav), dtype="float32", always_2d=False)
                    wave_arr = np.asarray(wave_arr, dtype=np.float32)
                    if wave_arr.ndim > 1:
                        wave_arr = np.mean(wave_arr, axis=1, dtype=np.float32)
                    if sr != F5_SAMPLE_RATE and wave_arr.size > 0 and sr > 0:
                        target_len = max(1, int(round(wave_arr.size * (F5_SAMPLE_RATE / float(sr)))))
                        old_x = np.linspace(0.0, 1.0, num=wave_arr.size, endpoint=False)
                        new_x = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
                        wave_arr = np.interp(new_x, old_x, wave_arr).astype(np.float32)
                    if wave_arr.size > 0:
                        if segments:
                            segments.append(silence_gap)
                        segments.append(wave_arr)

            if not segments:
                raise TTSError("f5_tts_mlx produced no audio across chunks.")
            combined = np.concatenate(segments, axis=0)
            sf.write(str(output_path), combined, F5_SAMPLE_RATE, subtype="PCM_16")

        if not output_path.is_file() or output_path.stat().st_size == 0:
            raise TTSError("f5_tts_mlx finished without producing an audio file.")

        out_duration = _wav_duration_seconds(output_path)
        if out_duration < 0.5:
            raise TTSError(
                f"f5_tts_mlx produced an unexpectedly short audio clip ({out_duration:.3f}s)."
            )
        return output_path

    async def _run_f5_cli(
        self,
        cli_bin: str,
        text: str,
        output_path: Path,
        ref_wav: Path | None,
        ref_text: str,
    ) -> Path:
        args = [
            cli_bin,
            "--gen_text",
            text,
            "--output_dir",
            str(output_path.parent),
            "--output_file",
            output_path.name,
        ]
        if ref_wav is not None and ref_wav.is_file():
            args.extend(["--ref_audio", str(ref_wav)])
            if ref_text.strip():
                args.extend(["--ref_text", ref_text.strip()])

        env = os.environ.copy()
        env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"

        proc = await asyncio.create_subprocess_exec(
            *args,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            env=env,
        )
        stdout_bytes, stderr_bytes = await proc.communicate()
        if proc.returncode != 0 or not output_path.is_file():
            err_detail = (stderr_bytes or stdout_bytes).decode("utf-8", errors="replace")[:500]
            raise TTSError(f"f5-tts_infer-cli failed (rc={proc.returncode}): {err_detail}")
        return output_path

    async def synthesize(
        self,
        text: str,
        output_path: Path,
        ref_audio_path: Path | None = None,
        ref_text: str = "",
        voice_id: str = "",
    ) -> Path | None:
        del voice_id
        cleaned_text = _clean_text_for_speech(text)
        if not cleaned_text:
            return None

        target_path = Path(output_path)
        if target_path.suffix.lower() != ".wav":
            target_path = target_path.with_suffix(".wav")
        target_path.parent.mkdir(parents=True, exist_ok=True)

        has_mlx = importlib.util.find_spec("f5_tts_mlx") is not None
        cli_bin = shutil.which("f5-tts_infer-cli")

        if not has_mlx and not cli_bin:
            raise TTSError(
                "Local F5-TTS is not installed (`f5_tts_mlx` and `f5-tts_infer-cli` were not found). "
                "Run `./scripts/setup_apple_silicon_ml.sh` to install native Apple Silicon voice "
                "cloning, or switch TTS Provider to ElevenLabs or Disabled in Settings."
            )

        self._last_orig_ref_duration = 0.0
        ref_wav, cleanup_tmp, was_trimmed = await self._prepare_ref_wav(ref_audio_path)
        effective_ref_text = (ref_text or "").strip()
        if was_trimmed and effective_ref_text:
            orig_duration = self._last_orig_ref_duration or _wav_duration_seconds(
                _resolve_existing_path(ref_audio_path)
            )
            trimmed_duration = _wav_duration_seconds(ref_wav) or MAX_F5_REF_SECONDS
            effective_ref_text = _scale_ref_text_for_trim(
                effective_ref_text,
                orig_duration=orig_duration,
                trimmed_duration=trimmed_duration,
            )
        try:
            async with _LOCAL_TTS_LOCK:
                if has_mlx:
                    try:
                        return await asyncio.to_thread(
                            self._run_f5_tts_mlx_sync,
                            cleaned_text,
                            target_path,
                            ref_wav,
                            effective_ref_text,
                        )
                    except Exception as exc:
                        if cli_bin:
                            logger.warning(
                                "f5_tts_mlx failed (%s); falling back to f5-tts_infer-cli.", exc
                            )
                        else:
                            raise TTSError(f"Local F5-TTS MLX synthesis failed: {exc}") from exc

                assert cli_bin is not None
                return await self._run_f5_cli(
                    cli_bin=cli_bin,
                    text=cleaned_text,
                    output_path=target_path,
                    ref_wav=ref_wav,
                    ref_text=effective_ref_text,
                )
        finally:
            if cleanup_tmp is not None:
                cleanup_tmp.unlink(missing_ok=True)


class ElevenLabsProvider(BaseTTSProvider):
    """Cloud voice synthesis via ElevenLabs REST API with full Voice Lab & accent tuning."""

    name = "elevenlabs"

    def __init__(
        self,
        api_key: str | None = None,
        default_voice_id: str | None = None,
        model_id: str | None = None,
        stability: float = DEFAULT_ELEVENLABS_STABILITY,
        similarity_boost: float = DEFAULT_ELEVENLABS_SIMILARITY_BOOST,
        style: float = DEFAULT_ELEVENLABS_STYLE,
        use_speaker_boost: bool = DEFAULT_ELEVENLABS_USE_SPEAKER_BOOST,
        speed: float = DEFAULT_ELEVENLABS_SPEED,
    ) -> None:
        self._explicit_api_key = api_key
        self.default_voice_id = (
            default_voice_id if default_voice_id is not None else settings.elevenlabs_voice_id
        ).strip()
        self.model_id = (model_id or DEFAULT_ELEVENLABS_MODEL_ID).strip()
        self.stability = _clamp_float(stability, 0.0, 1.0)
        self.similarity_boost = _clamp_float(similarity_boost, 0.0, 1.0)
        self.style = _clamp_float(style, 0.0, 1.0)
        self.use_speaker_boost = bool(use_speaker_boost)
        self.speed = _clamp_float(speed, 0.7, 1.2)

    @property
    def api_key(self) -> str:
        if self._explicit_api_key is not None:
            return self._explicit_api_key.strip()
        return resolve_elevenlabs_api_key()

    async def synthesize(
        self,
        text: str,
        output_path: Path,
        ref_audio_path: Path | None = None,
        ref_text: str = "",
        voice_id: str = "",
        model_id: str | None = None,
        stability: float | None = None,
        similarity_boost: float | None = None,
        style: float | None = None,
        use_speaker_boost: bool | None = None,
        speed: float | None = None,
    ) -> Path | None:
        del ref_audio_path, ref_text
        cleaned_text = _clean_text_for_speech(text)
        if not cleaned_text:
            return None

        resolved_key = self.api_key
        if not resolved_key:
            raise TTSError(
                "ELEVENLABS_API_KEY is not configured. Add it to `.env` (or run ElevenLabs "
                "onboard init), or switch TTS Provider to Local F5-TTS or Disabled in Settings."
            )

        resolved_voice = (voice_id or self.default_voice_id).strip()
        if not resolved_voice:
            raise TTSError(
                "No ElevenLabs Voice ID configured. Clone or pick a voice in Voice Lab, "
                "set it in your Life Story profile, or configure ELEVENLABS_VOICE_ID in `.env`."
            )

        eff_model_id = (model_id or self.model_id or DEFAULT_ELEVENLABS_MODEL_ID).strip()
        eff_stability = _clamp_float(self.stability if stability is None else stability, 0.0, 1.0)
        eff_similarity = _clamp_float(
            self.similarity_boost if similarity_boost is None else similarity_boost, 0.0, 1.0
        )
        eff_style = _clamp_float(self.style if style is None else style, 0.0, 1.0)
        eff_speaker_boost = (
            self.use_speaker_boost if use_speaker_boost is None else bool(use_speaker_boost)
        )
        eff_speed = _clamp_float(self.speed if speed is None else speed, 0.7, 1.2)

        mp3_path = Path(output_path).with_suffix(".mp3")
        mp3_path.parent.mkdir(parents=True, exist_ok=True)

        url = f"{_ELEVENLABS_API_BASE}/text-to-speech/{resolved_voice}"
        headers = {
            "xi-api-key": resolved_key,
            "Accept": "audio/mpeg",
            "Content-Type": "application/json",
        }
        voice_settings: dict[str, Any] = {
            "stability": eff_stability,
            "similarity_boost": eff_similarity,
            "style": eff_style,
            "use_speaker_boost": eff_speaker_boost,
            "speed": eff_speed,
        }
        payload: dict[str, Any] = {
            "text": cleaned_text,
            "model_id": eff_model_id,
            "voice_settings": voice_settings,
        }

        try:
            async with httpx.AsyncClient(timeout=60.0) as client:
                resp = await client.post(url, headers=headers, json=payload)
                if resp.status_code in (400, 422) and "speed" in (resp.text or "").lower():
                    retry_settings = {k: v for k, v in voice_settings.items() if k != "speed"}
                    retry_payload = {**payload, "voice_settings": retry_settings}
                    resp = await client.post(url, headers=headers, json=retry_payload)
        except httpx.HTTPError as exc:
            raise TTSError(f"ElevenLabs request failed: {exc}") from exc

        if resp.status_code >= 400:
            detail = _extract_elevenlabs_error_detail(resp)
            raise TTSError(f"ElevenLabs API returned HTTP {resp.status_code}: {detail}")

        mp3_path.write_bytes(resp.content)
        return mp3_path


# ---------------------------------------------------------------------------
# ElevenLabs Voice Lab Helpers
# ---------------------------------------------------------------------------


async def list_elevenlabs_voices(api_key: str | None = None) -> list[dict[str, Any]]:
    """Fetch voices from ElevenLabs (`GET /v1/voices`), returning cloned voices first."""
    resolved_key = resolve_elevenlabs_api_key(api_key)
    if not resolved_key:
        raise TTSError(
            "ELEVENLABS_API_KEY is not configured. Add it to `.env` to browse or clone ElevenLabs voices."
        )

    headers = {
        "xi-api-key": resolved_key,
        "Accept": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(f"{_ELEVENLABS_API_BASE}/voices", headers=headers)
    except httpx.HTTPError as exc:
        raise TTSError(f"Failed to list ElevenLabs voices: {exc}") from exc

    if resp.status_code >= 400:
        detail = _extract_elevenlabs_error_detail(resp)
        raise TTSError(f"ElevenLabs voices request failed (HTTP {resp.status_code}): {detail}")

    try:
        body = resp.json()
    except ValueError as exc:
        raise TTSError("ElevenLabs voices endpoint returned invalid JSON.") from exc

    raw_voices = body.get("voices", []) if isinstance(body, dict) else []
    voices: list[dict[str, Any]] = []
    for item in raw_voices:
        if not isinstance(item, dict):
            continue
        vid = str(item.get("voice_id") or "").strip()
        if not vid:
            continue
        raw_labels = item.get("labels")
        labels = (
            {str(k): str(v) for k, v in raw_labels.items() if v is not None}
            if isinstance(raw_labels, dict)
            else {}
        )
        preview = item.get("preview_url")
        voices.append(
            {
                "voice_id": vid,
                "name": str(item.get("name") or "").strip(),
                "category": str(item.get("category") or "").strip(),
                "description": str(item.get("description") or "").strip(),
                "labels": labels,
                "preview_url": str(preview).strip() if preview else None,
            }
        )

    def _voice_sort_key(voice: dict[str, Any]) -> tuple[int, str]:
        cat = voice["category"].lower()
        if cat in ("cloned", "instant", "professional"):
            rank = 0
        elif cat == "generated":
            rank = 1
        else:
            rank = 2
        return (rank, voice["name"].lower())

    voices.sort(key=_voice_sort_key)
    return voices


async def get_elevenlabs_subscription(api_key: str | None = None) -> dict[str, Any] | None:
    """
    Fetch ElevenLabs subscription quota (`GET /v1/user/subscription`).
    Returns None cleanly if unconfigured, unauthorized, or unreachable.
    """
    resolved_key = resolve_elevenlabs_api_key(api_key)
    if not resolved_key:
        return None

    headers = {
        "xi-api-key": resolved_key,
        "Accept": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(f"{_ELEVENLABS_API_BASE}/user/subscription", headers=headers)
        if resp.status_code != 200:
            return None
        data = resp.json()
        if not isinstance(data, dict):
            return None
    except Exception:
        return None

    char_count = int(data.get("character_count") or 0)
    char_limit = int(data.get("character_limit") or 0)
    remaining = max(0, char_limit - char_count)
    reset_raw = data.get("next_character_count_reset_unix")
    reset_unix = int(reset_raw) if reset_raw is not None else None

    return {
        "tier": str(data.get("tier") or "free"),
        "character_count": char_count,
        "character_limit": char_limit,
        "remaining_characters": remaining,
        "next_character_count_reset_unix": reset_unix,
    }


async def create_elevenlabs_instant_voice(
    name: str,
    files: list[tuple[str, bytes, str]],
    description: str = "",
    accent: str = "",
    remove_background_noise: bool = False,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Create an ElevenLabs Instant Voice Clone (`POST /v1/voices/add`) from 1+ audio samples."""
    resolved_key = resolve_elevenlabs_api_key(api_key)
    if not resolved_key:
        raise TTSError(
            "ELEVENLABS_API_KEY is not configured. Add it to `.env` before cloning a voice."
        )

    clean_name = (name or "").strip()
    if not clean_name:
        raise TTSError("Voice name is required to clone a voice.")
    if not files:
        raise TTSError("At least one audio sample is required to clone a voice.")

    form_data: dict[str, str] = {
        "name": clean_name,
        "remove_background_noise": "true" if remove_background_noise else "false",
    }
    if description and description.strip():
        form_data["description"] = description.strip()
    if accent and accent.strip():
        form_data["labels"] = json.dumps({"accent": accent.strip()})

    multipart_files = [
        ("files", (filename or f"sample_{idx + 1}.wav", content, content_type or "audio/wav"))
        for idx, (filename, content, content_type) in enumerate(files)
    ]
    headers = {
        "xi-api-key": resolved_key,
        "Accept": "application/json",
    }

    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            resp = await client.post(
                f"{_ELEVENLABS_API_BASE}/voices/add",
                headers=headers,
                data=form_data,
                files=multipart_files,
            )
    except httpx.HTTPError as exc:
        raise TTSError(f"ElevenLabs voice clone request failed: {exc}") from exc

    if resp.status_code >= 400:
        detail = _extract_elevenlabs_error_detail(resp)
        raise TTSError(f"ElevenLabs voice clone failed (HTTP {resp.status_code}): {detail}")

    try:
        body = resp.json()
    except ValueError as exc:
        raise TTSError("ElevenLabs voice clone endpoint returned invalid JSON.") from exc

    voice_id = str(body.get("voice_id") or "").strip() if isinstance(body, dict) else ""
    if not voice_id:
        raise TTSError("ElevenLabs voice clone succeeded but returned no voice_id.")

    return {
        "voice_id": voice_id,
        "name": clean_name,
        "requires_verification": bool(body.get("requires_verification", False)),
    }


async def delete_elevenlabs_voice(voice_id: str, api_key: str | None = None) -> bool:
    """Delete a custom/cloned ElevenLabs voice (`DELETE /v1/voices/{voice_id}`)."""
    resolved_key = resolve_elevenlabs_api_key(api_key)
    if not resolved_key:
        raise TTSError("ELEVENLABS_API_KEY is not configured.")

    clean_voice_id = (voice_id or "").strip()
    if not clean_voice_id:
        raise TTSError("voice_id is required to delete a voice.")

    headers = {
        "xi-api-key": resolved_key,
        "Accept": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.delete(
                f"{_ELEVENLABS_API_BASE}/voices/{clean_voice_id}",
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise TTSError(f"Failed to delete ElevenLabs voice: {exc}") from exc

    if resp.status_code >= 400:
        detail = _extract_elevenlabs_error_detail(resp)
        raise TTSError(f"ElevenLabs delete voice failed (HTTP {resp.status_code}): {detail}")

    return True


def get_tts_provider(runtime_cfg: AppRuntimeConfig) -> BaseTTSProvider:
    """Instantiate the active TTS provider from persisted runtime config + env settings."""
    provider = (runtime_cfg.tts_provider or settings.tts_provider or "f5_tts").strip().lower()
    if provider == "f5_tts":
        return LocalF5TTSProvider()
    if provider == "elevenlabs":
        model_id = str(
            getattr(runtime_cfg, "elevenlabs_model_id", None) or DEFAULT_ELEVENLABS_MODEL_ID
        ).strip()
        return ElevenLabsProvider(
            model_id=model_id,
            stability=_cfg_float(runtime_cfg, "elevenlabs_stability", DEFAULT_ELEVENLABS_STABILITY),
            similarity_boost=_cfg_float(
                runtime_cfg, "elevenlabs_similarity_boost", DEFAULT_ELEVENLABS_SIMILARITY_BOOST
            ),
            style=_cfg_float(runtime_cfg, "elevenlabs_style", DEFAULT_ELEVENLABS_STYLE),
            use_speaker_boost=_cfg_bool(
                runtime_cfg,
                "elevenlabs_use_speaker_boost",
                DEFAULT_ELEVENLABS_USE_SPEAKER_BOOST,
            ),
            speed=_cfg_float(runtime_cfg, "elevenlabs_speed", DEFAULT_ELEVENLABS_SPEED),
        )
    if provider == "disabled":
        return DisabledTTSProvider()
    raise TTSError(f"Unsupported TTS provider: '{provider}'")


def check_tts_diagnostics() -> dict[str, Any]:
    """Report availability of local Apple Silicon TTS engines, ffmpeg, and ElevenLabs."""
    f5_mlx = importlib.util.find_spec("f5_tts_mlx") is not None
    f5_cli = shutil.which("f5-tts_infer-cli") is not None
    ffmpeg = shutil.which("ffmpeg") is not None
    elevenlabs = bool(resolve_elevenlabs_api_key())

    return {
        "f5_tts_mlx_available": f5_mlx,
        "f5_tts_cli_available": f5_cli,
        "local_f5_ready": f5_mlx or f5_cli,
        "ffmpeg_available": ffmpeg,
        "elevenlabs_configured": elevenlabs,
    }
