from __future__ import annotations

import asyncio
import inspect
import json
import os
import re
import shutil
import tempfile
from abc import ABC, abstractmethod
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any, TypeVar

import httpx
from pydantic import BaseModel, ValidationError

from config import PROJECT_ROOT, settings
from models import AppRuntimeConfig

T = TypeVar("T", bound=BaseModel)

_ANSI_ESCAPE_RE = re.compile(r"\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])")
_CODE_FENCE_RE = re.compile(r"```(?:json|JSON)?\s*([\s\S]*?)```", re.MULTILINE)
_THINK_BLOCK_RE = re.compile(r"<think>[\s\S]*?</think>\s*", re.IGNORECASE)

OLLAMA_DEFAULT_NUM_CTX = 8192
OLLAMA_DEFAULT_READ_TIMEOUT = 240.0


class LLMError(RuntimeError):
    """Raised when an LLM provider fails to complete, stream, or return valid JSON."""


def _strip_ansi(text: str) -> str:
    return _ANSI_ESCAPE_RE.sub("", text)


def _strip_think_blocks(text: str) -> str:
    """Strip `<think>...</think>` reasoning blocks emitted by models like Qwen3 or DeepSeek-R1."""
    if not text:
        return ""
    cleaned = _THINK_BLOCK_RE.sub("", text)
    # Handle stray closing tag (model began inside think mode without opening tag)
    lower = cleaned.lower()
    if "</think>" in lower and "<think>" not in lower:
        idx = lower.rfind("</think>")
        cleaned = cleaned[idx + len("</think>") :]
    # Handle truncated unclosed `<think>...` block if non-empty content precedes it
    lower = cleaned.lower()
    if "<think>" in lower:
        idx = lower.find("<think>")
        before = cleaned[:idx].strip()
        if before:
            cleaned = before
    return cleaned.strip()


class _ThinkStreamFilter:
    """Stateful streaming filter that strips `<think>...</think>` blocks across arbitrary chunk splits."""

    _OPEN = "<think>"
    _CLOSE = "</think>"

    def __init__(self) -> None:
        self._in_think = False
        self._buf = ""
        self._emitted_any = False

    @staticmethod
    def _trailing_tag_prefix_len(lower_text: str, tag: str) -> int:
        max_k = min(len(lower_text), len(tag) - 1)
        for k in range(max_k, 0, -1):
            if lower_text.endswith(tag[:k]):
                return k
        return 0

    def feed(self, chunk: str) -> str:
        if not chunk:
            return ""
        self._buf += chunk
        out_parts: list[str] = []

        while self._buf:
            lower = self._buf.lower()
            if not self._in_think:
                idx = lower.find(self._OPEN)
                if idx != -1:
                    if idx > 0:
                        piece = self._buf[:idx]
                        if not self._emitted_any:
                            piece = piece.lstrip()
                        if piece:
                            out_parts.append(piece)
                            self._emitted_any = True
                    self._buf = self._buf[idx + len(self._OPEN) :]
                    self._in_think = True
                    continue

                hold = self._trailing_tag_prefix_len(lower, self._OPEN)
                emit_end = len(self._buf) - hold
                if emit_end > 0:
                    piece = self._buf[:emit_end]
                    if not self._emitted_any:
                        piece = piece.lstrip("\r\n")
                    if piece:
                        out_parts.append(piece)
                        self._emitted_any = True
                    self._buf = self._buf[emit_end:]
                break
            else:
                idx = lower.find(self._CLOSE)
                if idx != -1:
                    self._buf = self._buf[idx + len(self._CLOSE) :]
                    if not self._emitted_any:
                        self._buf = self._buf.lstrip()
                    self._in_think = False
                    continue

                # Discard buffered thought text except a small tail that could start `</think>`
                keep = len(self._CLOSE) - 1
                if len(self._buf) > keep:
                    self._buf = self._buf[-keep:]
                break

        return "".join(out_parts)

    def flush(self) -> str:
        if self._in_think or not self._buf:
            self._buf = ""
            return ""
        piece = self._buf
        self._buf = ""
        if not self._emitted_any:
            piece = piece.lstrip()
        if piece:
            self._emitted_any = True
        return piece


def _extract_balanced_json_candidates(text: str) -> list[str]:
    """Scan text for balanced top-level JSON objects or arrays, respecting strings and escapes."""
    candidates: list[str] = []
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch not in "{[":
            i += 1
            continue
        open_ch = ch
        close_ch = "}" if ch == "{" else "]"
        depth = 0
        in_string = False
        escape = False
        j = i
        while j < n:
            c = text[j]
            if in_string:
                if escape:
                    escape = False
                elif c == "\\":
                    escape = True
                elif c == '"':
                    in_string = False
            else:
                if c == '"':
                    in_string = True
                elif c == open_ch:
                    depth += 1
                elif c == close_ch:
                    depth -= 1
                    if depth == 0:
                        candidates.append(text[i : j + 1])
                        i = j
                        break
            j += 1
        i += 1
    return candidates


def _extract_json_payload(raw_text: str) -> Any:
    """
    Robustly parse JSON from an LLM response, stripping `<think>` blocks, markdown code fences,
    ANSI escapes, and leading/trailing conversational prose.
    """
    cleaned = _strip_think_blocks(_strip_ansi(raw_text or "")).strip()
    if not cleaned:
        raise ValueError("LLM returned an empty response when JSON was expected.")

    # 1. Direct parse
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        pass

    # 2. Markdown code fences (try each fenced block, preferring the largest valid JSON)
    fenced_blocks = [m.group(1).strip() for m in _CODE_FENCE_RE.finditer(cleaned) if m.group(1).strip()]
    for block in sorted(fenced_blocks, key=len, reverse=True):
        try:
            return json.loads(block)
        except json.JSONDecodeError:
            for candidate in sorted(_extract_balanced_json_candidates(block), key=len, reverse=True):
                try:
                    return json.loads(candidate)
                except json.JSONDecodeError:
                    continue

    # 3. Balanced top-level JSON objects/arrays in prose (prefer largest valid object)
    candidates = _extract_balanced_json_candidates(cleaned)
    for candidate in sorted(candidates, key=len, reverse=True):
        try:
            return json.loads(candidate)
        except json.JSONDecodeError:
            continue

    # 4. Last-resort slice between first '{' and last '}'
    first_brace = cleaned.find("{")
    last_brace = cleaned.rfind("}")
    if first_brace != -1 and last_brace > first_brace:
        try:
            return json.loads(cleaned[first_brace : last_brace + 1])
        except json.JSONDecodeError:
            pass

    raise ValueError(f"Could not extract valid JSON from response: {cleaned[:300]!r}")


def _normalize_messages(messages: list[dict[str, str]] | None) -> list[dict[str, str]]:
    normalized: list[dict[str, str]] = []
    if not messages:
        return normalized
    for msg in messages:
        role = str(msg.get("role", "user")).strip().lower()
        if role not in ("user", "assistant"):
            role = "assistant" if role == "model" else "user"
        content = str(msg.get("content", "")).strip()
        if content:
            normalized.append({"role": role, "content": content})
    return normalized


