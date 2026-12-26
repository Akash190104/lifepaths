from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PROJECT_ROOT / "data"
MEDIA_DIR = DATA_DIR / "media"
REFERENCE_MEDIA_DIR = MEDIA_DIR / "reference"
TWINS_MEDIA_DIR = MEDIA_DIR / "twins"
LIVEPORTRAIT_DIR = PROJECT_ROOT / "vendor" / "LivePortrait"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # Server
    host: str = "127.0.0.1"
    port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # Storage
    database_url: str = f"sqlite+aiosqlite:///{DATA_DIR / 'lifepaths.db'}"

    # LLM Layer (defaults to $0-cost Google Antigravity CLI, Gemini CLI, or Ollama)
    llm_provider: Literal["antigravity_cli", "gemini_cli", "ollama", "gemini", "anthropic"] = (
        "antigravity_cli"
    )
    antigravity_cli_bin: str = "agy"
    antigravity_model: str = "gemini-helium"
    antigravity_cli_timeout_seconds: int = 180

    gemini_cli_bin: str = "gemini"
    gemini_cli_model: str = ""  # empty = use Gemini CLI default account model
    gemini_cli_timeout_seconds: int = 180

    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "gemma3:12b"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_image_model: str = "gemini-2.5-flash-image"

    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-4-5"

    # Voice Layer (TTS)
    tts_provider: Literal["f5_tts", "elevenlabs", "disabled"] = "f5_tts"
    f5_tts_quantization: int = 0  # 0, 4, or 8 for f5-tts-mlx
    f5_tts_speed: float = 1.0
    elevenlabs_api_key: str = ""
    elevenlabs_voice_id: str = ""
    elevenlabs_model_id: str = "eleven_multilingual_v2"

    # Visual Avatar Layer
    avatar_mode: Literal["css_waveform", "portrait_only", "liveportrait_loops"] = "liveportrait_loops"
    liveportrait_dir: str = str(LIVEPORTRAIT_DIR)
    liveportrait_python: str = ""  # optional path to dedicated LivePortrait venv python
    liveportrait_idle_driving: str = ""
    liveportrait_speaking_driving: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()


def ensure_data_dirs() -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    REFERENCE_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    TWINS_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
