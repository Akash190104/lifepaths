from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
import io
import json
from pathlib import Path
import struct
from typing import Any, TypeVar
import wave

import httpx
from fastapi.testclient import TestClient
from PIL import Image
import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.orm import sessionmaker
from sqlmodel.ext.asyncio.session import AsyncSession

import database
import main
from models import (
    AppRuntimeConfig,
    EpisodicVignette,
    FourDimensionalMemory,
    FutureTwin,
    GeneratedTwinBlueprint,
    InterviewAssimilateLLMOutput,
    InterviewTurnLLMOutput,
    MemoryDimension,
    OptionCSynthesisResult,
    TimelineMilestone,
    UserProfile,
)
import services.avatar as avatar_service
from services.llm import BaseLLMProvider, LLMError
from services.tts import BaseTTSProvider, TTSError

T = TypeVar("T")


# ---------------------------------------------------------------------------
# Helpers: WAV & PNG Generators + SSE Parser
# ---------------------------------------------------------------------------


def make_wav_bytes(duration_sec: float = 0.2, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    n_frames = int(duration_sec * sample_rate)
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack(f"<{n_frames}h", *([0] * n_frames)))
    return buf.getvalue()


def make_image_bytes(width: int = 1600, height: int = 1200, fmt: str = "PNG") -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGBA", (width, height), (43, 76, 126, 255))
    img.save(buf, format=fmt)
    return buf.getvalue()


def parse_sse_events(raw_text: str) -> list[tuple[str, dict[str, Any]]]:
    events: list[tuple[str, dict[str, Any]]] = []
    for block in raw_text.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = "message"
        data_lines: list[str] = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line[len("event:") :].strip()
            elif line.startswith("data:"):
                data_lines.append(line[len("data:") :].strip())
        if data_lines:
            events.append((event_name, json.loads("\n".join(data_lines))))
    return events


# ---------------------------------------------------------------------------
# Deterministic Mock LLM & TTS Providers
# ---------------------------------------------------------------------------


class MockLLMProvider(BaseLLMProvider):
    def __init__(self) -> None:
        self.fail_next_complete_json = False
        self.fail_roundtable_json_once = False
        self.calls: list[str] = []

    async def complete(
        self,
        system_prompt: str,
        user_prompt: str,
        messages: list[dict[str, str]] | None = None,
        temperature: float = 0.7,
    ) -> str:
        self.calls.append("complete")
        return (
            "Looking back honestly, the real cost was missing those quiet Sunday mornings with family, "
            "even though the career craft became far stronger."
        )

    async def complete_json(
        self,
        system_prompt: str,
        user_prompt: str,
        schema_model: type[T],
    ) -> T:
        self.calls.append(f"complete_json:{schema_model.__name__}")
        if self.fail_next_complete_json:
            self.fail_next_complete_json = False
            raise LLMError("Simulated transient LLM failure")

        if schema_model is OptionCSynthesisResult:
            return schema_model(  # type: ignore[return-value]
                domain="career",
                latent_tension="Deep intellectual autonomy vs. financial & geographic stability",
                option_c_title="Independent Applied Research Studio",
                option_c_description=(
                    "Partner with two domain labs on retainer fellowships while living near family, "
                    "retaining IP ownership without traditional startup burn."
                ),
                option_c_rationale=(
                    "Reframes the institutional vehicle rather than splitting time 50/50, while "
                    "introducing client-pipeline risk and slower prestige signaling."
                ),
            )

        if schema_model is GeneratedTwinBlueprint:
            path_key = "A"
            for candidate in ("PATH A", "PATH B", "PATH C"):
                if candidate in user_prompt:
                    path_key = candidate[-1]
                    break
            horizon = 10
            for h in (5, 10, 30):
                if f"T + {h} years" in user_prompt:
                    horizon = h
                    break

            memories = FourDimensionalMemory(
                evaluative=MemoryDimension(
                    summary=f"Path {path_key} compounded steadily over {horizon} years with clear practical milestones.",
                    concrete_details=[
                        f"Led flagship project in year {min(3, horizon)}",
                        "Built durable financial cushion with disciplined savings",
                        "Mastered cross-functional execution under pressure",
                    ],
                    signature_quote=f"By year {horizon}, the practical scorecard on Path {path_key} was undeniable.",
                ),
                affective=MemoryDimension(
                    summary="Ordinary Tuesdays feel calm in the morning and stretched in late afternoon.",
                    concrete_details=[
                        "Quiet 7am coffee before inbox noise",
                        "Occasional Sunday evening restlessness",
                        "Deep flow states twice a week",
                    ],
                    signature_quote="My nervous system finally learned a sustainable cadence.",
                ),
                eudaimonic=MemoryDimension(
                    summary="My work stayed aligned with curiosity and integrity even when incentives drifted.",
                    concrete_details=[
                        "Mentored three younger engineers who stayed close friends",
                        "Refused two lucrative deals that violated core values",
                        "Built a reputation for candor",
                    ],
                    signature_quote="I recognize the person in the mirror and respect who I became.",
                ),
                tradeoffs_and_regrets=MemoryDimension(
                    summary=(
                        f"Choosing Path {path_key} permanently closed alternate doors and demanded real sacrifice."
                    ),
                    concrete_details=[
                        "Lost touch with two close college friends after relocating",
                        "Still feel quiet envy toward the unchosen paths during holidays",
                        "Carrying nagging regret about deferring a sabbatical",
                    ],
                    signature_quote="Nothing here was free; I paid for this stability with a narrower horizon.",
                ),
                timeline_milestones=[
                    TimelineMilestone(
                        year_offset=1,
                        age=29,
                        headline=f"First inflection point on Path {path_key}",
                        detail="Early friction exposed naive assumptions from day one.",
                        emotional_tone="uncertain",
                    ),
                    TimelineMilestone(
                        year_offset=horizon,
                        age=28 + horizon,
                        headline=f"Year {horizon} reckoning",
                        detail="Harvested long-term compounding alongside irreversible opportunity costs.",
                        emotional_tone="grounded",
                    ),
                ],
                episodic_vignettes=[
                    EpisodicVignette(
                        title="Rainy Tuesday Morning",
                        setting="Kitchen table at 7:15 AM with black coffee",
                        memory="Realized how much quieter ambition feels once you stop performing.",
                        dimension="affective",
                    ),
                    EpisodicVignette(
                        title="The Closed Door",
                        setting="Airport gate after declining a reunion invite",
                        memory="Felt the unmistakable ache of the trade-off I signed up for.",
                        dimension="tradeoffs_and_regrets",
                    ),
                ],
                blind_spots=[
                    "Over-rationalizing sunk costs as inevitable wisdom",
                    "Underestimating how much luck cushioned year two",
                ],
            )
            return schema_model(  # type: ignore[return-value]
                display_name=f"Maya at {28 + horizon} · Path {path_key}",
                future_role=f"Principal Lead ({path_key})",
                future_location={"A": "Boston", "B": "San Francisco", "C": "Seattle"}[path_key],
                visual_context=f"Natural window light portrait tailored to Path {path_key}",
                persona_summary=f"Candid future self who lived Path {path_key} for {horizon} years.",
                speaking_style="Warm, concrete, unsentimental, first-person reflective prose.",
                memories=memories,
            )

        if schema_model.__name__ == "RoundtableTurnOutput":
            if self.fail_roundtable_json_once:
                self.fail_roundtable_json_once = False
                raise LLMError("Malformed JSON from model")

            speaking = "A"
            for key in ("A", "B", "C"):
                if f"Respond now as Path {key}" in user_prompt:
                    speaking = key
                    break
            target = {"A": "B", "B": "C", "C": "A"}[speaking]
            return schema_model(  # type: ignore[return-value]
                content=(
                    f"As Path {speaking}, I want to challenge Path {target}'s optimism here — "
                    "there is a real cost and sacrifice you're glossing over, even though my own "
                    "path carried regret and exhaustion on ordinary Tuesdays."
                ),
                critique_target=target,
                cited_dimensions=["evaluative", "tradeoffs_and_regrets"],
            )

        if schema_model is InterviewTurnLLMOutput:
            return schema_model(  # type: ignore[return-value]
                assistant_message=(
                    "It sounds like you're at a real hinge point between deep craft and autonomy. "
                    "Who are the key people in your life whose routines or needs weigh heavily on this chapter?"
                ),
                covered_topics=["chapter", "story", "values"],
                ready_to_assimilate=False,
            )

        if schema_model is InterviewAssimilateLLMOutput:
            return schema_model(  # type: ignore[return-value]
                name="Maya Chen",
                age=29,
                location="Boston, MA",
                current_role="Senior ML Systems Engineer",
                life_story=(
                    "Growing up between Taipei and New England taught me to prize both intellectual "
                    "independence and quiet rootedness near the people I love.\n\n"
                    "Over the past six years in machine learning systems, I've realized I do my best "
                    "work when building tools with direct human craft rather than chasing pure status."
                ),
                core_values=["intellectual autonomy", "craft", "family presence", "honesty"],
                key_relationships="Partner Sam in Boston; aging parents an hour away.",
                fears_and_constraints="Burnout from performative work; losing touch with family.",
                aspirations="Build a durable body of independent technical work without sacrificing presence.",
                synthesis_summary=(
                    "Your story centers on protecting deep creative autonomy while staying genuinely "
                    "rooted near family rather than trading presence for institutional prestige."
                ),
            )

        raise AssertionError(f"Unexpected schema_model in MockLLMProvider: {schema_model}")

    async def stream_chat(
        self,
        system_prompt: str,
        messages: list[dict[str, str]],
        temperature: float = 0.75,
    ) -> AsyncIterator[str]:
        self.calls.append("stream_chat")
        chunks = [
            "Looking back on that ordinary Tuesday morning, ",
            "my career project shipped cleanly, ",
            "yet I still carry quiet regret about the sacrifice ",
            "and what I gave up to stay aligned with my values.",
        ]
        for chunk in chunks:
            yield chunk