def _chunk_text_for_stream(text: str, words_per_chunk: int = 4) -> list[str]:
    """Split a complete reply into natural word-boundary chunks preserving whitespace."""
    if not text:
        return []
    tokens = re.findall(r"\S+\s*", text)
    if not tokens:
        return [text]
    return [
        "".join(tokens[i : i + words_per_chunk])
        for i in range(0, len(tokens), words_per_chunk)
    ]


class BaseLLMProvider(ABC):
    name: str = "base"
    model_name: str = ""

    @abstractmethod
    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        """Run a non-streaming completion and return the assistant's text."""

    async def _complete_json_raw(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_model: type[T],
    ) -> str:
        """Provider hook for raw JSON completion; subclasses can enable native JSON mode."""
        return await self.complete(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            messages=None,
            temperature=0.35,
        )

    async def complete_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_model: type[T],
    ) -> T:
        """
        Complete a structured JSON prompt, strip fences/prose, validate against `schema_model`,
        and perform one automatic repair retry if parsing or Pydantic validation fails.
        """
        raw = await self._complete_json_raw(system_prompt, user_prompt, schema_model)
        try:
            parsed = _extract_json_payload(raw)
            return schema_model.model_validate(parsed)
        except (ValueError, json.JSONDecodeError, ValidationError) as first_err:
            schema_json = json.dumps(schema_model.model_json_schema(), indent=2)
            truncated_raw = raw[:12000] if len(raw) > 12000 else raw
            repair_system = (
                "You are a strict JSON repair engine. Return ONLY a single valid JSON object "
                "conforming to the provided JSON Schema. Do not wrap in markdown code fences "
                "or include any prose before or after the JSON."
            )
            repair_user = (
                f"The previous JSON output failed parsing/validation with this error:\n"
                f"{first_err}\n\n"
                f"=== REQUIRED JSON SCHEMA ===\n"
                f"{schema_json}\n\n"
                f"=== ORIGINAL TASK ===\n"
                f"{user_prompt[:4000]}\n\n"
                f"=== PREVIOUS INVALID OUTPUT ===\n"
                f"{truncated_raw}\n\n"
                f"Return ONLY the corrected, valid JSON object matching the schema."
            )
            repaired_raw = await self._complete_json_raw(repair_system, repair_user, schema_model)
            try:
                repaired_parsed = _extract_json_payload(repaired_raw)
                return schema_model.model_validate(repaired_parsed)
            except (ValueError, json.JSONDecodeError, ValidationError) as second_err:
                raise LLMError(
                    f"[{self.name}] Failed to obtain valid {schema_model.__name__} JSON after "
                    f"repair retry. Initial error: {first_err}; Repair error: {second_err}"
                ) from second_err

    @abstractmethod
    def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        """Stream assistant response text chunks for a multi-turn conversation."""


def resolve_antigravity_cli_bin(configured: str = "agy") -> str | None:
    """
    Locate the Google Antigravity CLI (`agy`) binary by checking PATH first,
    then standard macOS installation locations when `configured` is a command name.
    """
    target = (configured or "agy").strip() or "agy"
    found = shutil.which(target)
    if found:
        return found
    if os.path.isfile(target) and os.access(target, os.X_OK):
        return target
    if os.sep in target:
        return None

    candidates = (
        Path.home() / ".local" / "bin" / "agy",
        Path.home() / ".antigravity" / "bin" / "agy",
        Path("/opt/homebrew/bin/agy"),
        Path("/usr/local/bin/agy"),
    )
    for candidate in candidates:
        try:
            if candidate.is_file() and os.access(candidate, os.X_OK):
                return str(candidate)
        except OSError:
            continue
    return None


