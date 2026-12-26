from __future__ import annotations

import asyncio
import io
import logging
import os
import shutil
import sys
import tempfile
from pathlib import Path
from typing import Any

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont, ImageOps

from config import MEDIA_DIR, PROJECT_ROOT, TWINS_MEDIA_DIR, settings
from models import FutureTwin, UserProfile

logger = logging.getLogger(__name__)

# Editorial Reflective Studio palette per trajectory path
_PATH_PALETTES: dict[str, dict[str, Any]] = {
    "A": {
        "accent": (43, 76, 126),       # Deep Slate Indigo (#2B4C7E)
        "tint": (46, 78, 128),
        "halo_inner": (223, 232, 245),
        "halo_outer": (244, 241, 234),
        "paper": (246, 244, 238),
        "ink": (26, 33, 46),
        "label": "PATH A",
    },
    "B": {
        "accent": (180, 83, 60),       # Terracotta Clay (#B4533C)
        "tint": (188, 98, 66),
        "halo_inner": (246, 228, 220),
        "halo_outer": (248, 243, 236),
        "paper": (248, 245, 239),
        "ink": (44, 27, 22),
        "label": "PATH B",
    },
    "C": {
        "accent": (47, 111, 94),       # Deep Botanical Sage (#2F6F5E)
        "tint": (64, 122, 102),
        "halo_inner": (222, 238, 231),
        "halo_outer": (245, 243, 235),
        "paper": (246, 245, 239),
        "ink": (23, 42, 36),
        "label": "PATH C",
    },
}

_FONT_CANDIDATES = (
    "/System/Library/Fonts/Supplemental/Georgia.ttf",
    "/System/Library/Fonts/NewYork.ttf",
    "/System/Library/Fonts/Supplemental/Baskerville.ttc",
    "/System/Library/Fonts/Supplemental/Palatino.ttc",
    "/System/Library/Fonts/Helvetica.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf",
)

_MONO_FONT_CANDIDATES = (
    "/System/Library/Fonts/Menlo.ttc",
    "/System/Library/Fonts/SFNSMono.ttf",
    "/System/Library/Fonts/Courier.ttc",
    "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
)


def _palette_for(path_key: str) -> dict[str, Any]:
    return _PATH_PALETTES.get((path_key or "A").upper(), _PATH_PALETTES["A"])