class MockTTSProvider(BaseTTSProvider):
    name = "mock_tts"

    def __init__(self, should_fail: bool = False) -> None:
        self.should_fail = should_fail
        self.calls: list[dict[str, Any]] = []

    async def synthesize(
        self,
        text: str,
        output_path: Path,
        ref_audio_path: Path | None = None,
        ref_text: str = "",
        voice_id: str = "",
    ) -> Path | None:
        self.calls.append(
            {
                "text": text,
                "output_path": output_path,
                "ref_audio_path": ref_audio_path,
                "ref_text": ref_text,
                "voice_id": voice_id,
            }
        )
        if self.should_fail:
            raise TTSError("Simulated local F5-TTS failure")
        output_path.parent.mkdir(parents=True, exist_ok=True)
        output_path.write_bytes(make_wav_bytes(0.1))
        return output_path


# ---------------------------------------------------------------------------
# Isolated Pytest Fixture (Temp SQLite DB + Temp Media + Mocked Services)
# ---------------------------------------------------------------------------


@pytest_asyncio.fixture(loop_scope="function")
async def api_env(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_path = tmp_path / "test_lifepaths.db"
    test_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_path}",
        echo=False,
        future=True,
        connect_args={"check_same_thread": False},
    )
    test_session_factory = sessionmaker(
        test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    media_dir = tmp_path / "media"
    ref_dir = media_dir / "reference"
    twins_dir = media_dir / "twins"
    ref_dir.mkdir(parents=True, exist_ok=True)
    twins_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(database, "engine", test_engine)
    monkeypatch.setattr(database, "async_session_factory", test_session_factory)
    monkeypatch.setattr(main, "MEDIA_DIR", media_dir)
    monkeypatch.setattr(main, "REFERENCE_MEDIA_DIR", ref_dir)
    monkeypatch.setattr(main, "TWINS_MEDIA_DIR", twins_dir)

    mock_llm = MockLLMProvider()
    mock_tts = MockTTSProvider()
    llm_model_overrides: list[str | None] = []

    def fake_get_llm_provider(_cfg: AppRuntimeConfig, model_override: str | None = None):
        llm_model_overrides.append(model_override)
        return mock_llm

    monkeypatch.setattr(main, "get_llm_provider", fake_get_llm_provider)
    monkeypatch.setattr(main, "get_tts_provider", lambda _cfg: mock_tts)

    async def fake_check_llm_diagnostics(cfg: AppRuntimeConfig) -> dict[str, Any]:
        return {
            "active_provider": cfg.llm_provider,
            "gemini_cli_available": True,
            "ollama_reachable": False,
            "ollama_models": ["gemma3:12b"],
            "gemini_api_configured": False,
            "anthropic_api_configured": False,
        }

    monkeypatch.setattr(main, "check_llm_diagnostics", fake_check_llm_diagnostics)
    monkeypatch.setattr(
        main,
        "check_tts_diagnostics",
        lambda: {
            "f5_tts_mlx_available": True,
            "f5_tts_cli_available": False,
            "ffmpeg_available": True,
            "elevenlabs_configured": False,
        },
    )
    monkeypatch.setattr(
        main,
        "check_avatar_diagnostics",
        lambda: {
            "gemini_image_ready": False,
            "liveportrait_installed": False,
            "liveportrait_weights_ready": False,
            "ffmpeg_available": True,
        },
    )

    async def fake_normalize_ref_audio(src_path: Path, dst_wav_path: Path) -> Path:
        dst_wav_path.parent.mkdir(parents=True, exist_ok=True)
        dst_wav_path.write_bytes(make_wav_bytes(0.2, 24000))
        return dst_wav_path

    monkeypatch.setattr(main, "normalize_reference_audio", fake_normalize_ref_audio)

    async def fake_generate_twin_avatar(
        twin: FutureTwin,
        profile: UserProfile,
        avatar_mode: str,
        horizon_years: int,
    ) -> dict[str, Any]:
        twin_dir = twins_dir / twin.id
        twin_dir.mkdir(parents=True, exist_ok=True)
        portrait = twin_dir / "portrait.png"
        portrait.write_bytes(make_image_bytes(256, 256))
        result: dict[str, Any] = {
            "portrait_path": f"twins/{twin.id}/portrait.png",
            "idle_video_path": None,
            "speaking_video_path": None,
            "avatar_status": "portrait_ready",
            "avatar_error": None,
        }
        if avatar_mode == "liveportrait_loops":
            idle = twin_dir / "idle_listening.mp4"
            speaking = twin_dir / "speaking_loop.mp4"
            idle.write_bytes(b"fake-mp4-idle")
            speaking.write_bytes(b"fake-mp4-speaking")
            result["idle_video_path"] = f"twins/{twin.id}/idle_listening.mp4"
            result["speaking_video_path"] = f"twins/{twin.id}/speaking_loop.mp4"
            result["avatar_status"] = "loops_ready"
        return result

    monkeypatch.setattr(main, "generate_twin_avatar", fake_generate_twin_avatar)

    async with main.lifespan(main.app):
        transport = httpx.ASGITransport(app=main.app)
        async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
            yield {
                "client": client,
                "llm": mock_llm,
                "tts": mock_tts,
                "llm_model_overrides": llm_model_overrides,
                "media_dir": media_dir,
                "twins_dir": twins_dir,
            }

    await test_engine.dispose()


# ---------------------------------------------------------------------------
# 1. Health & Runtime Settings
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_health_and_settings_update(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]

    health_resp = await client.get("/api/health")
    assert health_resp.status_code == 200
    health = health_resp.json()
    assert health["status"] == "ok"
    assert "runtime" in health
    assert set(health["diagnostics"].keys()) == {"llm", "tts", "avatar"}

    settings_resp = await client.get("/api/settings")
    assert settings_resp.status_code == 200
    initial = settings_resp.json()
    assert initial["runtime"]["llm_provider"] in (
        "antigravity_cli",
        "gemini_cli",
        "ollama",
        "gemini",
        "anthropic",
    )
    assert initial["runtime"]["antigravity_model"] == "gemini-helium"

    update_resp = await client.put(
        "/api/settings",
        json={
            "llm_provider": "ollama",
            "ollama_model": "qwen2.5:14b",
            "tts_provider": "f5_tts",
            "avatar_mode": "portrait_only",
        },
    )
    assert update_resp.status_code == 200
    updated = update_resp.json()
    assert updated["runtime"]["llm_provider"] == "ollama"
    assert updated["runtime"]["ollama_model"] == "qwen2.5:14b"
    assert updated["runtime"]["tts_provider"] == "f5_tts"
    assert updated["runtime"]["avatar_mode"] == "portrait_only"
    assert updated["diagnostics"]["llm"]["active_provider"] == "ollama"

    # Confirm persistence across reads
    verify_resp = await client.get("/api/settings")
    assert verify_resp.status_code == 200
    assert verify_resp.json()["runtime"]["ollama_model"] == "qwen2.5:14b"


# ---------------------------------------------------------------------------
# 2. Profile CRUD + Reference Voice & Face Uploads
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_profile_crud_and_media_uploads(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]
    media_dir: Path = api_env["media_dir"]

    r_get = await client.get("/api/profile")
    assert r_get.status_code == 200
    assert r_get.json()["id"] == 1

    r_put = await client.put(
        "/api/profile",
        json={
            "name": "Maya Chen",
            "age": 28,
            "location": "Boston, MA",
            "current_role": "ML Research Engineer",
            "life_story": "Grew up between Taipei and New England; drawn to both craft and autonomy.",
            "core_values": ["autonomy", "craft", "family presence"],
            "key_relationships": "Partner Sam; aging parents nearby.",
            "fears_and_constraints": "Don't want to burn out chasing prestige.",
            "aspirations": "Build durable tools that actually help people think clearly.",
            "reference_voice_transcript": "",
            "elevenlabs_voice_id": "",
        },
    )
    assert r_put.status_code == 200
    prof = r_put.json()
    assert prof["name"] == "Maya Chen"
    assert prof["core_values"] == ["autonomy", "craft", "family presence"]

    # Upload voice sample + transcript
    r_voice = await client.post(
        "/api/profile/voice",
        files={"file": ("sample.wav", make_wav_bytes(0.3), "audio/wav")},
        data={"transcript": "This is my calibration voice sample for lifepaths."},
    )
    assert r_voice.status_code == 200
    voice_prof = r_voice.json()
    assert voice_prof["reference_voice_url"] == "/media/reference/reference_voice.wav"
    assert (
        voice_prof["reference_voice_transcript"]
        == "This is my calibration voice sample for lifepaths."
    )
    assert (media_dir / "reference" / "reference_voice.wav").exists()

    # Upload oversized RGBA PNG face -> normalized to RGB <= 1024px JPEG
    r_face = await client.post(
        "/api/profile/face",
        files={"file": ("portrait.png", make_image_bytes(1600, 1200, "PNG"), "image/png")},
    )
    assert r_face.status_code == 200
    face_prof = r_face.json()
    assert face_prof["reference_face_url"] == "/media/reference/reference_face.jpg"

    saved_face = media_dir / "reference" / "reference_face.jpg"
    assert saved_face.exists()
    with Image.open(saved_face) as img:
        assert img.mode == "RGB"
        assert img.format == "JPEG"
        assert max(img.size) <= 1024

    # Invalid image rejected cleanly
    r_bad_face = await client.post(
        "/api/profile/face",
        files={"file": ("broken.jpg", b"not-an-image", "image/jpeg")},
    )
    assert r_bad_face.status_code == 400


# ---------------------------------------------------------------------------
# 3. Preview Option C + Sessions Across 5/10/30 Yr Horizons + 4D Memory Check
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize("horizon_years", [5, 10, 30])
async def test_preview_option_c_and_create_session_horizons(
    api_env: dict[str, Any],
    horizon_years: int,
) -> None:
    client: httpx.AsyncClient = api_env["client"]

    # Preview Option C
    preview_resp = await client.post(
        "/api/sessions/preview-option-c",
        json={
            "title": "Research Lab vs. Founding a Startup",
            "context": "Weighing deep scientific runway against high-variance ownership.",
            "horizon_years": horizon_years,
            "option_a_title": "Join Frontier AI Lab",
            "option_a_description": "Stable compensation and large compute cluster.",
            "option_b_title": "Co-found Seed Startup",
            "option_b_description": "High equity, high uncertainty, relocate to SF.",
        },
    )
    assert preview_resp.status_code == 200
    preview = preview_resp.json()
    assert preview["domain"] == "career"
    assert preview["option_c_title"]
    assert preview["latent_tension"]

    # Create full session
    create_resp = await client.post(
        "/api/sessions",
        json={
            "title": f"Lab vs. Startup ({horizon_years}y)",
            "context": "Evaluating long-term compounding and family presence.",
            "horizon_years": horizon_years,
            "option_a_title": "Join Frontier AI Lab",
            "option_a_description": "High compute, stable hours.",
            "option_b_title": "Co-found Seed Startup",
            "option_b_description": "Max ownership, intense early sprint.",
            "pre_leaning": "A",
            "pre_leaning_strength": 60,
            "pre_dcs_informed": 3,
            "pre_dcs_values": 2,
            "pre_dcs_support": 3,
            "pre_dcs_uncertainty": 2,
            "pre_notes": "Unsure how much autonomy I actually need.",
        },
    )
    assert create_resp.status_code == 200
    session = create_resp.json()
    assert session["status"] == "ready"
    assert session["horizon_years"] == horizon_years
    assert session["option_c_title"] == "Independent Applied Research Studio"
    assert session["pre_dcs_score"] == 62.5  # (2+3+2+3)/16 * 100
    assert [t["path_key"] for t in session["twins"]] == ["A", "B", "C"]

    for twin in session["twins"]:
        assert twin["future_age"] == 28 + horizon_years
        memories = twin["memories"]
        # Validate all 4 dimensions including mandatory anti-sycophancy tradeoffs_and_regrets
        for dim in ("evaluative", "affective", "eudaimonic", "tradeoffs_and_regrets"):
            assert memories[dim]["summary"].strip() != ""
            assert len(memories[dim]["concrete_details"]) >= 1
        assert len(memories["timeline_milestones"]) >= 2
        assert len(memories["episodic_vignettes"]) >= 2
        assert len(memories["blind_spots"]) >= 1
        assert twin["portrait_url"] == f"/media/twins/{twin['id']}/portrait.png"
        assert twin["avatar_status"] == "loops_ready"


@pytest.mark.asyncio
async def test_session_stream_custom_option_c_regenerate_and_delete(
    api_env: dict[str, Any],
) -> None:
    client: httpx.AsyncClient = api_env["client"]
    twins_dir: Path = api_env["twins_dir"]
    mock_llm: MockLLMProvider = api_env["llm"]

    # SSE session creation with custom Option C
    resp = await client.post(
        "/api/sessions/stream",
        json={
            "title": "Move Abroad vs. Stay Near Family",
            "context": "Two compelling life designs.",
            "horizon_years": 10,
            "option_a_title": "Relocate to Zurich",
            "option_a_description": "International lab role.",
            "option_b_title": "Stay in Boston",
            "option_b_description": "Close to parents and partner's network.",
            "custom_option_c_title": "Split-Season Remote Fellowship",
            "custom_option_c_description": "Nine months in Boston, three months visiting Zurich lab.",
        },
    )
    assert resp.status_code == 200
    assert "text/event-stream" in resp.headers["content-type"]

    events = parse_sse_events(resp.text)
    event_names = [e[0] for e in events]
    assert "status" in event_names
    assert "option_c" in event_names
    assert event_names.count("twin_ready") == 3
    assert event_names[-1] == "complete"

    complete_payload = dict(events)["complete"]
    session_id = complete_payload["id"]
    assert complete_payload["option_c_title"] == "Split-Season Remote Fellowship"
    assert complete_payload["latent_tension"] != ""  # inferred even with custom Option C
    assert complete_payload["domain"] == "career"

    # Regenerate avatar + reflection probes
    twin_a = complete_payload["twins"][0]
    r_avatar = await client.post(f"/api/sessions/{session_id}/twins/{twin_a['id']}/avatar")
    assert r_avatar.status_code == 200
    assert r_avatar.json()["portrait_url"] == f"/media/twins/{twin_a['id']}/portrait.png"

    r_probes = await client.get(f"/api/sessions/{session_id}/twins/{twin_a['id']}/probes")
    assert r_probes.status_code == 200
    assert len(r_probes.json()["probes"]) >= 3

    # Test failed session creation + /regenerate recovery
    mock_llm.fail_next_complete_json = True
    r_err = await client.post(
        "/api/sessions",
        json={
            "title": "Recoverable Session",
            "horizon_years": 5,
            "option_a_title": "Path One",
            "option_b_title": "Path Two",
        },
    )
    assert r_err.status_code == 200
    err_session = r_err.json()
    assert err_session["status"] == "error"
    assert err_session["error_message"]

    r_regen = await client.post(f"/api/sessions/{err_session['id']}/regenerate")
    assert r_regen.status_code == 200
    regen_session = r_regen.json()
    assert regen_session["status"] == "ready"
    assert [t["path_key"] for t in regen_session["twins"]] == ["A", "B", "C"]

    # Delete original session and verify media cleanup
    twin_media_paths = [twins_dir / t["id"] for t in complete_payload["twins"]]
    assert all(p.exists() for p in twin_media_paths)

    r_del = await client.delete(f"/api/sessions/{session_id}")
    assert r_del.status_code == 200
    assert r_del.json() == {"deleted": True}
    assert all(not p.exists() for p in twin_media_paths)

    r_missing = await client.get(f"/api/sessions/{session_id}")
    assert r_missing.status_code == 404


# ---------------------------------------------------------------------------
# 4. Direct Twin Chat SSE Streaming + Cited Dimensions + On-Demand TTS
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_direct_twin_chat_stream_and_tts(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]
    mock_tts: MockTTSProvider = api_env["tts"]
    media_dir: Path = api_env["media_dir"]

    s_resp = await client.post(
        "/api/sessions",
        json={
            "title": "PhD vs. Industry Staff Role",
            "horizon_years": 10,
            "option_a_title": "Pursue AI PhD",
            "option_b_title": "Join Industry Staff Track",
        },
    )
    assert s_resp.status_code == 200
    session = s_resp.json()
    session_id = session["id"]
    twin_a = session["twins"][0]

    # Stream chat with audio enabled
    chat_resp = await client.post(
        f"/api/sessions/{session_id}/twins/{twin_a['id']}/chat/stream",
        json={"message": "What does a normal Tuesday feel like and what do you regret?", "generate_audio": True},
    )
    assert chat_resp.status_code == 200
    events = parse_sse_events(chat_resp.text)
    names = [e[0] for e in events]
    assert names[0] == "user_message"
    assert "token" in names
    assert "message_complete" in names
    assert "audio_ready" in names
    assert names[-1] == "done"

    token_text = "".join(data["delta"] for name, data in events if name == "token")
    msg_complete = next(data for name, data in events if name == "message_complete")
    audio_ready = next(data for name, data in events if name == "audio_ready")

    assert msg_complete["content"] == token_text.strip()
    assert "tradeoffs_and_regrets" in msg_complete["cited_dimensions"]
    assert "affective" in msg_complete["cited_dimensions"]
    assert audio_ready["message_id"] == msg_complete["id"]
    assert audio_ready["audio_url"] == f"/media/twins/{twin_a['id']}/audio/{msg_complete['id']}.wav"
    assert (media_dir / "twins" / twin_a["id"] / "audio" / f"{msg_complete['id']}.wav").exists()

    # On-demand TTS should return cached audio without calling provider again
    calls_before = len(mock_tts.calls)
    tts_cached = await client.post(
        f"/api/sessions/{session_id}/messages/{msg_complete['id']}/tts"
    )
    assert tts_cached.status_code == 200
    assert tts_cached.json()["audio_url"] == audio_ready["audio_url"]
    assert len(mock_tts.calls) == calls_before

    # Second chat turn with TTS failure must NOT fail text turn
    mock_tts.should_fail = True
    chat_err_audio = await client.post(
        f"/api/sessions/{session_id}/twins/{twin_a['id']}/chat/stream",
        json={"message": "Tell me your biggest blind spot.", "generate_audio": True},
    )
    assert chat_err_audio.status_code == 200
    err_events = parse_sse_events(chat_err_audio.text)
    err_names = [e[0] for e in err_events]
    assert "message_complete" in err_names
    assert "audio_error" in err_names
    assert err_names[-1] == "done"

    # Re-enable TTS and test on-demand synthesis for the uncached message
    mock_tts.should_fail = False
    second_msg = next(data for name, data in err_events if name == "message_complete")
    tts_fresh = await client.post(
        f"/api/sessions/{session_id}/messages/{second_msg['id']}/tts"
    )
    assert tts_fresh.status_code == 200
    assert tts_fresh.json()["message_id"] == second_msg["id"]
    assert tts_fresh.json()["audio_url"].endswith(f"{second_msg['id']}.wav")
    assert len(mock_tts.calls) == calls_before + 2  # 1 failed + 1 fresh succeeded


# ---------------------------------------------------------------------------
# 5. 3-Way Roundtable SSE Streaming + Rotated Speaking Order + Critiques
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_roundtable_stream_rotated_order_and_critiques(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]
    mock_llm: MockLLMProvider = api_env["llm"]

    s_resp = await client.post(
        "/api/sessions",
        json={
            "title": "Solo Consulting vs. Executive Role",
            "horizon_years": 10,
            "option_a_title": "VP of Engineering",
            "option_b_title": "Solo Independent Advisor",
        },
    )
    session_id = s_resp.json()["id"]

    expected_orders = [
        ["A", "B", "C"],
        ["B", "C", "A"],
        ["C", "A", "B"],
    ]

    for idx, expected_order in enumerate(expected_orders):
        if idx == 2:
            # Verify graceful raw-text fallback when JSON fails for one twin
            mock_llm.fail_roundtable_json_once = True

        rt_resp = await client.post(
            f"/api/sessions/{session_id}/roundtable/stream",
            json={
                "prompt": f"Round {idx + 1}: Challenge each other's biggest blind spot.",
                "focus_tension": "autonomy vs scale",
                "generate_audio": False,
            },
        )
        assert rt_resp.status_code == 200
        events = parse_sse_events(rt_resp.text)

        thinking_order = [data["path_key"] for name, data in events if name == "twin_thinking"]
        message_events = [data for name, data in events if name == "twin_message"]
        speaker_order = [m["speaker_key"] for m in message_events]

        assert thinking_order == expected_order
        assert speaker_order == expected_order
        assert events[0][0] == "user_message"
        assert events[-1][0] == "done"
        assert events[-1][1]["round_id"]

        for msg in message_events:
            assert msg["channel"] == "roundtable"
            assert msg["content"].strip() != ""
            assert len(msg["cited_dimensions"]) >= 1
            if msg["critique_target"] is not None:
                assert msg["critique_target"] in ("A", "B", "C")
                assert msg["critique_target"] != msg["speaker_key"]


# ---------------------------------------------------------------------------
# 6. Pre vs. Post Decision Audit + DCS Delta Computation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_decision_audit_and_dcs_delta(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]

    # Pre-session ratings: informed=2, values=2, support=3, uncertainty=1
    # conflict_points = [3, 3, 2, 4] -> sum 12 / 16 * 100 = 75.0
    s_resp = await client.post(
        "/api/sessions",
        json={
            "title": "Stay in Tech vs. Medical School",
            "horizon_years": 10,
            "option_a_title": "Stay in Engineering",
            "option_b_title": "Apply to Medical School",
            "pre_leaning": "undecided",
            "pre_leaning_strength": 50,
            "pre_dcs_informed": 2,
            "pre_dcs_values": 2,
            "pre_dcs_support": 3,
            "pre_dcs_uncertainty": 1,
        },
    )
    assert s_resp.status_code == 200
    created = s_resp.json()
    session_id = created["id"]
    assert created["pre_dcs_score"] == 75.0
    assert created["dcs_delta"] is None

    # Post-session ratings: informed=5, values=4, support=4, uncertainty=4
    # conflict_points = [0, 1, 1, 1] -> sum 3 / 16 * 100 = 18.8
    # Expected dcs_delta = round(18.8 - 75.0, 1) = -56.2
    audit_resp = await client.post(
        f"/api/sessions/{session_id}/audit",
        json={
            "post_leaning": "C",
            "post_leaning_strength": 82,
            "post_dcs_informed": 5,
            "post_dcs_values": 4,
            "post_dcs_support": 4,
            "post_dcs_uncertainty": 4,
            "post_reflection": "Option C clarified how to combine clinical impact with engineering.",
            "option_c_expanded_choice": True,
            "most_valuable_dimension": "tradeoffs_and_regrets",
        },
    )
    assert audit_resp.status_code == 200
    audited = audit_resp.json()
    assert audited["status"] == "audited"
    assert audited["audited_at"] is not None
    assert audited["post_leaning"] == "C"
    assert audited["post_dcs_score"] == 18.8
    assert audited["dcs_delta"] == -56.2
    assert audited["option_c_expanded_choice"] is True
    assert audited["most_valuable_dimension"] == "tradeoffs_and_regrets"

    # Verify GET /api/sessions summary list also includes dcs_delta
    list_resp = await client.get("/api/sessions")
    assert list_resp.status_code == 200
    summaries = list_resp.json()
    matched = next(s for s in summaries if s["id"] == session_id)
    assert matched["status"] == "audited"
    assert matched["pre_dcs_score"] == 75.0
    assert matched["post_dcs_score"] == 18.8
    assert matched["dcs_delta"] == -56.2
    assert matched["option_c_expanded_choice"] is True


# ---------------------------------------------------------------------------
# 7. Real Service Integration Smoke Test (Diagnostics, Audio Norm, Pillow Avatar)
# ---------------------------------------------------------------------------


def test_real_services_diagnostics_audio_and_avatar_pipeline(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    db_path = tmp_path / "integration.db"
    test_engine = create_async_engine(
        f"sqlite+aiosqlite:///{db_path}",
        echo=False,
        future=True,
        connect_args={"check_same_thread": False},
    )
    test_session_factory = sessionmaker(
        test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    media_dir = tmp_path / "media"
    ref_dir = media_dir / "reference"
    twins_dir = media_dir / "twins"
    ref_dir.mkdir(parents=True, exist_ok=True)
    twins_dir.mkdir(parents=True, exist_ok=True)

    monkeypatch.setattr(database, "engine", test_engine)
    monkeypatch.setattr(database, "async_session_factory", test_session_factory)
    monkeypatch.setattr(main, "MEDIA_DIR", media_dir)
    monkeypatch.setattr(main, "REFERENCE_MEDIA_DIR", ref_dir)
    monkeypatch.setattr(main, "TWINS_MEDIA_DIR", twins_dir)
    monkeypatch.setattr(avatar_service, "MEDIA_DIR", media_dir)
    monkeypatch.setattr(avatar_service, "TWINS_MEDIA_DIR", twins_dir)

    mock_llm = MockLLMProvider()
    monkeypatch.setattr(main, "get_llm_provider", lambda _cfg: mock_llm)

    try:
        with TestClient(main.app) as client:
            # Real TTS & Avatar diagnostics + LLM diagnostics
            health = client.get("/api/health")
            assert health.status_code == 200
            diag = health.json()["diagnostics"]
            assert "f5_tts_mlx_available" in diag["tts"]
            assert "ffmpeg_available" in diag["avatar"]
            assert "active_provider" in diag["llm"]

            # Switch avatar_mode to portrait_only so real Pillow portrait pipeline runs cleanly & fast
            put_cfg = client.put("/api/settings", json={"avatar_mode": "portrait_only"})
            assert put_cfg.status_code == 200

            # Real ffmpeg audio normalization + Pillow face upload
            r_voice = client.post(
                "/api/profile/voice",
                files={"file": ("raw.wav", make_wav_bytes(0.25, 16000), "audio/wav")},
                data={"transcript": "Testing real ffmpeg normalization."},
            )
            assert r_voice.status_code == 200
            assert (ref_dir / "reference_voice.wav").is_file()

            r_face = client.post(
                "/api/profile/face",
                files={"file": ("face.png", make_image_bytes(800, 800, "PNG"), "image/png")},
            )
            assert r_face.status_code == 200
            assert (ref_dir / "reference_face.jpg").is_file()

            # Real Pillow studio-graded portrait generation across all 3 twins
            r_sess = client.post(
                "/api/sessions",
                json={
                    "title": "Integration Smoke Decision",
                    "horizon_years": 10,
                    "option_a_title": "Option Alpha",
                    "option_b_title": "Option Beta",
                },
            )
            assert r_sess.status_code == 200
            detail = r_sess.json()
            assert detail["status"] == "ready"
            assert len(detail["twins"]) == 3
            for twin in detail["twins"]:
                assert twin["avatar_status"] == "portrait_ready"
                assert (twins_dir / twin["id"] / "portrait.png").is_file()
    finally:
        asyncio.run(test_engine.dispose())


# ---------------------------------------------------------------------------
# 8. SQLite Migration for Legacy `app_runtime_config` Table
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_sqlite_migration_legacy_app_runtime_config(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    legacy_db = tmp_path / "legacy_lifepaths.db"
    legacy_engine = create_async_engine(
        f"sqlite+aiosqlite:///{legacy_db}",
        echo=False,
        future=True,
        connect_args={"check_same_thread": False},
    )
    legacy_session_factory = sessionmaker(
        legacy_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    try:
        # Simulate pre-Voice-Lab app_runtime_config schema lacking ElevenLabs tuning columns
        async with legacy_engine.begin() as conn:
            await conn.exec_driver_sql(
                """
                CREATE TABLE app_runtime_config (
                    id INTEGER PRIMARY KEY,
                    llm_provider TEXT NOT NULL DEFAULT 'gemini_cli',
                    gemini_cli_model TEXT NOT NULL DEFAULT '',
                    ollama_base_url TEXT NOT NULL DEFAULT 'http://127.0.0.1:11434',
                    ollama_model TEXT NOT NULL DEFAULT 'gemma3:12b',
                    gemini_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
                    anthropic_model TEXT NOT NULL DEFAULT 'claude-sonnet-4-5',
                    tts_provider TEXT NOT NULL DEFAULT 'f5_tts',
                    avatar_mode TEXT NOT NULL DEFAULT 'liveportrait_loops',
                    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
                )
                """
            )
            await conn.exec_driver_sql(
                """
                INSERT INTO app_runtime_config
                    (id, llm_provider, ollama_model, tts_provider, avatar_mode)
                VALUES
                    (1, 'ollama', 'gemma3:27b', 'elevenlabs', 'portrait_only')
                """
            )

        monkeypatch.setattr(database, "engine", legacy_engine)
        monkeypatch.setattr(database, "async_session_factory", legacy_session_factory)

        # First migration adds all 6 columns cleanly; second call is idempotent
        await database.init_db()
        await database.init_db()

        async with legacy_engine.begin() as conn:
            res = await conn.exec_driver_sql("PRAGMA table_info(app_runtime_config)")
            cols = {row[1] for row in res.fetchall()}

        expected_new_cols = {
            "antigravity_model",
            "elevenlabs_model_id",
            "elevenlabs_stability",
            "elevenlabs_similarity_boost",
            "elevenlabs_style",
            "elevenlabs_use_speaker_boost",
            "elevenlabs_speed",
        }
        assert expected_new_cols.issubset(cols)

        async with legacy_session_factory() as session:
            cfg = await session.get(AppRuntimeConfig, 1)
            assert cfg is not None
            assert cfg.llm_provider == "ollama"
            assert cfg.antigravity_model == "gemini-helium"
            assert cfg.ollama_model == "gemma3:27b"
            assert cfg.tts_provider == "elevenlabs"
            assert cfg.elevenlabs_model_id == "eleven_flash_v2_5"
            assert cfg.elevenlabs_stability == pytest.approx(0.40)
            assert cfg.elevenlabs_similarity_boost == pytest.approx(0.85)
            assert cfg.elevenlabs_style == pytest.approx(0.0)
            assert cfg.elevenlabs_use_speaker_boost is True
            assert cfg.elevenlabs_speed == pytest.approx(1.0)
    finally:
        await legacy_engine.dispose()


# ---------------------------------------------------------------------------
# 9. Settings ElevenLabs Accent-Tuning Persistence & Validation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_settings_elevenlabs_tuning_persistence(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]

    # Check accent-preserving defaults on freshly seeded DB
    r_init = await client.get("/api/settings")
    assert r_init.status_code == 200
    rt = r_init.json()["runtime"]
    assert rt["elevenlabs_model_id"] == "eleven_flash_v2_5"
    assert rt["elevenlabs_stability"] == pytest.approx(0.40)
    assert rt["elevenlabs_similarity_boost"] == pytest.approx(0.85)
    assert rt["elevenlabs_style"] == pytest.approx(0.0)
    assert rt["elevenlabs_use_speaker_boost"] is True
    assert rt["elevenlabs_speed"] == pytest.approx(1.0)

    # Persist custom ElevenLabs accent tuning
    r_put = await client.put(
        "/api/settings",
        json={
            "tts_provider": "elevenlabs",
            "elevenlabs_model_id": "eleven_multilingual_v2",
            "elevenlabs_stability": 0.35,
            "elevenlabs_similarity_boost": 0.92,
            "elevenlabs_style": 0.12,
            "elevenlabs_use_speaker_boost": False,
            "elevenlabs_speed": 1.08,
        },
    )
    assert r_put.status_code == 200
    updated = r_put.json()["runtime"]
    assert updated["tts_provider"] == "elevenlabs"
    assert updated["elevenlabs_model_id"] == "eleven_multilingual_v2"
    assert updated["elevenlabs_stability"] == pytest.approx(0.35)
    assert updated["elevenlabs_similarity_boost"] == pytest.approx(0.92)
    assert updated["elevenlabs_style"] == pytest.approx(0.12)
    assert updated["elevenlabs_use_speaker_boost"] is False
    assert updated["elevenlabs_speed"] == pytest.approx(1.08)

    # Confirm out-of-range tuning sliders are rejected cleanly
    r_bad_stab = await client.put("/api/settings", json={"elevenlabs_stability": 1.5})
    assert r_bad_stab.status_code == 422
    r_bad_speed = await client.put("/api/settings", json={"elevenlabs_speed": 0.5})
    assert r_bad_speed.status_code == 422


# ---------------------------------------------------------------------------
# 10. Voice Lab: List Voices, Instant Clone (set_as_active), and Delete
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_voice_lab_elevenlabs_voices_clone_and_delete(
    api_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client: httpx.AsyncClient = api_env["client"]

    # Case A: Unconfigured key returns HTTP 200 with configured=False (not 500)
    monkeypatch.setattr(main, "resolve_elevenlabs_api_key", lambda: "")
    r_unconf = await client.get("/api/voice-lab/elevenlabs/voices")
    assert r_unconf.status_code == 200
    assert r_unconf.json() == {
        "configured": False,
        "voices": [],
        "subscription": None,
        "error": None,
    }

    # Case B: Configured key with mocked ElevenLabs helpers (0 live API calls)
    monkeypatch.setattr(main, "resolve_elevenlabs_api_key", lambda: "sk_test_mock_key")

    async def fake_list_voices(api_key: str | None = None) -> list[dict[str, Any]]:
        assert api_key == "sk_test_mock_key"
        return [
            {
                "voice_id": "voice_cloned_01",
                "name": "My Natural Voice",
                "category": "cloned",
                "description": "Warm grounded tone",
                "labels": {"accent": "Indian English"},
                "preview_url": "https://example.invalid/preview.mp3",
            }
        ]

    async def fake_get_subscription(api_key: str | None = None) -> dict[str, Any]:
        assert api_key == "sk_test_mock_key"
        return {
            "tier": "creator",
            "character_count": 600,
            "character_limit": 30000,
            "remaining_characters": 29400,
            "next_character_count_reset_unix": 1799999999,
        }

    captured_clone: dict[str, Any] = {}

    async def fake_create_instant_voice(
        name: str,
        files: list[tuple[str, bytes, str]],
        description: str = "",
        accent: str = "",
        remove_background_noise: bool = False,
        api_key: str | None = None,
    ) -> dict[str, Any]:
        captured_clone.update(
            {
                "name": name,
                "file_count": len(files),
                "filenames": [f[0] for f in files],
                "description": description,
                "accent": accent,
                "remove_background_noise": remove_background_noise,
            }
        )
        return {
            "voice_id": "voice_new_777",
            "name": name,
            "requires_verification": False,
        }

    deleted_ids: list[str] = []

    async def fake_delete_voice(voice_id: str, api_key: str | None = None) -> bool:
        deleted_ids.append(voice_id)
        return True

    monkeypatch.setattr(main, "list_elevenlabs_voices", fake_list_voices)
    monkeypatch.setattr(main, "get_elevenlabs_subscription", fake_get_subscription)
    monkeypatch.setattr(main, "create_elevenlabs_instant_voice", fake_create_instant_voice)
    monkeypatch.setattr(main, "delete_elevenlabs_voice", fake_delete_voice)

    r_list = await client.get("/api/voice-lab/elevenlabs/voices")
    assert r_list.status_code == 200
    body = r_list.json()
    assert body["configured"] is True
    assert body["error"] is None
    assert len(body["voices"]) == 1
    assert body["voices"][0]["voice_id"] == "voice_cloned_01"
    assert body["subscription"]["remaining_characters"] == 29400

    # Clone voice with multiple clips & set_as_active=true -> persists to UserProfile
    r_clone = await client.post(
        "/api/voice-lab/elevenlabs/clone",
        files=[
            ("files", ("take1.wav", make_wav_bytes(0.2, 24000), "audio/wav")),
            ("files", ("take2.wav", make_wav_bytes(0.2, 24000), "audio/wav")),
        ],
        data={
            "name": "Akash Natural",
            "description": "Conversational studio recording",
            "accent": "Indian English",
            "remove_background_noise": "false",
            "set_as_active": "true",
        },
    )
    assert r_clone.status_code == 200
    cloned = r_clone.json()
    assert cloned == {
        "voice_id": "voice_new_777",
        "name": "Akash Natural",
        "set_as_active": True,
        "requires_verification": False,
    }
    assert captured_clone["file_count"] == 2
    assert captured_clone["accent"] == "Indian English"
    assert captured_clone["remove_background_noise"] is False

    # Verify active profile voice updated automatically
    r_prof = await client.get("/api/profile")
    assert r_prof.status_code == 200
    assert r_prof.json()["elevenlabs_voice_id"] == "voice_new_777"

    # Delete cloned voice -> clears matching profile.elevenlabs_voice_id
    r_del = await client.delete("/api/voice-lab/elevenlabs/voices/voice_new_777")
    assert r_del.status_code == 200
    assert r_del.json() == {"deleted": True, "voice_id": "voice_new_777"}
    assert deleted_ids == ["voice_new_777"]

    r_prof_after = await client.get("/api/profile")
    assert r_prof_after.json()["elevenlabs_voice_id"] == ""


# ---------------------------------------------------------------------------
# 11. Voice Lab: Preview TTS Credit Math & Audio File Creation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_voice_lab_preview_tts_credits_and_files(
    api_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    client: httpx.AsyncClient = api_env["client"]
    media_dir: Path = api_env["media_dir"]

    el_calls: list[dict[str, Any]] = []

    class FakeElevenLabsPreview:
        def __init__(
            self,
            api_key: str | None = None,
            default_voice_id: str | None = None,
            model_id: str | None = None,
            stability: float = 0.40,
            similarity_boost: float = 0.85,
            style: float = 0.0,
            use_speaker_boost: bool = True,
            speed: float = 1.0,
        ) -> None:
            self.init_kwargs = {
                "default_voice_id": default_voice_id,
                "model_id": model_id,
                "stability": stability,
                "similarity_boost": similarity_boost,
                "style": style,
                "use_speaker_boost": use_speaker_boost,
                "speed": speed,
            }

        async def synthesize(
            self,
            text: str,
            output_path: Path,
            ref_audio_path: Path | None = None,
            ref_text: str = "",
            voice_id: str = "",
            **_kwargs: Any,
        ) -> Path:
            el_calls.append({"text": text, "voice_id": voice_id, **self.init_kwargs})
            mp3_path = Path(output_path).with_suffix(".mp3")
            mp3_path.parent.mkdir(parents=True, exist_ok=True)
            mp3_path.write_bytes(b"ID3-fake-mp3-preview")
            return mp3_path

    class FakeF5Preview:
        def __init__(self, quantization: int | None = None, speed: float | None = None) -> None:
            self.speed = speed

        async def synthesize(
            self,
            text: str,
            output_path: Path,
            ref_audio_path: Path | None = None,
            ref_text: str = "",
            voice_id: str = "",
        ) -> Path:
            wav_path = Path(output_path).with_suffix(".wav")
            wav_path.parent.mkdir(parents=True, exist_ok=True)
            wav_path.write_bytes(make_wav_bytes(0.15, 24000))
            return wav_path

    monkeypatch.setattr(main, "ElevenLabsProvider", FakeElevenLabsPreview)
    monkeypatch.setattr(main, "LocalF5TTSProvider", FakeF5Preview)

    sample_text = "Ordinary Tuesday mornings feel calmer now."  # 42 characters
    assert len(sample_text) == 42

    # 1) ElevenLabs Flash v2.5 -> 0.5x credits (21.0)
    r_flash = await client.post(
        "/api/voice-lab/preview-tts",
        json={
            "text": sample_text,
            "provider": "elevenlabs",
            "voice_id": "voice_abc",
            "model_id": "eleven_flash_v2_5",
            "stability": 0.42,
            "similarity_boost": 0.88,
            "style": 0.05,
            "use_speaker_boost": True,
            "speed": 1.0,
        },
    )
    assert r_flash.status_code == 200
    flash_data = r_flash.json()
    assert flash_data["provider"] == "elevenlabs"
    assert flash_data["model_id"] == "eleven_flash_v2_5"
    assert flash_data["voice_id"] == "voice_abc"
    assert flash_data["characters"] == 42
    assert flash_data["estimated_credits"] == 21.0
    assert flash_data["audio_url"] == f"/media/voice_lab/{flash_data['preview_id']}.mp3"
    assert (media_dir / "voice_lab" / f"{flash_data['preview_id']}.mp3").is_file()
    assert el_calls[-1]["stability"] == pytest.approx(0.42)
    assert el_calls[-1]["similarity_boost"] == pytest.approx(0.88)

    # 2) ElevenLabs Multilingual v2 -> 1.0x credits (42.0)
    r_multi = await client.post(
        "/api/voice-lab/preview-tts",
        json={
            "text": sample_text,
            "provider": "elevenlabs",
            "voice_id": "voice_abc",
            "model_id": "eleven_multilingual_v2",
        },
    )
    assert r_multi.status_code == 200
    assert r_multi.json()["estimated_credits"] == 42.0

    # 3) Local F5-TTS MLX -> 0.0 credits & .wav output
    r_f5 = await client.post(
        "/api/voice-lab/preview-tts",
        json={
            "text": sample_text,
            "provider": "f5_tts",
            "speed": 0.95,
        },
    )
    assert r_f5.status_code == 200
    f5_data = r_f5.json()
    assert f5_data["provider"] == "f5_tts"
    assert f5_data["characters"] == 42
    assert f5_data["estimated_credits"] == 0.0
    assert f5_data["audio_url"] == f"/media/voice_lab/{f5_data['preview_id']}.wav"
    assert (media_dir / "voice_lab" / f"{f5_data['preview_id']}.wav").is_file()


# ---------------------------------------------------------------------------
# 12. Ollama Sequential Synthesis, Minimal Quick-Start & Text-Only Roundtable
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_ollama_sequential_stream_quickstart_and_text_only_roundtable(
    api_env: dict[str, Any],
) -> None:
    client: httpx.AsyncClient = api_env["client"]
    mock_llm: MockLLMProvider = api_env["llm"]
    mock_tts: MockTTSProvider = api_env["tts"]

    # Configure Ollama + text-only (disabled TTS + css_waveform avatar mode)
    r_cfg = await client.put(
        "/api/settings",
        json={
            "llm_provider": "ollama",
            "ollama_model": "gemma3:12b",
            "tts_provider": "disabled",
            "avatar_mode": "css_waveform",
        },
    )
    assert r_cfg.status_code == 200

    # Track concurrency on complete_json to verify strictly sequential Ollama calls
    in_flight = 0
    max_in_flight = 0
    orig_complete_json = mock_llm.complete_json

    async def tracked_complete_json(system_prompt: str, user_prompt: str, schema_model: type[T]) -> T:
        nonlocal in_flight, max_in_flight
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        await asyncio.sleep(0.01)
        try:
            return await orig_complete_json(system_prompt, user_prompt, schema_model)
        finally:
            in_flight -= 1

    mock_llm.complete_json = tracked_complete_json  # type: ignore[method-assign]

    # Minimal quick-start payload (only title + option A/B titles; all optional fields defaulted)
    stream_resp = await client.post(
        "/api/sessions/stream",
        json={
            "title": "Stay in Research vs. Build a Product Company",
            "option_a_title": "Lead Applied Research Group",
            "option_b_title": "Launch Developer Tools Startup",
        },
    )
    assert stream_resp.status_code == 200
    assert max_in_flight == 1

    events = parse_sse_events(stream_resp.text)
    status_messages = [data.get("message", "") for name, data in events if name == "status"]
    assert "Synthesizing Path A future memories..." in status_messages
    assert "Synthesizing Path B future memories..." in status_messages
    assert "Synthesizing Path C future memories..." in status_messages

    # Confirm strict sequential order: Path A status -> A ready -> Path B status -> B ready -> Path C status -> C ready
    timeline = [
        (name, data.get("message") if name == "status" else data.get("path_key"))
        for name, data in events
        if name in ("status", "twin_ready")
    ]
    idx_a_start = timeline.index(("status", "Synthesizing Path A future memories..."))
    idx_a_ready = timeline.index(("twin_ready", "A"))
    idx_b_start = timeline.index(("status", "Synthesizing Path B future memories..."))
    idx_b_ready = timeline.index(("twin_ready", "B"))
    idx_c_start = timeline.index(("status", "Synthesizing Path C future memories..."))
    idx_c_ready = timeline.index(("twin_ready", "C"))
    assert idx_a_start < idx_a_ready < idx_b_start < idx_b_ready < idx_c_start < idx_c_ready

    complete_session = next(data for name, data in events if name == "complete")
    assert complete_session["horizon_years"] == 10
    assert complete_session["pre_leaning"] == "undecided"
    assert complete_session["status"] == "ready"
    for twin in complete_session["twins"]:
        # css_waveform skips FFmpeg video loop encoding while keeping lightweight portrait
        assert twin["avatar_status"] == "portrait_ready"
        assert twin["idle_video_url"] is None
        assert twin["speaking_video_url"] is None
        assert twin["portrait_url"] is not None

    # Roundtable with TTS disabled must NEVER invoke TTS (even if generate_audio=True)
    tts_calls_before = len(mock_tts.calls)
    rt_resp = await client.post(
        f"/api/sessions/{complete_session['id']}/roundtable/stream",
        json={
            "prompt": "Introduce yourselves — how did your path actually turn out?",
            "generate_audio": True,
        },
    )
    assert rt_resp.status_code == 200
    assert len(mock_tts.calls) == tts_calls_before

    rt_events = parse_sse_events(rt_resp.text)
    turn_sequence = [
        (name, data.get("path_key") or data.get("speaker_key"))
        for name, data in rt_events
        if name in ("twin_thinking", "twin_message")
    ]
    assert turn_sequence == [
        ("twin_thinking", "A"),
        ("twin_message", "A"),
        ("twin_thinking", "B"),
        ("twin_message", "B"),
        ("twin_thinking", "C"),
        ("twin_message", "C"),
    ]
    for name, data in rt_events:
        if name == "twin_message":
            assert data["audio_url"] is None


# ---------------------------------------------------------------------------
# 13. Antigravity CLI Provider Settings & Sequential Synthesis
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_antigravity_cli_settings_and_sequential_synthesis(
    api_env: dict[str, Any],
) -> None:
    client: httpx.AsyncClient = api_env["client"]
    mock_llm: MockLLMProvider = api_env["llm"]

    r_put = await client.put(
        "/api/settings",
        json={
            "llm_provider": "antigravity_cli",
            "antigravity_model": "gemini-helium",
            "tts_provider": "disabled",
            "avatar_mode": "css_waveform",
        },
    )
    assert r_put.status_code == 200
    body = r_put.json()
    assert body["runtime"]["llm_provider"] == "antigravity_cli"
    assert body["runtime"]["antigravity_model"] == "gemini-helium"
    assert body["diagnostics"]["llm"]["active_provider"] == "antigravity_cli"

    r_get = await client.get("/api/settings")
    assert r_get.status_code == 200
    assert r_get.json()["runtime"]["llm_provider"] == "antigravity_cli"
    assert r_get.json()["runtime"]["antigravity_model"] == "gemini-helium"

    # Confirm antigravity_cli also runs twin synthesis sequentially (max_in_flight == 1)
    in_flight = 0
    max_in_flight = 0
    orig_complete_json = mock_llm.complete_json

    async def tracked(system_prompt: str, user_prompt: str, schema_model: type[T]) -> T:
        nonlocal in_flight, max_in_flight
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        await asyncio.sleep(0.01)
        try:
            return await orig_complete_json(system_prompt, user_prompt, schema_model)
        finally:
            in_flight -= 1

    mock_llm.complete_json = tracked  # type: ignore[method-assign]

    resp = await client.post(
        "/api/sessions/stream",
        json={
            "title": "Antigravity Sequential Check",
            "option_a_title": "Option One",
            "option_b_title": "Option Two",
        },
    )
    assert resp.status_code == 200
    assert max_in_flight == 1
    events = parse_sse_events(resp.text)
    status_msgs = [data.get("message", "") for name, data in events if name == "status"]
    assert "Synthesizing Path A future memories..." in status_msgs
    assert "Synthesizing Path B future memories..." in status_msgs
    assert "Synthesizing Path C future memories..." in status_msgs


# ---------------------------------------------------------------------------
# 14. Neon-Powered Life Story Interview & Assimilation Endpoints
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_profile_interview_turn_and_assimilate(api_env: dict[str, Any]) -> None:
    client: httpx.AsyncClient = api_env["client"]
    mock_llm: MockLLMProvider = api_env["llm"]
    overrides: list[str | None] = api_env["llm_model_overrides"]

    # Ensure antigravity_cli defaults to gemini-helium
    r_cfg = await client.get("/api/settings")
    assert r_cfg.status_code == 200
    assert r_cfg.json()["runtime"]["antigravity_model"] == "gemini-helium"

    # Seed reference media & ElevenLabs voice ID first so we prove assimilation preserves them!
    r_voice = await client.post(
        "/api/profile/voice",
        files={"file": ("voice.wav", make_wav_bytes(0.2, 24000), "audio/wav")},
        data={"transcript": "Keep this transcript untouched."},
    )
    assert r_voice.status_code == 200
    r_face = await client.post(
        "/api/profile/face",
        files={"file": ("face.png", make_image_bytes(600, 600, "PNG"), "image/png")},
    )
    assert r_face.status_code == 200
    r_set_el = await client.put(
        "/api/profile",
        json={
            "name": "",
            "age": 28,
            "location": "",
            "current_role": "",
            "life_story": "",
            "core_values": [],
            "key_relationships": "",
            "fears_and_constraints": "",
            "aspirations": "",
            "reference_voice_transcript": "Keep this transcript untouched.",
            "elevenlabs_voice_id": "voice_keep_me_123",
        },
    )
    assert r_set_el.status_code == 200

    # 1) Empty messages -> instantaneous opening question with ZERO LLM call
    calls_before_opener = len(mock_llm.calls)
    r_open = await client.post("/api/profile/interview/turn", json={"messages": []})
    assert r_open.status_code == 200
    opener = r_open.json()
    assert len(mock_llm.calls) == calls_before_opener
    assert opener["assistant_message"].strip() != ""
    assert isinstance(opener["covered_topics"], list)
    assert opener["ready_to_assimilate"] is False
    assert opener["model_used"] == "gemini-4-neon"

    # 2) Follow-up user turn -> invokes Neon override ("gemini-4-neon")
    overrides.clear()
    r_turn = await client.post(
        "/api/profile/interview/turn",
        json={
            "messages": [
                {"role": "assistant", "content": opener["assistant_message"]},
                {
                    "role": "user",
                    "content": "I'm Maya, 29, an ML engineer in Boston weighing autonomy vs stability.",
                },
            ]
        },
    )
    assert r_turn.status_code == 200
    turn = r_turn.json()
    assert overrides == ["gemini-4-neon"]
    assert turn["model_used"] == "gemini-4-neon"
    assert turn["covered_topics"] == ["chapter", "story", "values"]
    assert turn["ready_to_assimilate"] is False
    assert turn["assistant_message"].strip() != ""

    # 3) Assimilate -> invokes Neon override ("gemini-4-neon"), persists profile, preserves media/voice!
    overrides.clear()
    r_assim = await client.post(
        "/api/profile/interview/assimilate",
        json={
            "messages": [
                {"role": "assistant", "content": opener["assistant_message"]},
                {
                    "role": "user",
                    "content": "I'm Maya, 29, in Boston with Sam and my parents nearby. I care about craft and autonomy.",
                },
            ],
            "save_immediately": True,
        },
    )
    assert r_assim.status_code == 200
    assim = r_assim.json()
    assert overrides == ["gemini-4-neon"]
    assert assim["model_used"] == "gemini-4-neon"
    assert assim["synthesis_summary"].strip() != ""

    prof = assim["profile"]
    assert prof["name"] == "Maya Chen"
    assert prof["age"] == 29
    assert prof["location"] == "Boston, MA"
    assert prof["current_role"] == "Senior ML Systems Engineer"
    assert "Taipei" in prof["life_story"]
    assert "intellectual autonomy" in prof["core_values"]
    # Reference voice, transcript, face, and ElevenLabs voice ID must stay untouched!
    assert prof["reference_voice_url"] == "/media/reference/reference_voice.wav"
    assert prof["reference_voice_transcript"] == "Keep this transcript untouched."
    assert prof["reference_face_url"] == "/media/reference/reference_face.jpg"
    assert prof["elevenlabs_voice_id"] == "voice_keep_me_123"

    # Confirm persisted in SQLite via GET /api/profile
    r_persisted = await client.get("/api/profile")
    assert r_persisted.status_code == 200
    persisted = r_persisted.json()
    assert persisted["name"] == "Maya Chen"
    assert persisted["elevenlabs_voice_id"] == "voice_keep_me_123"
    assert persisted["reference_face_url"] == "/media/reference/reference_face.jpg"



@pytest.mark.asyncio
async def test_future_chat_without_setup(api_env: dict[str, Any]) -> None:
    client = api_env["client"]
    result = await client.post("/api/future-chat/stream", json={
        "messages": [{"role": "user", "content": "Hey"}],
    })
    assert result.status_code == 200
    events = parse_sse_events(result.text)
    assert events[-1] == ("done", {})
    assert "".join(data["delta"] for event, data in events if event == "token").startswith("Looking back")
    assert api_env["llm"].calls == ["stream_chat"]
    assert (await client.get("/api/sessions")).json() == []


@pytest.mark.asyncio
async def test_future_chat_context_and_opt_out(api_env: dict[str, Any], monkeypatch) -> None:
    from datetime import date

    client = api_env["client"]
    await client.put("/api/profile", json={
        "life_story": "I build model trains", "reference_voice_transcript": "private recording",
    })
    history = [
        {"role": "user", "content": "Did we finish it?"},
        {"role": "assistant", "content": "I painted it blue."},
        {"role": "user", "content": "Why that color?"},
    ]
    seen = []

    async def capture(prompt, messages):
        seen.append((prompt, messages))
        yield "I love blue."

    monkeypatch.setattr(api_env["llm"], "stream_chat", capture)
    for enabled in (True, False):
        result = await client.post("/api/future-chat/stream", json={
            "years": 5, "messages": history, "use_profile": enabled,
        })
        assert parse_sse_events(result.text)[-1][0] == "done"
        prompt, turns = seen[-1]
        assert str(date.today().year + 5) in prompt
        assert ("model trains" in prompt) is enabled
        assert "private recording" not in prompt
        assert turns == history


@pytest.mark.asyncio
async def test_future_chat_invalid_turns_and_model_failure(api_env: dict[str, Any], monkeypatch) -> None:
    client = api_env["client"]
    url = "/api/future-chat/stream"
    user = {"role": "user", "content": "Hello"}
    for body in (
        {"messages": []},
        {"messages": [user], "years": -1},
        {"messages": [{"role": "system", "content": "Hello"}]},
        {"messages": [{"role": "user", "content": "   "}]},
        {"messages": [user, user, user]},
        {"messages": [user, {"role": "assistant", "content": "Hey"}]},
    ):
        assert (await client.post(url, json=body)).status_code == 422
    assert not api_env["llm"].calls

    async def fail(prompt, messages):
        yield "partial"
        raise LLMError("private profile text")

    monkeypatch.setattr(api_env["llm"], "stream_chat", fail)
    result = await client.post(url, json={"messages": [user]})
    assert [e for e, _ in parse_sse_events(result.text)] == ["token", "error"]
    assert "private profile" not in result.text


@pytest.mark.asyncio
async def test_styling_and_rephrase_are_separate_from_biography(api_env, monkeypatch):
    client = api_env["client"]
    url = "/api/future-chat/style"
    assert (await client.get(url)).json() == {"enabled": True, "notes": "", "examples": ""}
    style = {"enabled": True, "notes": "Think out loud.", "examples": "Wait. Is that it?"}
    assert (await client.put(url, json=style)).json() == style
    assert (await client.get(url)).json() == style
    assert (await client.put(url, json={**style, "examples": "x" * 4001})).status_code == 422

    calls = []
    async def capture(prompt, messages):
        calls.append((prompt, messages))
        yield "Sure."

    monkeypatch.setattr(api_env["llm"], "stream_chat", capture)
    body = {
        "use_profile": False,
        "starter": True,
        "rhythm": "Uses three short sentences.",
        "rephrase": "A previous draft.",
        "messages": [{"role": "user", "content": "Are we happy?"}],
    }
    await client.post("/api/future-chat/stream", json=body)
    prompt, history = calls[-1]
    assert history == body["messages"]
    assert "suggested question" in prompt
    for cue in [style["examples"], style["notes"], body["rhythm"], body["rephrase"]]:
        assert cue in prompt
    assert "Biographical context" not in prompt

    await client.put(url, json={**style, "enabled": False})
    await client.post("/api/future-chat/stream", json={**body, "rephrase": ""})
    prompt, history = calls[-1]
    assert all(s not in prompt for s in [style["examples"], style["notes"], body["rhythm"], body["rephrase"]])
    assert history == body["messages"]
    assert (await client.get(url)).json()["notes"] == style["notes"]
    await client.put(url, json={"enabled": True, "notes": "", "examples": ""})
    assert (await client.get(url)).json()["examples"] == ""


# ---------------------------------------------------------------------------
# 15. WritingStyle Wiring in 1-on-1 Twin Chat & 3-Way Roundtable
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_writing_style_wiring_in_twin_chat_and_roundtable(
    api_env: dict[str, Any],
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from models import DecisionSession, WritingStyle
    from prompts.roundtable import build_roundtable_turn_prompt
    from prompts.twin_chat import build_twin_system_prompt

    client: httpx.AsyncClient = api_env["client"]
    mock_llm: MockLLMProvider = api_env["llm"]

    style_payload = {
        "enabled": True,
        "notes": "Direct late-night texting voice, blunt honesty, dry humor, no therapist tone.",
        "examples": "Ohh wait, you actually pulled that off. Chill out, you'll figure it out.",
    }

    # 1) Round-trip GET/PUT /api/future-chat/style
    r_put = await client.put("/api/future-chat/style", json=style_payload)
    assert r_put.status_code == 200
    assert r_put.json() == style_payload

    r_get = await client.get("/api/future-chat/style")
    assert r_get.status_code == 200
    assert r_get.json() == style_payload

    # 2) Direct prompt-builder checks (enabled vs disabled)
    sample_mem = FourDimensionalMemory(
        evaluative=MemoryDimension(summary="Built strong technical depth."),
        affective=MemoryDimension(summary="Calm mornings, focused afternoons."),
        eudaimonic=MemoryDimension(summary="Aligned with independent craft."),
        tradeoffs_and_regrets=MemoryDimension(summary="Closed institutional doors."),
    )
    prof = UserProfile(id=1, name="Akash", age=25)
    sess = DecisionSession(
        title="PhD vs Industry",
        horizon_years=10,
        option_a_title="PhD",
        option_b_title="Industry",
        option_c_title="Research Studio",
        latent_tension="Autonomy vs certainty",
    )
    twin_a = FutureTwin(
        session_id=sess.id,
        path_key="A",
        display_name="Akash at 35 · Path A",
        path_title="PhD",
        future_age=35,
        future_year=2036,
        memories_json=sample_mem.model_dump_json(),
    )
    twin_b = FutureTwin(
        session_id=sess.id,
        path_key="B",
        display_name="Akash at 35 · Path B",
        path_title="Industry",
        future_age=35,
        future_year=2036,
        memories_json=sample_mem.model_dump_json(),
    )

    enabled_style = WritingStyle(
        id=1,
        enabled=True,
        notes=style_payload["notes"],
        examples=style_payload["examples"],
    )
    disabled_style = WritingStyle(
        id=1,
        enabled=False,
        notes=style_payload["notes"],
        examples=style_payload["examples"],
    )

    twin_sys_on = build_twin_system_prompt(prof, sess, twin_a, [twin_b], style=enabled_style)
    twin_sys_off = build_twin_system_prompt(prof, sess, twin_a, [twin_b], style=disabled_style)
    assert "WRITING STYLE" in twin_sys_on
    assert style_payload["notes"] in twin_sys_on
    assert style_payload["examples"] in twin_sys_on
    assert "WRITING STYLE" not in twin_sys_off
    assert style_payload["notes"] not in twin_sys_off
    assert style_payload["examples"] not in twin_sys_off

    rt_sys_on, _ = build_roundtable_turn_prompt(
        prof, sess, twin_a, [twin_a, twin_b], "Be honest.", "", [], [], style=enabled_style
    )
    rt_sys_off, _ = build_roundtable_turn_prompt(
        prof, sess, twin_a, [twin_a, twin_b], "Be honest.", "", [], [], style=disabled_style
    )
    assert "WRITING STYLE" in rt_sys_on
    assert style_payload["notes"] in rt_sys_on
    assert style_payload["examples"] in rt_sys_on
    assert "WRITING STYLE" not in rt_sys_off
    assert style_payload["notes"] not in rt_sys_off
    assert style_payload["examples"] not in rt_sys_off

    # 3) End-to-end API wiring into /chat/stream and /roundtable/stream
    s_resp = await client.post(
        "/api/sessions",
        json={
            "title": "Style Wiring Decision",
            "horizon_years": 10,
            "option_a_title": "Option Alpha",
            "option_b_title": "Option Beta",
        },
    )
    assert s_resp.status_code == 200
    created = s_resp.json()
    session_id = created["id"]
    twin_id = created["twins"][0]["id"]

    seen_chat_prompts: list[str] = []
    orig_stream_chat = mock_llm.stream_chat

    async def capture_chat(system_prompt: str, messages: list[dict[str, str]], temperature: float = 0.75):
        seen_chat_prompts.append(system_prompt)
        async for chunk in orig_stream_chat(system_prompt, messages, temperature=temperature):
            yield chunk

    seen_rt_prompts: list[str] = []
    orig_complete_json = mock_llm.complete_json

    async def capture_complete_json(system_prompt: str, user_prompt: str, schema_model: type[T]) -> T:
        if schema_model.__name__ == "RoundtableTurnOutput":
            seen_rt_prompts.append(system_prompt)
        return await orig_complete_json(system_prompt, user_prompt, schema_model)

    monkeypatch.setattr(mock_llm, "stream_chat", capture_chat)
    monkeypatch.setattr(mock_llm, "complete_json", capture_complete_json)

    # Enabled -> both endpoints pass WritingStyle into system prompt
    r_chat_on = await client.post(
        f"/api/sessions/{session_id}/twins/{twin_id}/chat/stream",
        json={"message": "Give it to me straight.", "generate_audio": False},
    )
    assert r_chat_on.status_code == 200
    assert style_payload["notes"] in seen_chat_prompts[-1]
    assert style_payload["examples"] in seen_chat_prompts[-1]

    r_rt_on = await client.post(
        f"/api/sessions/{session_id}/roundtable/stream",
        json={"prompt": "What are we missing?", "generate_audio": False},
    )
    assert r_rt_on.status_code == 200
    assert len(seen_rt_prompts) == 3
    assert all(
        style_payload["notes"] in p and style_payload["examples"] in p for p in seen_rt_prompts
    )

    # Disabled -> neither endpoint includes WritingStyle
    await client.put("/api/future-chat/style", json={**style_payload, "enabled": False})
    seen_rt_prompts.clear()

    r_chat_off = await client.post(
        f"/api/sessions/{session_id}/twins/{twin_id}/chat/stream",
        json={"message": "And now without style?", "generate_audio": False},
    )
    assert r_chat_off.status_code == 200
    assert style_payload["notes"] not in seen_chat_prompts[-1]
    assert style_payload["examples"] not in seen_chat_prompts[-1]

    r_rt_off = await client.post(
        f"/api/sessions/{session_id}/roundtable/stream",
        json={"prompt": "Round two without style.", "generate_audio": False},
    )
    assert r_rt_off.status_code == 200
    assert len(seen_rt_prompts) == 3
    assert all(
        style_payload["notes"] not in p and style_payload["examples"] not in p
        for p in seen_rt_prompts
    )


@pytest.mark.asyncio
async def test_story_interview_paces_all_chapters_and_follows_details(api_env, monkeypatch):
    client = api_env["client"]
    await client.put("/api/profile", json={
        "name": "Jo", "location": "Brighton", "current_role": "Teacher",
        "life_story": "I am weighing up a PhD to continue my research in music education.",
        "core_values": ["Music", "Autonomy"], "key_relationships": "Brother and parents",
        "fears_and_constraints": "I only have Sundays free.", "aspirations": "Study music education.",
    })
    url = "/api/profile/interview/turn"
    opening = (await client.post(url, json={"messages": []})).json()
    assert not opening["ready_to_assimilate"]
    assert opening["covered_topics"] == []
    assert "PhD" in opening["assistant_message"]
    assert len(opening["chapters"]) == 7
    history = []
    calls = []

    async def interview(system, prompt, schema):
        calls.append(prompt)
        return schema(assistant_message=f"What happened next in memory {len(calls)}?",
                      ready_to_assimilate=True, covered_topics=["story", "bogus", "Story"])

    monkeypatch.setattr(api_env["llm"], "complete_json", interview)
    turn = opening
    for chapter in opening["chapters"]:
        for _ in range(chapter["goal"]):
            assert turn["chapter"] == chapter["key"]
            assert not turn["ready_to_assimilate"]
            history.extend([
                {"role": "assistant", "chapter": chapter["key"], "content": turn["assistant_message"]},
                {"role": "user", "chapter": chapter["key"], "content": f"Memory {len(history)} of a Friday lesson."},
            ])
            turn = (await client.post(url, json={"messages": history})).json()
            if len(history) == 6:
                skipped = {"role": "assistant", "chapter": turn["chapter"], "content": turn["assistant_message"]}
                deep = (await client.post(url, json={"messages": [*history, skipped], "deeper": True})).json()
                assert deep["chapter"] == "chapter" and turn["chapter"] == "roots"
                assert "deeper" in calls[-1] and skipped["content"] in calls[-1]
    assert len(history) == 38 and turn["ready_to_assimilate"]
    assert turn["covered_topics"] == ["story"]
    assert "Memory 0 of a Friday lesson" in calls[-1] and "Memory 36" in calls[-1]
    assert all(override is None for override in api_env["llm_model_overrides"])


@pytest.mark.asyncio
async def test_story_preview_commit_and_style_opt_in(api_env, monkeypatch):
    client = api_env["client"]
    initial = (await client.put("/api/profile", json={
        "age": 41, "name": "Jo", "location": "York", "life_story": "I teach guitar.",
        "reference_voice_transcript": "Calibration", "elevenlabs_voice_id": "test_voice",
    })).json()
    preferences = {"enabled": False, "notes": "Short answers.", "examples": "Really?"}
    await client.put("/api/future-chat/style", json=preferences)

    async def draft(system, prompt, schema):
        assert "Friday" in prompt and "I teach guitar." in prompt
        return schema(life_story="I teach guitar to my brother.", style_notes="Often uses questions.")

    monkeypatch.setattr(api_env["llm"], "complete_json", draft)
    url = "/api/profile/interview"
    assert (await client.post(url + "/assimilate", json={"messages": [
        {"role": "assistant", "content": "Tell me about yourself."}
    ]})).status_code == 422
    preview = (await client.post(url + "/assimilate", json={"messages": [
        {"role": "user", "chapter": "roots", "content": "Friday lessons with my brother."}
    ]})).json()
    assert (await client.get("/api/profile")).json() == initial
    assert preview["profile"]["age"] == 41 and preview["profile"]["name"] == "Jo"
    payload = {"profile": {**preview["profile"], "life_story": "I teach my brother on Fridays.",
                           "elevenlabs_voice_id": "", "reference_voice_transcript": ""},
               "based_on": preview["profile"]["updated_at"]}
    first = (await client.post(url + "/save", json=payload)).json()
    assert "Fridays" in first["life_story"]
    assert first["reference_voice_transcript"] == "Calibration"
    assert first["elevenlabs_voice_id"] == "test_voice"
    assert (await client.get("/api/future-chat/style")).json() == preferences
    assert (await client.post(url + "/save", json=payload)).status_code == 409
    payload.update(based_on=first["updated_at"], style_notes=preview["style_notes"])
    assert (await client.post(url + "/save", json=payload)).status_code == 200
    updated = (await client.get("/api/future-chat/style")).json()
    assert updated == {**preferences, "notes": "Short answers.\nOften uses questions."}