class AntigravityCLIProvider(BaseLLMProvider):
    """
    Zero-API-key provider invoking the user's authenticated Google Antigravity CLI (`agy`),
    supporting Gemini 4 Neon, Gemini Helium, Gemini 4 Carbon, and Gemini 4 Hydrogen.
    """

    name = "antigravity_cli"

    def __init__(
        self,
        binary: str | None = None,
        model: str = "gemini-helium",
        timeout_seconds: int = 180,
    ) -> None:
        self.binary = (
            binary or getattr(settings, "antigravity_cli_bin", "agy") or "agy"
        ).strip()
        self.model = (
            model
            if model is not None
            else getattr(settings, "antigravity_model", "gemini-helium")
        ).strip()
        self.model_name = self.model or "gemini-helium"
        self.timeout_seconds = int(
            timeout_seconds or getattr(settings, "antigravity_cli_timeout_seconds", 180) or 180
        )

    def _resolve_binary(self) -> str:
        resolved = resolve_antigravity_cli_bin(self.binary)
        if resolved:
            return resolved
        raise LLMError(
            f"Antigravity CLI ('{self.binary}') is not installed. "
            "Install Antigravity CLI with: "
            "curl -fsSL https://antigravity.google/cli/install.sh | bash && agy"
        )

    @staticmethod
    def _build_prompt(
        system_prompt: str,
        user_prompt: str = "",
        messages: list[dict[str, str]] | None = None,
    ) -> str:
        sections: list[str] = []
        if system_prompt.strip():
            sections.append(f"<system_instructions>\n{system_prompt.strip()}\n</system_instructions>")

        norm = _normalize_messages(messages)
        if norm:
            lines: list[str] = []
            for m in norm:
                speaker = "User" if m["role"] == "user" else "Assistant"
                lines.append(f"{speaker}: {m['content']}")
            sections.append("<conversation_history>\n" + "\n\n".join(lines) + "\n</conversation_history>")

        if user_prompt.strip():
            sections.append(f"<user_request>\n{user_prompt.strip()}\n</user_request>")
        elif norm:
            sections.append(
                "<response_instruction>\n"
                "Continue the conversation by replying directly as the Assistant to the latest User "
                "message above. Do not prefix your reply with 'Assistant:'.\n"
                "</response_instruction>"
            )

        return "\n\n".join(sections)

    @staticmethod
    def _subprocess_env() -> dict[str, str]:
        env = os.environ.copy()
        env["NO_COLOR"] = "1"
        env["FORCE_COLOR"] = "0"
        return env

    @staticmethod
    def _classify_cli_error(returncode: int, stdout: str, stderr: str) -> LLMError:
        combined = _strip_ansi(f"{stderr}\n{stdout}").strip()
        lower = combined.lower()
        auth_markers = (
            "sign in",
            "login",
            "log in",
            "not authenticated",
            "unauthenticated",
            "credentials",
            "oauth",
            "401",
            "403",
            "permission denied",
            "eperm",
            "auth",
        )
        if any(marker in lower for marker in auth_markers):
            return LLMError(
                "Antigravity CLI is not authenticated. Run 'agy' in Terminal and sign in with "
                f"Google, or switch LLM Provider in Settings. Details: {combined[:500]}"
            )
        if "quota" in lower or "429" in lower or "rate limit" in lower or "exhausted" in lower:
            return LLMError(
                "Antigravity CLI hit a quota or capacity limit. Try switching to Gemini Helium "
                f"(`gemini-helium`) in Settings or wait a moment. Details: {combined[:500]}"
            )
        return LLMError(
            f"Antigravity CLI exited with status {returncode}. "
            f"Run 'agy' in Terminal to verify sign-in or switch provider in Settings. "
            f"Details: {combined[:500]}"
        )

    @staticmethod
    def _extract_content_blocks(val: Any) -> str:
        if isinstance(val, str):
            return val
        if isinstance(val, list):
            parts: list[str] = []
            for item in val:
                if isinstance(item, dict):
                    txt = item.get("text") or item.get("content")
                    if isinstance(txt, str):
                        parts.append(txt)
                elif isinstance(item, str):
                    parts.append(item)
            return "".join(parts)
        return ""

    @classmethod
    def _extract_json_envelope_text(cls, stdout: str) -> str:
        cleaned = _strip_ansi(stdout).strip()
        if not cleaned:
            return ""
        try:
            payload = _extract_json_payload(cleaned)
        except ValueError:
            return _strip_think_blocks(cleaned)

        if isinstance(payload, dict):
            is_err = bool(payload.get("is_error"))
            err = payload.get("error")
            has_content = any(
                payload.get(k) is not None
                for k in ("structured_output", "response", "result", "text", "content")
            )
            if (err or is_err) and not has_content:
                msg = err.get("message", str(err)) if isinstance(err, dict) else str(err or "Antigravity CLI error")
                raise LLMError(f"Antigravity CLI returned an error: {msg}")

            structured = payload.get("structured_output")
            if structured is not None:
                if isinstance(structured, (dict, list)):
                    return json.dumps(structured)
                if isinstance(structured, str) and structured.strip():
                    return structured.strip()

            for key in ("response", "result", "text", "content"):
                val = payload.get(key)
                if isinstance(val, str) and val.strip():
                    return _strip_think_blocks(val)
                if isinstance(val, dict):
                    nested_structured = val.get("structured_output")
                    if nested_structured is not None:
                        return (
                            json.dumps(nested_structured)
                            if isinstance(nested_structured, (dict, list))
                            else str(nested_structured).strip()
                        )
                    for nested_key in ("response", "text", "content"):
                        nested_val = val.get(nested_key)
                        if isinstance(nested_val, str) and nested_val.strip():
                            return _strip_think_blocks(nested_val)
                    return json.dumps(val)
                if isinstance(val, list):
                    extracted = cls._extract_content_blocks(val) if key == "content" else ""
                    if extracted.strip():
                        return _strip_think_blocks(extracted)
                    return json.dumps(val)

            return json.dumps(payload)

        if isinstance(payload, list):
            return json.dumps(payload)

        return _strip_think_blocks(cleaned)

    async def _run_cli_json(
        self,
        prompt: str,
        json_schema_path: Path | None = None,
    ) -> tuple[int, str, str]:
        bin_path = self._resolve_binary()
        args = [bin_path, "--output-format", "json", "--disable-slash-commands"]
        if json_schema_path is not None:
            args.extend(["--json-schema", str(json_schema_path)])
        if self.model:
            args.extend(["--model", self.model])
        args.extend(["-p", prompt])

        try:
            proc = await asyncio.create_subprocess_exec(
                *args,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=tempfile.gettempdir(),
                env=self._subprocess_env(),
            )
        except OSError as exc:
            raise LLMError(f"Failed to launch Antigravity CLI ('{bin_path}'): {exc}") from exc

        try:
            stdout_bytes, stderr_bytes = await asyncio.wait_for(
                proc.communicate(),
                timeout=self.timeout_seconds,
            )
        except asyncio.TimeoutError as exc:
            proc.kill()
            await proc.wait()
            raise LLMError(
                f"Antigravity CLI timed out after {self.timeout_seconds}s. "
                "Run 'agy' in Terminal to verify you are signed in with Google."
            ) from exc

        return (
            proc.returncode or 0,
            stdout_bytes.decode("utf-8", errors="replace"),
            stderr_bytes.decode("utf-8", errors="replace"),
        )

    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        del temperature  # Antigravity CLI manages sampling internally
        prompt = self._build_prompt(system_prompt, user_prompt=user_prompt, messages=messages)
        rc, stdout_text, stderr_text = await self._run_cli_json(prompt, json_schema_path=None)

        if rc != 0:
            raise self._classify_cli_error(rc, stdout_text, stderr_text)

        text = self._extract_json_envelope_text(stdout_text).strip()
        if not text:
            raise LLMError(
                "Antigravity CLI completed successfully but returned an empty response. "
                f"Stderr: {_strip_ansi(stderr_text)[:300]}"
            )
        return text

    async def _complete_json_raw(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_model: type[T],
    ) -> str:
        prompt = self._build_prompt(system_prompt, user_prompt=user_prompt, messages=None)
        fd, tmp_name = tempfile.mkstemp(prefix="lifepaths_agy_schema_", suffix=".json")
        schema_path = Path(tmp_name)
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(schema_model.model_json_schema(), fh, indent=2)

            rc, stdout_text, stderr_text = await self._run_cli_json(
                prompt, json_schema_path=schema_path
            )

            # Fallback cleanly if the installed `agy` build doesn't support `--json-schema`
            if rc != 0:
                combined_err = _strip_ansi(f"{stderr_text}\n{stdout_text}").lower()
                if (
                    "json-schema" in combined_err
                    or "unknown flag" in combined_err
                    or "unknown option" in combined_err
                    or "unrecognized" in combined_err
                    or "unexpected argument" in combined_err
                ):
                    rc, stdout_text, stderr_text = await self._run_cli_json(
                        prompt, json_schema_path=None
                    )
        finally:
            schema_path.unlink(missing_ok=True)

        if rc != 0:
            raise self._classify_cli_error(rc, stdout_text, stderr_text)

        text = self._extract_json_envelope_text(stdout_text).strip()
        if not text:
            raise LLMError(
                "Antigravity CLI returned an empty JSON response. "
                f"Stderr: {_strip_ansi(stderr_text)[:300]}"
            )
        return text

    async def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        bin_path = self._resolve_binary()
        prompt = self._build_prompt(system_prompt, user_prompt="", messages=messages)
        args = [bin_path, "--output-format", "stream-json", "--disable-slash-commands"]
        if self.model:
            args.extend(["--model", self.model])
        args.extend(["-p", prompt])

        try:
            proc = await asyncio.create_subprocess_exec(
                *args,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=tempfile.gettempdir(),
                env=self._subprocess_env(),
            )
        except OSError as exc:
            raise LLMError(f"Failed to launch Antigravity CLI ('{bin_path}'): {exc}") from exc

        emitted_raw_parts: list[str] = []
        raw_stdout_lines: list[str] = []
        stream_error_msg: str | None = None
        think_filter = _ThinkStreamFilter()
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.timeout_seconds

        def _extract_event_text(event: dict[str, Any]) -> tuple[str, bool]:
            """Returns (text_piece, is_incremental_delta)."""
            ev_type = str(event.get("event") or event.get("type") or "").lower()
            role = str(event.get("role", "")).lower()
            if role == "user" or ev_type in ("init", "system", "user"):
                return "", False

            # Native `agy --output-format stream-json` `step_update` envelope:
            # {"event":"step_update","step_update":{"step_type":"agent_response","state":"ACTIVE","text_delta":"..."}}
            if ev_type == "step_update" or isinstance(event.get("step_update"), dict):
                step = event.get("step_update")
                if not isinstance(step, dict):
                    return "", False
                step_type = str(step.get("step_type", "")).lower()
                if step_type != "agent_response":
                    return "", False
                text_delta = step.get("text_delta")
                if isinstance(text_delta, str) and text_delta:
                    return text_delta, True
                for key in ("text", "content", "response"):
                    val = step.get(key)
                    extracted = self._extract_content_blocks(val)
                    if extracted:
                        return extracted, False
                return "", False

            # Native `agy --output-format stream-json` `result` envelope:
            # {"event":"result","result":{"status":"SUCCESS","response":"..."}}
            if ev_type == "result" and isinstance(event.get("result"), dict):
                res_obj = event["result"]
                for key in ("response", "text", "content"):
                    val = res_obj.get(key)
                    if isinstance(val, str) and val:
                        return val, False
                return "", False

            delta_val = event.get("delta")
            if isinstance(delta_val, str) and delta_val:
                return delta_val, True
            if isinstance(delta_val, dict):
                d_txt = delta_val.get("text") or delta_val.get("content")
                if isinstance(d_txt, str) and d_txt:
                    return d_txt, True

            is_delta = bool(delta_val) or "delta" in ev_type

            msg_obj = event.get("message")
            if isinstance(msg_obj, dict):
                msg_role = str(msg_obj.get("role", "")).lower()
                if msg_role == "user":
                    return "", False
                extracted = self._extract_content_blocks(msg_obj.get("content"))
                if extracted:
                    return extracted, is_delta

            for key in ("content", "text"):
                val = event.get(key)
                extracted = self._extract_content_blocks(val)
                if extracted:
                    return extracted, is_delta

            if ev_type in ("result", "") or "response" in event or "result" in event:
                for key in ("response", "result"):
                    val = event.get(key)
                    if isinstance(val, str) and val:
                        return val, False

            return "", False

        try:
            assert proc.stdout is not None
            while True:
                remaining = deadline - loop.time()
                if remaining <= 0:
                    proc.kill()
                    await proc.wait()
                    raise LLMError(
                        f"Antigravity CLI streaming timed out after {self.timeout_seconds}s. "
                        "Run 'agy' in Terminal to verify sign-in."
                    )
                try:
                    raw_line = await asyncio.wait_for(proc.stdout.readline(), timeout=remaining)
                except asyncio.TimeoutError as exc:
                    proc.kill()
                    await proc.wait()
                    raise LLMError(
                        f"Antigravity CLI streaming timed out after {self.timeout_seconds}s."
                    ) from exc

                if not raw_line:
                    break

                line = _strip_ansi(raw_line.decode("utf-8", errors="replace")).strip()
                if not line:
                    continue
                raw_stdout_lines.append(line)

                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue

                if not isinstance(event, dict):
                    continue

                ev_type = str(event.get("event") or event.get("type") or "").lower()
                nested_res = event.get("result") if isinstance(event.get("result"), dict) else None
                nested_status = str(nested_res.get("status", "")).lower() if nested_res else ""
                if (
                    ev_type == "error"
                    or event.get("is_error") is True
                    or (ev_type == "result" and str(event.get("status", "")).lower() in ("error", "failed"))
                    or (nested_res is not None and (nested_status in ("error", "failed") or nested_res.get("error")))
                ):
                    err = (
                        (nested_res.get("error") if nested_res else None)
                        or event.get("error")
                        or event.get("message")
                        or "Unknown Antigravity CLI stream error"
                    )
                    stream_error_msg = err.get("message", str(err)) if isinstance(err, dict) else str(err)
                    continue

                piece, is_delta = _extract_event_text(event)
                if not piece:
                    continue

                if is_delta:
                    emitted_raw_parts.append(piece)
                    filtered = think_filter.feed(piece)
                    if filtered:
                        yield filtered
                else:
                    so_far = "".join(emitted_raw_parts)
                    if so_far and piece.startswith(so_far):
                        remainder = piece[len(so_far) :]
                        if remainder.strip():
                            emitted_raw_parts.append(remainder)
                            for chunk in _chunk_text_for_stream(remainder):
                                filtered = think_filter.feed(chunk)
                                if filtered:
                                    yield filtered
                    elif not so_far:
                        clean_piece = piece.strip("\r\n") if piece.strip() else piece
                        emitted_raw_parts.append(clean_piece)
                        for chunk in _chunk_text_for_stream(clean_piece):
                            filtered = think_filter.feed(chunk)
                            if filtered:
                                yield filtered

            tail = think_filter.flush()
            if tail:
                yield tail

            remaining = max(1.0, deadline - loop.time())
            stderr_bytes = b""
            if proc.stderr is not None:
                try:
                    stderr_bytes = await asyncio.wait_for(proc.stderr.read(), timeout=remaining)
                except asyncio.TimeoutError:
                    pass
            await asyncio.wait_for(proc.wait(), timeout=5.0)
            stderr_text = stderr_bytes.decode("utf-8", errors="replace")

        except LLMError:
            raise
        except Exception as exc:
            raise LLMError(f"Antigravity CLI streaming failed: {exc}") from exc
        finally:
            # A browser stop or disconnect can cancel the generator mid-read.
            if proc.returncode is None:
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
                await proc.wait()

        if emitted_raw_parts:
            return

        joined_stdout = "\n".join(raw_stdout_lines).strip()
        combined_err = f"{stderr_text}\n{joined_stdout}".lower()
        if proc.returncode != 0 and ("stream-json" in combined_err or "output-format" in combined_err):
            full_text = await self.complete(
                system_prompt=system_prompt,
                user_prompt="",
                messages=messages,
                temperature=temperature,
            )
            for chunk in _chunk_text_for_stream(full_text):
                yield chunk
            return

        if stream_error_msg:
            raise LLMError(f"Antigravity CLI stream error: {stream_error_msg}")

        if proc.returncode != 0:
            raise self._classify_cli_error(proc.returncode or 1, joined_stdout, stderr_text)

        fallback_text = self._extract_json_envelope_text(joined_stdout).strip()
        if not fallback_text:
            raise LLMError(
                "Antigravity CLI stream produced no assistant output. "
                f"Stderr: {_strip_ansi(stderr_text)[:300]}"
            )
        for chunk in _chunk_text_for_stream(fallback_text):
            yield chunk