def _load_font(candidates: tuple[str, ...], size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    for font_path in candidates:
        if os.path.isfile(font_path):
            try:
                return ImageFont.truetype(font_path, size=size)
            except Exception:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


def _resolve_media_path(raw_path: str | None) -> Path | None:
    if not raw_path:
        return None
    p = Path(raw_path)
    if p.is_file():
        return p
    if not p.is_absolute():
        for base in (MEDIA_DIR, PROJECT_ROOT):
            candidate = base / p
            if candidate.is_file():
                return candidate
    return None


def _rel_media_path(path: Path | None) -> str | None:
    if path is None or not path.is_file():
        return None
    try:
        return path.resolve().relative_to(MEDIA_DIR.resolve()).as_posix()
    except ValueError:
        return path.as_posix()


def _generate_gemini_portrait_sync(
    twin: FutureTwin,
    profile: UserProfile,
    ref_face_path: Path,
    output_path: Path,
    horizon_years: int,
) -> Path:
    from google import genai
    from google.genai import types

    client = genai.Client(api_key=settings.gemini_api_key.strip())
    with Image.open(ref_face_path) as raw_img:
        ref_img = ImageOps.exif_transpose(raw_img).convert("RGB")
        ref_img.thumbnail((1024, 1024), Image.Resampling.LANCZOS)

    aging_cue = (
        "subtle natural maturation, poised confident expression"
        if horizon_years <= 5
        else "authentic decade-later aging with gentle natural lines around the eyes and grounded warmth"
        if horizon_years <= 10
        else "dignified multi-decade aging with silver threads in hair, weathered warmth, and serene wisdom"
    )
    prompt = (
        f"Create a photorealistic medium-format editorial portrait of this exact same person "
        f"{horizon_years} years in the future (age {twin.future_age}, year {twin.future_year}). "
        f"Preserve their facial structure, ethnicity, and unmistakable likeness while showing {aging_cue}. "
        f"Setting and wardrobe reflecting their life path ({twin.path_title}, {twin.future_role}): "
        f"{twin.visual_context or 'warm natural studio light, understated refined clothing'}. "
        f"Square 1:1 head-and-shoulders framing looking warmly toward camera, soft natural window lighting, "
        f"shallow depth of field, calm reflective editorial photography. No text, borders, or watermarks."
    )

    response = client.models.generate_content(
        model=settings.gemini_image_model,
        contents=[prompt, ref_img],
        config=types.GenerateContentConfig(response_modalities=["IMAGE", "TEXT"]),
    )

    image_bytes: bytes | None = None
    for candidate in getattr(response, "candidates", []) or []:
        content = getattr(candidate, "content", None)
        for part in getattr(content, "parts", []) or []:
            inline = getattr(part, "inline_data", None)
            if inline is not None and getattr(inline, "data", None):
                data = inline.data
                if isinstance(data, bytes):
                    image_bytes = data
                    break
        if image_bytes:
            break

    if not image_bytes:
        raise RuntimeError("Gemini image model did not return image bytes.")

    with Image.open(io.BytesIO(image_bytes)) as generated:
        portrait = ImageOps.fit(
            generated.convert("RGB"),
            (768, 768),
            method=Image.Resampling.LANCZOS,
            centering=(0.5, 0.35),
        )
        portrait.save(output_path, format="PNG", optimize=True)
    return output_path


def _generate_graded_reference_portrait_sync(
    twin: FutureTwin,
    ref_face_path: Path,
    output_path: Path,
    horizon_years: int,
) -> Path:
    """
    Zero-API-key fallback when a reference face photo exists:
    creates a crisp studio-cropped, subtle editorial color-graded portrait distinct per path A/B/C.
    """
    palette = _palette_for(twin.path_key)
    size = 768

    with Image.open(ref_face_path) as raw_img:
        img = ImageOps.exif_transpose(raw_img).convert("RGB")
        portrait = ImageOps.fit(
            img,
            (size, size),
            method=Image.Resampling.LANCZOS,
            centering=(0.5, 0.34),
        )

    # Subtle horizon film grading (slightly calmer saturation for longer horizons)
    sat_factor = 0.94 if horizon_years <= 5 else (0.88 if horizon_years <= 10 else 0.80)
    portrait = ImageEnhance.Color(portrait).enhance(sat_factor)
    portrait = ImageEnhance.Contrast(portrait).enhance(1.06)

    # Tasteful path-specific color wash (low alpha preserves natural skin tones)
    tint_layer = Image.new("RGB", (size, size), palette["tint"])
    portrait = Image.blend(portrait, tint_layer, alpha=0.13)

    # Soft editorial vignette
    vignette_mask = Image.new("L", (size, size), 0)
    vdraw = ImageDraw.Draw(vignette_mask)
    vdraw.ellipse((int(size * 0.08), int(size * 0.05), int(size * 0.92), int(size * 0.93)), fill=255)
    vignette_mask = vignette_mask.filter(ImageFilter.GaussianBlur(radius=95))

    dark_edge = ImageEnhance.Brightness(portrait).enhance(0.76)
    portrait = Image.composite(portrait, dark_edge, vignette_mask)

    # Subtle bottom atmospheric gradient and archival hairline frame in path accent color
    rgba = portrait.convert("RGBA")
    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    odraw = ImageDraw.Draw(overlay)
    r, g, b = palette["accent"]
    start_y = int(size * 0.72)
    span_y = max(1, size - start_y)
    for y in range(start_y, size):
        frac = max(0.0, (y - start_y) / span_y)
        alpha = int(110 * (frac ** 1.6))
        odraw.line([(0, y), (size, y)], fill=(r, g, b, alpha))

    # Crisp thin editorial inner border
    odraw.rectangle(
        [(18, 18), (size - 19, size - 19)],
        outline=(248, 246, 241, 120),
        width=2,
    )

    final_img = Image.alpha_composite(rgba, overlay).convert("RGB")
    final_img.save(output_path, format="PNG", optimize=True)
    return output_path


def _generate_monogram_portrait_sync(
    twin: FutureTwin,
    profile: UserProfile,
    output_path: Path,
    horizon_years: int,
) -> Path:
    """
    Zero-API-key, zero-photo fallback:
    generates a high-res minimalist editorial monogram/halo portrait PNG on archival paper.
    """
    palette = _palette_for(twin.path_key)
    size = 768
    cx, cy = size // 2, int(size * 0.46)

    img = Image.new("RGBA", (size, size), (*palette["paper"], 255))

    # Soft layered radial halo
    halo_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(halo_layer)
    ar, ag, ab = palette["accent"]
    hr, hg, hb = palette["halo_inner"]

    hdraw.ellipse((cx - 270, cy - 270, cx + 270, cy + 270), fill=(hr, hg, hb, 225))
    hdraw.ellipse((cx - 185, cy - 185, cx + 185, cy + 185), fill=(ar, ag, ab, 48))
    hdraw.ellipse((cx - 115, cy - 115, cx + 115, cy + 115), fill=(ar, ag, ab, 82))
    halo_layer = halo_layer.filter(ImageFilter.GaussianBlur(radius=42))
    img = Image.alpha_composite(img, halo_layer)

    # Architectural hairline rings & editorial framing
    line_layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    ldraw = ImageDraw.Draw(line_layer)
    ldraw.rectangle([(24, 24), (size - 25, size - 25)], outline=(ar, ag, ab, 64), width=2)
    ldraw.ellipse((cx - 210, cy - 210, cx + 210, cy + 210), outline=(ar, ag, ab, 75), width=2)
    ldraw.ellipse((cx - 152, cy - 152, cx + 152, cy + 152), outline=(ar, ag, ab, 130), width=2)
    ldraw.ellipse((cx - 134, cy - 134, cx + 134, cy + 134), fill=(255, 253, 249, 175))

    # Centered monogram initials
    name_source = (profile.name or twin.display_name or f"Path {twin.path_key}").strip()
    words = [w for w in name_source.replace("·", " ").split() if w and w[0].isalnum()]
    if len(words) >= 2:
        monogram = (words[0][0] + words[1][0]).upper()
    elif words:
        monogram = words[0][:2].upper()
    else:
        monogram = f"P{twin.path_key.upper()}"

    serif_lg = _load_font(_FONT_CANDIDATES, 108)
    mono_sm = _load_font(_MONO_FONT_CANDIDATES, 22)
    serif_sm = _load_font(_FONT_CANDIDATES, 26)

    ink = (*palette["ink"], 235)
    accent_rgba = (ar, ag, ab, 225)

    bbox = ldraw.textbbox((0, 0), monogram, font=serif_lg)
    tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
    ldraw.text((cx - tw / 2 - bbox[0], cy - th / 2 - bbox[1] - 4), monogram, font=serif_lg, fill=ink)

    # Bottom horizon & path metadata
    meta_top = f"{palette['label']}  ·  T + {horizon_years}Y  ·  {twin.future_year}"
    mbbox = ldraw.textbbox((0, 0), meta_top, font=mono_sm)
    mw = mbbox[2] - mbbox[0]
    ldraw.text((cx - mw / 2, size - 122), meta_top, font=mono_sm, fill=accent_rgba)

    role_line = (twin.future_role or twin.path_title or "").strip()
    if len(role_line) > 38:
        role_line = role_line[:35].rstrip() + "..."
    if role_line:
        rbbox = ldraw.textbbox((0, 0), role_line, font=serif_sm)
        rw = rbbox[2] - rbbox[0]
        ldraw.text((cx - rw / 2, size - 82), role_line, font=serif_sm, fill=(*palette["ink"], 175))

    final_img = Image.alpha_composite(img, line_layer).convert("RGB")
    final_img.save(output_path, format="PNG", optimize=True)
    return output_path


def _find_liveportrait_assets() -> dict[str, Any]:
    lp_dir = Path(settings.liveportrait_dir)
    inference_py = lp_dir / "inference.py"
    weights_dir = lp_dir / "pretrained_weights"

    weights_ready = False
    if weights_dir.is_dir():
        for ext in ("*.pth", "*.onnx", "*.pt", "*.safetensors"):
            if any(weights_dir.rglob(ext)):
                weights_ready = True
                break

    def _pick_driving() -> tuple[Path | None, Path | None]:
        idle_cfg = Path(settings.liveportrait_idle_driving) if settings.liveportrait_idle_driving.strip() else None
        speak_cfg = (
            Path(settings.liveportrait_speaking_driving)
            if settings.liveportrait_speaking_driving.strip()
            else None
        )
        idle_path = idle_cfg if (idle_cfg and idle_cfg.is_file()) else None
        speak_path = speak_cfg if (speak_cfg and speak_cfg.is_file()) else None

        examples_dir = lp_dir / "assets" / "examples" / "driving"
        bundled: list[Path] = []
        if examples_dir.is_dir():
            bundled = sorted(
                [p for p in examples_dir.iterdir() if p.is_file() and p.suffix.lower() in (".mp4", ".pkl")]
            )
        if idle_path is None and bundled:
            idle_path = bundled[0]
        if speak_path is None and bundled:
            speak_path = bundled[1] if len(bundled) > 1 else bundled[0]
        return idle_path, speak_path

    idle_driving, speaking_driving = _pick_driving()

    if settings.liveportrait_python.strip() and Path(settings.liveportrait_python.strip()).is_file():
        python_bin = settings.liveportrait_python.strip()
    elif (lp_dir / ".venv" / "bin" / "python").is_file():
        python_bin = str(lp_dir / ".venv" / "bin" / "python")
    else:
        python_bin = sys.executable

    return {
        "lp_dir": lp_dir,
        "inference_py": inference_py,
        "installed": inference_py.is_file(),
        "weights_ready": weights_ready,
        "idle_driving": idle_driving,
        "speaking_driving": speaking_driving,
        "python_bin": python_bin,
    }


async def _remux_web_mp4(src_video: Path, dst_video: Path) -> bool:
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        shutil.copyfile(src_video, dst_video)
        return True

    proc = await asyncio.create_subprocess_exec(
        ffmpeg_bin,
        "-y",
        "-i",
        str(src_video),
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        str(dst_video),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    await proc.communicate()
    return proc.returncode == 0 and dst_video.is_file() and dst_video.stat().st_size > 0


async def _run_liveportrait_loop(
    lp_info: dict[str, Any],
    portrait_path: Path,
    driving_path: Path,
    output_mp4: Path,
) -> bool:
    env = os.environ.copy()
    env["PYTORCH_ENABLE_MPS_FALLBACK"] = "1"

    with tempfile.TemporaryDirectory(prefix="lifepaths_lp_") as tmp_dir:
        proc = await asyncio.create_subprocess_exec(
            lp_info["python_bin"],
            str(lp_info["inference_py"]),
            "-s",
            str(portrait_path),
            "-d",
            str(driving_path),
            "-o",
            tmp_dir,
            cwd=str(lp_info["lp_dir"]),
            env=env,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            _, stderr_bytes = await asyncio.wait_for(proc.communicate(), timeout=240.0)
        except asyncio.TimeoutError:
            proc.kill()
            await proc.wait()
            logger.warning("LivePortrait timed out generating %s", output_mp4.name)
            return False

        if proc.returncode != 0:
            logger.warning(
                "LivePortrait failed (rc=%s): %s",
                proc.returncode,
                stderr_bytes.decode("utf-8", errors="replace")[:400],
            )
            return False

        candidates = sorted(
            [
                p
                for p in Path(tmp_dir).rglob("*.mp4")
                if not p.name.endswith("_concat.mp4")
            ],
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        if not candidates:
            return False

        return await _remux_web_mp4(candidates[0], output_mp4)


async def _generate_ffmpeg_loop(
    ffmpeg_bin: str,
    portrait_path: Path,
    output_mp4: Path,
    mode: str,
) -> bool:
    """
    Generate a seamless 4-second (120-frame @ 30fps) H.264 loop from `portrait_path`:
    - `idle`: calm sinusoidal breathing micro-zoom + subtle vertical float (1 cycle / 4s)
    - `speaking`: livelier conversational cadence motion + subtle luminous glow pulse
    """
    if mode == "idle":
        # Seamless 4s sinusoidal breathing zoom (1.00 -> 1.024 -> 1.00) with gentle vertical drift
        vf = (
            "scale=1024:1024:flags=lanczos,"
            "zoompan="
            "z='1.012+0.012*sin(2*PI*on/120-PI/2)':"
            "x='iw/2-(iw/zoom/2)':"
            "y='ih/2-(ih/zoom/2)+3*sin(2*PI*on/120)':"
            "d=120:s=512x512:fps=30,"
            "eq=brightness='0.01*sin(2*PI*t/4)'"
        )
    else:
        # Seamless 4s lively speaking cadence (2 primary + harmonic cycles / 4s) + warm luminous pulse
        vf = (
            "scale=1024:1024:flags=lanczos,"
            "zoompan="
            "z='1.024+0.016*sin(4*PI*on/120)+0.008*sin(8*PI*on/120)':"
            "x='iw/2-(iw/zoom/2)+4*sin(2*PI*on/120)':"
            "y='ih/2-(ih/zoom/2)+6*sin(4*PI*on/120)':"
            "d=120:s=512x512:fps=30,"
            "eq=brightness='0.028+0.024*sin(6*PI*t/4)':saturation='1.06+0.04*sin(4*PI*t/4)'"
        )

    proc = await asyncio.create_subprocess_exec(
        ffmpeg_bin,
        "-y",
        "-i",
        str(portrait_path),
        "-vf",
        vf,
        "-t",
        "4",
        "-r",
        "30",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "22",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        "-an",
        str(output_mp4),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    _, stderr_bytes = await proc.communicate()
    if proc.returncode != 0:
        logger.warning(
            "ffmpeg %s loop generation failed (rc=%s): %s",
            mode,
            proc.returncode,
            stderr_bytes.decode("utf-8", errors="replace")[:400],
        )
        return False
    return output_mp4.is_file() and output_mp4.stat().st_size > 0


async def generate_twin_avatar(
    twin: FutureTwin,
    profile: UserProfile,
    avatar_mode: str,
    horizon_years: int,
) -> dict[str, Any]:
    """
    Generate a twin's portrait (aged via Gemini Image API if configured, or tasteful local
    Pillow studio grading / editorial monogram) and optional dual-loop idle/speaking MP4 videos
    (LivePortrait MPS when installed, else seamless ffmpeg breathing/speaking loops).
    """
    twin_dir = TWINS_MEDIA_DIR / twin.id
    twin_dir.mkdir(parents=True, exist_ok=True)
    portrait_file = twin_dir / "portrait.png"
    idle_file = twin_dir / "idle_listening.mp4"
    speaking_file = twin_dir / "speaking_loop.mp4"

    ref_face_path = _resolve_media_path(profile.reference_face_path)
    avatar_error: str | None = None

    # 1. Portrait Pipeline
    portrait_ready = False
    if settings.gemini_api_key.strip() and ref_face_path is not None:
        try:
            await asyncio.to_thread(
                _generate_gemini_portrait_sync,
                twin,
                profile,
                ref_face_path,
                portrait_file,
                horizon_years,
            )
            portrait_ready = portrait_file.is_file()
        except Exception as exc:
            logger.warning(
                "Gemini portrait generation failed for twin %s (%s); falling back to local Pillow portrait.",
                twin.id,
                exc,
            )

    if not portrait_ready:
        try:
            if ref_face_path is not None:
                await asyncio.to_thread(
                    _generate_graded_reference_portrait_sync,
                    twin,
                    ref_face_path,
                    portrait_file,
                    horizon_years,
                )
            else:
                await asyncio.to_thread(
                    _generate_monogram_portrait_sync,
                    twin,
                    profile,
                    portrait_file,
                    horizon_years,
                )
            portrait_ready = portrait_file.is_file()
        except Exception as exc:
            logger.exception("Local Pillow portrait generation failed for twin %s", twin.id)
            return {
                "portrait_path": None,
                "idle_video_path": None,
                "speaking_video_path": None,
                "avatar_status": "failed",
                "avatar_error": f"Portrait generation failed: {exc}",
            }

    portrait_rel = _rel_media_path(portrait_file)

    # 2. Dual-Loop Video Pipeline (only for liveportrait_loops mode)
    if (avatar_mode or "").strip().lower() != "liveportrait_loops":
        return {
            "portrait_path": portrait_rel,
            "idle_video_path": None,
            "speaking_video_path": None,
            "avatar_status": "portrait_ready",
            "avatar_error": None,
        }

    loops_ok = False
    lp_info = _find_liveportrait_assets()
    if (
        lp_info["installed"]
        and lp_info["weights_ready"]
        and lp_info["idle_driving"] is not None
        and lp_info["speaking_driving"] is not None
    ):
        idle_ok = await _run_liveportrait_loop(
            lp_info, portrait_file, lp_info["idle_driving"], idle_file
        )
        speak_ok = await _run_liveportrait_loop(
            lp_info, portrait_file, lp_info["speaking_driving"], speaking_file
        )
        loops_ok = idle_ok and speak_ok

    if not loops_ok:
        ffmpeg_bin = shutil.which("ffmpeg")
        if ffmpeg_bin:
            idle_ok, speak_ok = await asyncio.gather(
                _generate_ffmpeg_loop(ffmpeg_bin, portrait_file, idle_file, mode="idle"),
                _generate_ffmpeg_loop(ffmpeg_bin, portrait_file, speaking_file, mode="speaking"),
            )
            loops_ok = idle_ok and speak_ok
            if not loops_ok:
                avatar_error = "ffmpeg loop generation failed; displaying static portrait."
        else:
            avatar_error = "ffmpeg not found; displaying static portrait."

    if loops_ok:
        return {
            "portrait_path": portrait_rel,
            "idle_video_path": _rel_media_path(idle_file),
            "speaking_video_path": _rel_media_path(speaking_file),
            "avatar_status": "loops_ready",
            "avatar_error": None,
        }

    return {
        "portrait_path": portrait_rel,
        "idle_video_path": None,
        "speaking_video_path": None,
        "avatar_status": "portrait_ready",
        "avatar_error": avatar_error,
    }


def check_avatar_diagnostics() -> dict[str, Any]:
    """Report availability of Gemini image aging, LivePortrait MPS weights, and ffmpeg."""
    lp_info = _find_liveportrait_assets()
    return {
        "gemini_image_ready": bool(settings.gemini_api_key.strip()),
        "liveportrait_installed": lp_info["installed"],
        "liveportrait_weights_ready": lp_info["weights_ready"],
        "liveportrait_driving_ready": bool(
            lp_info["idle_driving"] is not None and lp_info["speaking_driving"] is not None
        ),
        "ffmpeg_available": shutil.which("ffmpeg") is not None,
    }