class GeminiCLIProvider(BaseLLMProvider):
    """
    Zero-cost local provider invoking the user's authenticated `gemini` CLI
    (`@google/gemini-cli`) via asyncio subprocesses.
    """

    name = "gemini_cli"

    def __init__(
        self,
        binary: str | None = None,
        model: str = "",
        timeout_seconds: int | None = None,
    ) -> None:
        self.binary = (binary or settings.gemini_cli_bin or "gemini").strip()
        self.model = (model or "").strip()
        self.model_name = self.model or "default"
        self.timeout_seconds = timeout_seconds or settings.gemini_cli_timeout_seconds or 180

    def _resolve_binary(self) -> str:
        resolved = shutil.which(self.binary)
        if resolved:
            return resolved
        if os.path.isfile(self.binary) and os.access(self.binary, os.X_OK):
            return self.binary
        raise LLMError(
            f"Gemini CLI binary '{self.binary}' was not found in PATH. "
            "Install it with `npm install -g @google/gemini-cli` and run `gemini` once in a "
            "terminal to sign in with your Google account, or switch LLM Provider to Local Ollama "
            "in Settings."
        )

    def _build_prompt(
        self,
        system_prompt: str,
        user_prompt: str = "",
        messages: list[dict[str, str]] | None = None,
    ) -> str:
        sections: list[str] = []
        if system_prompt.strip():
            sections.append(f"<system_instructions>\n{system_prompt.strip()}\n</system_instructions>")

        norm = _normalize_messages(messages)
        if norm:
            lines: list[str] = []
            for m in norm:
                speaker = "User" if m["role"] == "user" else "Assistant"
                lines.append(f"{speaker}: {m['content']}")
            sections.append("<conversation_history>\n" + "\n\n".join(lines) + "\n</conversation_history>")

        if user_prompt.strip():
            sections.append(f"<user_request>\n{user_prompt.strip()}\n</user_request>")
        elif norm:
            sections.append(
                "<response_instruction>\n"
                "Continue the conversation by replying directly as the Assistant to the latest User "
                "message above. Do not prefix your reply with 'Assistant:'.\n"
                "</response_instruction>"
            )

        return "\n\n".join(sections)

    def _build_args(self, binary_path: str, prompt: str, output_format: str) -> list[str]:
        args = [binary_path]
        if self.model:
            args.extend(["-m", self.model])
        args.extend(["-p", prompt, "--output-format", output_format])
        return args

    def _subprocess_env(self) -> dict[str, str]:
        env = os.environ.copy()
        env["NO_COLOR"] = "1"
        env["FORCE_COLOR"] = "0"
        return env

    @staticmethod
    def _classify_cli_error(returncode: int, stdout: str, stderr: str) -> LLMError:
        combined = _strip_ansi(f"{stderr}\n{stdout}").strip()
        lower = combined.lower()
        auth_markers = (
            "sign in",
            "login",
            "not authenticated",
            "unauthenticated",
            "credentials",
            "oauth",
            "api_key",
            "api key",
            "401",
            "403",
            "permission denied",
            "eperm",
            "auth",
        )
        if any(marker in lower for marker in auth_markers):
            return LLMError(
                "Gemini CLI is not signed in or cannot access its credentials. "
                "Run `gemini` interactively in a terminal to complete Google sign-in, "
                "or switch LLM Provider to Local Ollama in Settings. "
                f"CLI output: {combined[:500]}"
            )
        if "quota" in lower or "429" in lower or "rate limit" in lower or "exhausted" in lower:
            return LLMError(
                "Gemini CLI hit a rate limit or quota cap. Try again shortly, specify another "
                "Gemini CLI model, or switch to Local Ollama ($0 offline) in Settings. "
                f"CLI output: {combined[:500]}"
            )
        return LLMError(
            f"Gemini CLI exited with status {returncode}. "
            f"Verify `gemini` works in your terminal or switch to Local Ollama in Settings. "
            f"Details: {combined[:500]}"
        )

    @staticmethod
    def _extract_json_envelope_text(stdout: str) -> str:
        cleaned = _strip_ansi(stdout).strip()
        if not cleaned:
            return ""
        try:
            payload = _extract_json_payload(cleaned)
        except ValueError:
            return cleaned

        if isinstance(payload, dict):
            err = payload.get("error")
            if err and not payload.get("response"):
                msg = err.get("message", str(err)) if isinstance(err, dict) else str(err)
                raise LLMError(f"Gemini CLI returned an error: {msg}")
            for key in ("response", "text", "content", "result"):
                val = payload.get(key)
                if isinstance(val, str):
                    return val
            # If the CLI returned the model's JSON directly (no wrapper), re-serialize it
            return json.dumps(payload)
        return cleaned

    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        del temperature  # Gemini CLI manages sampling parameters internally
        binary_path = self._resolve_binary()
        prompt = self._build_prompt(system_prompt, user_prompt=user_prompt, messages=messages)
        args = self._build_args(binary_path, prompt, output_format="json")

        try:
            proc = await asyncio.create_subprocess_exec(
                *args,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=tempfile.gettempdir(),
                env=self._subprocess_env(),
            )
        except OSError as exc:
            raise LLMError(f"Failed to launch Gemini CLI ('{binary_path}'): {exc}") from exc

        try:
            stdout_bytes, stderr_bytes = await asyncio.wait_for(
                proc.communicate(),
                timeout=self.timeout_seconds,
            )
        except asyncio.TimeoutError as exc:
            proc.kill()
            await proc.wait()
            raise LLMError(
                f"Gemini CLI timed out after {self.timeout_seconds}s. "
                "Make sure `gemini` is already signed in (run `gemini` in a terminal to verify), "
                "or switch LLM Provider to Local Ollama in Settings."
            ) from exc

        stdout_text = stdout_bytes.decode("utf-8", errors="replace")
        stderr_text = stderr_bytes.decode("utf-8", errors="replace")

        if proc.returncode != 0:
            raise self._classify_cli_error(proc.returncode or 1, stdout_text, stderr_text)

        text = self._extract_json_envelope_text(stdout_text).strip()
        if not text:
            raise LLMError(
                "Gemini CLI completed successfully but returned an empty response. "
                f"Stderr: {_strip_ansi(stderr_text)[:300]}"
            )
        return text

    async def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        binary_path = self._resolve_binary()
        prompt = self._build_prompt(system_prompt, user_prompt="", messages=messages)
        args = self._build_args(binary_path, prompt, output_format="stream-json")

        try:
            proc = await asyncio.create_subprocess_exec(
                *args,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
                cwd=tempfile.gettempdir(),
                env=self._subprocess_env(),
            )
        except OSError as exc:
            raise LLMError(f"Failed to launch Gemini CLI ('{binary_path}'): {exc}") from exc

        emitted_parts: list[str] = []
        raw_stdout_lines: list[str] = []
        stream_error_msg: str | None = None
        loop = asyncio.get_running_loop()
        deadline = loop.time() + self.timeout_seconds

        try:
            assert proc.stdout is not None
            while True:
                remaining = deadline - loop.time()
                if remaining <= 0:
                    proc.kill()
                    await proc.wait()
                    raise LLMError(
                        f"Gemini CLI streaming timed out after {self.timeout_seconds}s. "
                        "Check your `gemini` CLI authentication or switch to Local Ollama in Settings."
                    )
                try:
                    raw_line = await asyncio.wait_for(proc.stdout.readline(), timeout=remaining)
                except asyncio.TimeoutError as exc:
                    proc.kill()
                    await proc.wait()
                    raise LLMError(
                        f"Gemini CLI streaming timed out after {self.timeout_seconds}s."
                    ) from exc

                if not raw_line:
                    break

                line = _strip_ansi(raw_line.decode("utf-8", errors="replace")).strip()
                if not line:
                    continue
                raw_stdout_lines.append(line)

                try:
                    event = json.loads(line)
                except json.JSONDecodeError:
                    continue

                if not isinstance(event, dict):
                    continue

                ev_type = str(event.get("type", "")).lower()
                if ev_type == "error" or (ev_type == "result" and event.get("status") == "error"):
                    err = event.get("error") or event.get("message") or "Unknown Gemini CLI stream error"
                    stream_error_msg = err.get("message", str(err)) if isinstance(err, dict) else str(err)
                    continue

                if ev_type == "message":
                    role = str(event.get("role", "")).lower()
                    if role == "user":
                        continue
                    content = event.get("content", "")
                    if isinstance(content, list):
                        content = "".join(
                            str(part.get("text", "")) if isinstance(part, dict) else str(part)
                            for part in content
                        )
                    if not isinstance(content, str) or not content:
                        continue

                    if event.get("delta"):
                        emitted_parts.append(content)
                        yield content
                    else:
                        so_far = "".join(emitted_parts)
                        if content.startswith(so_far):
                            remainder = content[len(so_far) :]
                            if remainder:
                                emitted_parts.append(remainder)
                                yield remainder
                        elif not so_far:
                            emitted_parts.append(content)
                            yield content
                elif isinstance(event.get("response"), str) and not emitted_parts:
                    # Single-payload JSON returned instead of JSONL message events
                    for chunk in _chunk_text_for_stream(event["response"]):
                        emitted_parts.append(chunk)
                        yield chunk

            remaining = max(1.0, deadline - loop.time())
            stderr_bytes = b""
            if proc.stderr is not None:
                try:
                    stderr_bytes = await asyncio.wait_for(proc.stderr.read(), timeout=remaining)
                except asyncio.TimeoutError:
                    pass
            await asyncio.wait_for(proc.wait(), timeout=5.0)
            stderr_text = stderr_bytes.decode("utf-8", errors="replace")

        except LLMError:
            raise
        except Exception as exc:
            raise LLMError(f"Gemini CLI streaming failed: {exc}") from exc
        finally:
            # A browser stop or disconnect can cancel the generator mid-read.
            if proc.returncode is None:
                try:
                    proc.kill()
                except ProcessLookupError:
                    pass
                await proc.wait()

        if emitted_parts:
            return

        joined_stdout = "\n".join(raw_stdout_lines).strip()

        # If `stream-json` is not supported by an older CLI build, cleanly fall back to `complete`
        combined_err = f"{stderr_text}\n{joined_stdout}".lower()
        if proc.returncode != 0 and ("stream-json" in combined_err or "output-format" in combined_err):
            full_text = await self.complete(
                system_prompt=system_prompt,
                user_prompt="",
                messages=messages,
                temperature=temperature,
            )
            for chunk in _chunk_text_for_stream(full_text):
                yield chunk
            return

        if stream_error_msg:
            raise LLMError(f"Gemini CLI stream error: {stream_error_msg}")

        if proc.returncode != 0:
            raise self._classify_cli_error(proc.returncode or 1, joined_stdout, stderr_text)

        # Fallback: single payload across multiple lines (pretty-printed JSON or plain text)
        fallback_text = self._extract_json_envelope_text(joined_stdout).strip()
        if not fallback_text:
            raise LLMError(
                "Gemini CLI stream produced no assistant output. "
                f"Stderr: {_strip_ansi(stderr_text)[:300]}"
            )
        for chunk in _chunk_text_for_stream(fallback_text):
            yield chunk


async def _probe_ollama(base_url: str, timeout: float = 2.0) -> tuple[bool, list[str]]:
    url = f"{base_url.rstrip('/')}/api/tags"
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url)
            if resp.status_code != 200:
                return False, []
            data = resp.json()
            models_raw = data.get("models", []) if isinstance(data, dict) else []
            names = [
                str(item["name"])
                for item in models_raw
                if isinstance(item, dict) and item.get("name")
            ]
            return True, names
    except Exception:
        return False, []


async def list_ollama_models(base_url: str) -> list[str]:
    """Return installed model names from a local Ollama server, or [] if unreachable."""
    _, models = await _probe_ollama(base_url or settings.ollama_base_url, timeout=2.0)
    return models


class OllamaProvider(BaseLLMProvider):
    """Zero-cost offline local LLM provider using Ollama's `/api/chat` HTTP API."""

    name = "ollama"

    def __init__(
        self,
        base_url: str | None = None,
        model: str | None = None,
        timeout_seconds: float = OLLAMA_DEFAULT_READ_TIMEOUT,
        num_ctx: int = OLLAMA_DEFAULT_NUM_CTX,
    ) -> None:
        self.base_url = (base_url or settings.ollama_base_url or "http://127.0.0.1:11434").rstrip("/")
        self.model = (model or settings.ollama_model or "gemma3:12b").strip()
        self.model_name = self.model
        self.timeout_seconds = float(timeout_seconds)
        self.num_ctx = int(num_ctx)

    def _http_timeout(self) -> httpx.Timeout:
        return httpx.Timeout(
            connect=10.0,
            read=self.timeout_seconds,
            write=30.0,
            pool=10.0,
        )

    @staticmethod
    def _build_messages(
        system_prompt: str,
        user_prompt: str = "",
        messages: list[dict[str, str]] | None = None,
    ) -> list[dict[str, str]]:
        payload: list[dict[str, str]] = []
        if system_prompt.strip():
            payload.append({"role": "system", "content": system_prompt})
        payload.extend(_normalize_messages(messages))
        if user_prompt.strip():
            payload.append({"role": "user", "content": user_prompt})
        return payload

    def _translate_http_error(self, status_code: int, body: str) -> LLMError:
        if status_code == 404 or "not found" in body.lower():
            return LLMError(
                f"Ollama model '{self.model}' was not found at {self.base_url}. "
                f"Pull it with `ollama pull {self.model}` or select an installed model in Settings."
            )
        return LLMError(f"Ollama returned HTTP {status_code}: {body[:400]}")

    async def _chat_once(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None,
        temperature: float,
        json_mode: bool = False,
    ) -> str:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": self._build_messages(system_prompt, user_prompt=user_prompt, messages=messages),
            "stream": False,
            "options": {
                "num_ctx": self.num_ctx,
                "temperature": temperature,
            },
        }
        if json_mode:
            body["format"] = "json"

        timeout = self._http_timeout()
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                resp = await client.post(f"{self.base_url}/api/chat", json=body)
        except httpx.ConnectError as exc:
            raise LLMError(
                f"Could not connect to Ollama at {self.base_url}. Start Ollama (`ollama serve` "
                "or open the Ollama desktop app) or switch LLM Provider to Gemini CLI in Settings."
            ) from exc
        except httpx.TimeoutException as exc:
            raise LLMError(
                f"Ollama request to model '{self.model}' timed out after {self.timeout_seconds}s."
            ) from exc
        except httpx.HTTPError as exc:
            raise LLMError(f"Ollama HTTP error: {exc}") from exc

        if resp.status_code >= 400:
            raise self._translate_http_error(resp.status_code, resp.text)

        try:
            data = resp.json()
        except ValueError as exc:
            raise LLMError(f"Ollama returned invalid JSON response: {resp.text[:300]}") from exc

        raw_content = (data.get("message") or {}).get("content", "")
        if not isinstance(raw_content, str):
            raise LLMError(f"Ollama model '{self.model}' returned a non-text response.")
        content = _strip_think_blocks(raw_content).strip()
        if not content:
            raise LLMError(f"Ollama model '{self.model}' returned an empty response.")
        return content

    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        return await self._chat_once(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            messages=messages,
            temperature=temperature,
            json_mode=False,
        )

    async def _complete_json_raw(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_model: type[T],
    ) -> str:
        del schema_model
        return await self._chat_once(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            messages=None,
            temperature=0.4,
            json_mode=True,
        )

    async def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        body: dict[str, Any] = {
            "model": self.model,
            "messages": self._build_messages(system_prompt, messages=messages),
            "stream": True,
            "options": {
                "num_ctx": self.num_ctx,
                "temperature": temperature,
            },
        }
        timeout = self._http_timeout()
        think_filter = _ThinkStreamFilter()
        try:
            async with httpx.AsyncClient(timeout=timeout) as client:
                async with client.stream("POST", f"{self.base_url}/api/chat", json=body) as resp:
                    if resp.status_code >= 400:
                        err_body = (await resp.aread()).decode("utf-8", errors="replace")
                        raise self._translate_http_error(resp.status_code, err_body)

                    async for line in resp.aiter_lines():
                        if not line.strip():
                            continue
                        try:
                            event = json.loads(line)
                        except json.JSONDecodeError:
                            continue
                        if event.get("error"):
                            raise LLMError(f"Ollama stream error: {event['error']}")
                        chunk = (event.get("message") or {}).get("content", "")
                        if isinstance(chunk, str) and chunk:
                            filtered = think_filter.feed(chunk)
                            if filtered:
                                yield filtered
                        if event.get("done"):
                            break

            tail = think_filter.flush()
            if tail:
                yield tail
        except LLMError:
            raise
        except httpx.ConnectError as exc:
            raise LLMError(
                f"Could not connect to Ollama at {self.base_url}. Start Ollama (`ollama serve`) "
                "or switch LLM Provider to Gemini CLI in Settings."
            ) from exc
        except httpx.HTTPError as exc:
            raise LLMError(f"Ollama streaming failed: {exc}") from exc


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


def resolve_gemini_api_key(override: str | None = None) -> str:
    """
    Resolve the Gemini API key dynamically without requiring a server restart:
    1. Explicit `override` (if non-empty)
    2. Live `PROJECT_ROOT / ".env"` (`GEMINI_API_KEY=...`)
    3. `os.environ.get("GEMINI_API_KEY")`
    4. Cached `settings.gemini_api_key`
    """
    if override and override.strip():
        return override.strip()

    dotenv_val = _read_dotenv_key(PROJECT_ROOT / ".env", "GEMINI_API_KEY")
    if dotenv_val:
        return dotenv_val

    env_val = os.environ.get("GEMINI_API_KEY", "").strip()
    if env_val:
        return env_val

    return (settings.gemini_api_key or "").strip()


class GeminiAPIProvider(BaseLLMProvider):
    """Google Gemini Developer API provider using `google-genai`."""

    name = "gemini"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self._explicit_api_key = api_key
        self.model = (model or settings.gemini_model or "gemini-2.5-flash").strip()
        self.model_name = self.model

    @property
    def api_key(self) -> str:
        if self._explicit_api_key is not None:
            return self._explicit_api_key.strip()
        return resolve_gemini_api_key()

    def _get_client(self) -> tuple[Any, Any]:
        resolved_key = self.api_key
        if not resolved_key:
            raise LLMError(
                "GEMINI_API_KEY is not configured. Add it to `.env` or switch LLM Provider to "
                "Gemini CLI ($0) or Local Ollama ($0) in Settings."
            )
        try:
            from google import genai
            from google.genai import types
        except ImportError as exc:
            raise LLMError(
                "The `google-genai` package is not installed. Run `uv pip install google-genai`."
            ) from exc
        return genai.Client(api_key=resolved_key), types

    @staticmethod
    def _build_contents(
        types_mod: Any,
        user_prompt: str = "",
        messages: list[dict[str, str]] | None = None,
    ) -> list[Any]:
        contents: list[Any] = []
        for msg in _normalize_messages(messages):
            role = "model" if msg["role"] == "assistant" else "user"
            contents.append(
                types_mod.Content(
                    role=role,
                    parts=[types_mod.Part.from_text(text=msg["content"])],
                )
            )
        if user_prompt.strip():
            contents.append(
                types_mod.Content(
                    role="user",
                    parts=[types_mod.Part.from_text(text=user_prompt)],
                )
            )
        if not contents:
            contents.append(
                types_mod.Content(
                    role="user",
                    parts=[types_mod.Part.from_text(text="Please respond.")],
                )
            )
        return contents

    async def _generate(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None,
        temperature: float,
        json_mode: bool = False,
    ) -> str:
        client, types = self._get_client()
        contents = self._build_contents(types, user_prompt=user_prompt, messages=messages)
        config_kwargs: dict[str, Any] = {
            "system_instruction": system_prompt or None,
            "temperature": temperature,
        }
        if json_mode:
            config_kwargs["response_mime_type"] = "application/json"
        config = types.GenerateContentConfig(**config_kwargs)

        try:
            if hasattr(client, "aio") and hasattr(client.aio, "models"):
                response = await client.aio.models.generate_content(
                    model=self.model,
                    contents=contents,
                    config=config,
                )
            else:
                response = await asyncio.to_thread(
                    client.models.generate_content,
                    model=self.model,
                    contents=contents,
                    config=config,
                )
        except Exception as exc:
            raise LLMError(f"Gemini API request failed ({self.model}): {exc}") from exc

        text = (getattr(response, "text", None) or "").strip()
        if not text:
            raise LLMError(f"Gemini API ({self.model}) returned an empty response.")
        return text

    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        return await self._generate(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            messages=messages,
            temperature=temperature,
            json_mode=False,
        )

    async def _complete_json_raw(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_model: type[T],
    ) -> str:
        del schema_model
        return await self._generate(
            system_prompt=system_prompt,
            user_prompt=user_prompt,
            messages=None,
            temperature=0.35,
            json_mode=True,
        )

    async def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        client, types = self._get_client()
        contents = self._build_contents(types, messages=messages)
        config = types.GenerateContentConfig(
            system_instruction=system_prompt or None,
            temperature=temperature,
        )
        try:
            if hasattr(client, "aio") and hasattr(client.aio, "models"):
                stream_obj = client.aio.models.generate_content_stream(
                    model=self.model,
                    contents=contents,
                    config=config,
                )
                if inspect.isawaitable(stream_obj):
                    stream_obj = await stream_obj
                async for chunk in stream_obj:
                    delta = getattr(chunk, "text", None)
                    if delta:
                        yield delta
            else:
                def _collect() -> list[str]:
                    parts: list[str] = []
                    for chunk in client.models.generate_content_stream(
                        model=self.model,
                        contents=contents,
                        config=config,
                    ):
                        delta = getattr(chunk, "text", None)
                        if delta:
                            parts.append(delta)
                    return parts

                for piece in await asyncio.to_thread(_collect):
                    yield piece
        except LLMError:
            raise
        except Exception as exc:
            raise LLMError(f"Gemini API streaming failed ({self.model}): {exc}") from exc


class AnthropicProvider(BaseLLMProvider):
    """Anthropic Claude provider using `anthropic.AsyncAnthropic`."""

    name = "anthropic"

    def __init__(self, api_key: str | None = None, model: str | None = None) -> None:
        self.api_key = (api_key if api_key is not None else settings.anthropic_api_key).strip()
        self.model = (model or settings.anthropic_model or "claude-sonnet-4-5").strip()
        self.model_name = self.model

    def _get_client(self) -> Any:
        if not self.api_key:
            raise LLMError(
                "ANTHROPIC_API_KEY is not configured. Add it to `.env` or switch LLM Provider to "
                "Gemini CLI ($0) or Local Ollama ($0) in Settings."
            )
        try:
            import anthropic
        except ImportError as exc:
            raise LLMError(
                "The `anthropic` package is not installed. Run `uv pip install anthropic`."
            ) from exc
        return anthropic.AsyncAnthropic(api_key=self.api_key)

    @staticmethod
    def _build_anthropic_messages(
        user_prompt: str = "",
        messages: list[dict[str, str]] | None = None,
    ) -> list[dict[str, str]]:
        raw = _normalize_messages(messages)
        if user_prompt.strip():
            raw.append({"role": "user", "content": user_prompt.strip()})

        merged: list[dict[str, str]] = []
        for item in raw:
            if merged and merged[-1]["role"] == item["role"]:
                merged[-1]["content"] += "\n\n" + item["content"]
            else:
                merged.append({"role": item["role"], "content": item["content"]})

        if not merged or merged[0]["role"] != "user":
            merged.insert(0, {"role": "user", "content": "Please begin."})
        return merged

    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        client = self._get_client()
        payload_messages = self._build_anthropic_messages(user_prompt=user_prompt, messages=messages)
        try:
            response = await client.messages.create(
                model=self.model,
                max_tokens=4096,
                temperature=temperature,
                system=system_prompt,
                messages=payload_messages,
            )
        except Exception as exc:
            raise LLMError(f"Anthropic API request failed ({self.model}): {exc}") from exc

        parts = [
            getattr(block, "text", "")
            for block in getattr(response, "content", [])
            if getattr(block, "type", None) == "text"
        ]
        text = "".join(parts).strip()
        if not text:
            raise LLMError(f"Anthropic ({self.model}) returned an empty response.")
        return text

    async def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        client = self._get_client()
        payload_messages = self._build_anthropic_messages(messages=messages)
        try:
            async with client.messages.stream(
                model=self.model,
                max_tokens=4096,
                temperature=temperature,
                system=system_prompt,
                messages=payload_messages,
            ) as stream:
                async for text in stream.text_stream:
                    if text:
                        yield text
        except LLMError:
            raise
        except Exception as exc:
            raise LLMError(f"Anthropic streaming failed ({self.model}): {exc}") from exc


def get_llm_provider(
    runtime_cfg: AppRuntimeConfig,
    model_override: str | None = None,
) -> BaseLLMProvider:
    """
    Instantiate the active LLM provider from persisted runtime config + env settings.
    When `provider == "antigravity_cli"` and `model_override` is non-empty (e.g.
    `"gemini-4-neon"` for Life Story interviewing/assimilation), uses `model_override`;
    for other providers `model_override` is safely ignored.
    """
    provider = (runtime_cfg.llm_provider or settings.llm_provider or "antigravity_cli").strip().lower()
    if provider == "antigravity_cli":
        override = (model_override or "").strip()
        selected_model = (
            override
            or getattr(runtime_cfg, "antigravity_model", None)
            or getattr(settings, "antigravity_model", "gemini-helium")
            or "gemini-helium"
        )
        return AntigravityCLIProvider(
            binary=getattr(settings, "antigravity_cli_bin", "agy"),
            model=selected_model,
            timeout_seconds=getattr(settings, "antigravity_cli_timeout_seconds", 180),
        )
    if provider == "gemini_cli":
        return GeminiCLIProvider(
            binary=settings.gemini_cli_bin,
            model=runtime_cfg.gemini_cli_model or settings.gemini_cli_model,
            timeout_seconds=settings.gemini_cli_timeout_seconds,
        )
    if provider == "ollama":
        return OllamaProvider(
            base_url=runtime_cfg.ollama_base_url or settings.ollama_base_url,
            model=runtime_cfg.ollama_model or settings.ollama_model,
        )
    if provider == "gemini":
        return GeminiAPIProvider(
            model=runtime_cfg.gemini_model or settings.gemini_model,
        )
    if provider == "anthropic":
        return AnthropicProvider(
            api_key=settings.anthropic_api_key,
            model=runtime_cfg.anthropic_model or settings.anthropic_model,
        )
    raise LLMError(f"Unsupported LLM provider: '{provider}'")


async def check_llm_diagnostics(runtime_cfg: AppRuntimeConfig) -> dict[str, Any]:
    """Check availability of all local and cloud LLM providers with a short 2s Ollama probe."""
    active_provider = (runtime_cfg.llm_provider or settings.llm_provider or "antigravity_cli").strip().lower()
    agy_path = resolve_antigravity_cli_bin(getattr(settings, "antigravity_cli_bin", "agy"))
    gemini_cli_path = shutil.which(settings.gemini_cli_bin)
    ollama_url = (runtime_cfg.ollama_base_url or settings.ollama_base_url or "http://127.0.0.1:11434").rstrip("/")
    ollama_reachable, ollama_models = await _probe_ollama(ollama_url, timeout=2.0)

    return {
        "active_provider": active_provider,
        "antigravity_cli_available": bool(agy_path),
        "antigravity_cli_path": agy_path,
        "antigravity_model": (
            getattr(runtime_cfg, "antigravity_model", None)
            or getattr(settings, "antigravity_model", "gemini-helium")
            or "gemini-helium"
        ).strip(),
        "gemini_cli_available": bool(gemini_cli_path),
        "gemini_cli_path": gemini_cli_path,
        "gemini_cli_model": (runtime_cfg.gemini_cli_model or settings.gemini_cli_model or "").strip(),
        "ollama_reachable": ollama_reachable,
        "ollama_base_url": ollama_url,
        "ollama_models": ollama_models,
        "ollama_model": (runtime_cfg.ollama_model or settings.ollama_model or "").strip(),
        "gemini_api_configured": bool(resolve_gemini_api_key()),
        "anthropic_api_configured": bool(settings.anthropic_api_key.strip()),
    }
