from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import inspect
import io
import json
import logging
from pathlib import Path
import shutil
import tempfile
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import BaseModel, Field as PydanticField
from sqlmodel import select
from sqlmodel.ext.asyncio.session import AsyncSession

from config import MEDIA_DIR, REFERENCE_MEDIA_DIR, TWINS_MEDIA_DIR, ensure_data_dirs, settings
import database
from database import get_session
from models import (
    AppRuntimeConfig,
    ChatMessage,
    ChatMessageResponse,
    ChatSendPayload,
    CreateSessionPayload,
    DecisionAuditPayload,
    DecisionSession,
    FourDimensionalMemory,
    FutureChatPayload,
    FutureTwin,
    GeneratedTwinBlueprint,
    InterviewAssimilateLLMOutput,
    InterviewAssimilatePayload,
    InterviewAssimilateResponse,
    InterviewTurnLLMOutput,
    InterviewTurnPayload,
    InterviewSavePayload,
    InterviewTurnResponse,
    MemoryDimension,
    OptionCSynthesisResult,
    PreviewOptionCPayload,
    RoundtableSendPayload,
    RuntimeConfigPayload,
    SessionDetailResponse,
    SessionSummaryResponse,
    TwinResponse,
    UserProfile,
    UserProfilePayload,
    UserProfileResponse,
    VoiceLabPreviewPayload,
    WritingStyle,
    WritingStylePayload,
    compute_dcs_score,
    new_id,
    utcnow,
)
from prompts import (
    INTERVIEW_TOPICS,
    build_initial_interview_question,
    build_life_story_assimilate_prompt,
    build_life_story_interview_turn_prompt,
    build_memory_generation_prompt,
    build_option_c_prompt,
    build_roundtable_turn_prompt,
    build_twin_system_prompt,
    infer_cited_dimensions,
    suggest_reflection_probes,
)
from prompts.life_story_interview import interview_outline, interview_position
from prompts.future_chat import build_future_chat_prompt
from services.avatar import check_avatar_diagnostics, generate_twin_avatar
from services.llm import (
    LLMError,
    check_llm_diagnostics,
    get_llm_provider,
    list_ollama_models,
)
from services.tts import (
    ElevenLabsProvider,
    LocalF5TTSProvider,
    TTSError,
    check_tts_diagnostics,
    create_elevenlabs_instant_voice,
    delete_elevenlabs_voice,
    get_elevenlabs_subscription,
    get_tts_provider,
    list_elevenlabs_voices,
    normalize_reference_audio,
    resolve_elevenlabs_api_key,
)

logger = logging.getLogger("lifepaths.api")

PATH_ORDER = {"A": 0, "B": 1, "C": 2}
ROUNDTABLE_ROTATIONS: tuple[tuple[str, str, str], ...] = (
    ("A", "B", "C"),
    ("B", "C", "A"),
    ("C", "A", "B"),
)
VALID_DIMENSIONS = frozenset({"evaluative", "affective", "eudaimonic", "tradeoffs_and_regrets"})
INTERVIEW_MODEL_OVERRIDE = "gemini-4-neon"


class RoundtableTurnOutput(BaseModel):
    content: str
    critique_target: str | None = None
    cited_dimensions: list[str] = PydanticField(default_factory=list)


# ---------------------------------------------------------------------------
# Media & DTO Serialization Helpers
# ---------------------------------------------------------------------------


def _media_url(rel_path: str | None) -> str | None:
    if not rel_path:
        return None
    normalized = rel_path.replace("\\", "/").lstrip("/")
    if not normalized:
        return None
    if normalized.startswith("media/"):
        return f"/{normalized}"
    return f"/media/{normalized}"


def _resolve_media_path(rel_path: str | None) -> Path | None:
    if not rel_path:
        return None
    raw = Path(rel_path)
    if raw.is_absolute():
        return raw if raw.exists() else None
    cleaned = rel_path.replace("\\", "/").lstrip("/")
    if cleaned.startswith("media/"):
        cleaned = cleaned[len("media/") :]
    candidate = MEDIA_DIR / cleaned
    return candidate if candidate.exists() else None


def _to_rel_media_path(path: Path) -> str:
    try:
        return path.resolve().relative_to(MEDIA_DIR.resolve()).as_posix()
    except ValueError:
        return path.as_posix().lstrip("/")


def _voice_lab_dir() -> Path:
    path = MEDIA_DIR / "voice_lab"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _estimate_tts_credits(provider: str, model_id: str, characters: int) -> float:
    if provider == "f5_tts":
        return 0.0
    lower = (model_id or "").lower()
    if "flash" in lower or "turbo" in lower:
        return round(characters * 0.5, 1)
    return float(characters)


def _sse(event: str, data: Any) -> str:
    return f"event: {event}\ndata: {json.dumps(data, default=str)}\n\n"


def _sse_response(generator: AsyncIterator[str]) -> StreamingResponse:
    return StreamingResponse(
        generator,
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


def _runtime_to_dict(cfg: AppRuntimeConfig) -> dict[str, Any]:
    return {
        "id": cfg.id,
        "llm_provider": cfg.llm_provider,
        "antigravity_model": cfg.antigravity_model,
        "gemini_cli_model": cfg.gemini_cli_model,
        "ollama_base_url": cfg.ollama_base_url,
        "ollama_model": cfg.ollama_model,
        "gemini_model": cfg.gemini_model,
        "anthropic_model": cfg.anthropic_model,
        "tts_provider": cfg.tts_provider,
        "elevenlabs_model_id": cfg.elevenlabs_model_id,
        "elevenlabs_stability": cfg.elevenlabs_stability,
        "elevenlabs_similarity_boost": cfg.elevenlabs_similarity_boost,
        "elevenlabs_style": cfg.elevenlabs_style,
        "elevenlabs_use_speaker_boost": cfg.elevenlabs_use_speaker_boost,
        "elevenlabs_speed": cfg.elevenlabs_speed,
        "avatar_mode": cfg.avatar_mode,
        "updated_at": cfg.updated_at.isoformat() if cfg.updated_at else None,
    }


def _profile_to_response(profile: UserProfile) -> UserProfileResponse:
    return UserProfileResponse(
        id=profile.id,
        name=profile.name,
        age=profile.age,
        location=profile.location,
        current_role=profile.current_role,
        life_story=profile.life_story,
        core_values=profile.core_values,
        key_relationships=profile.key_relationships,
        fears_and_constraints=profile.fears_and_constraints,
        aspirations=profile.aspirations,
        reference_voice_transcript=profile.reference_voice_transcript,
        elevenlabs_voice_id=profile.elevenlabs_voice_id,
        reference_voice_url=_media_url(profile.reference_voice_path),
        reference_face_url=_media_url(profile.reference_face_path),
        updated_at=profile.updated_at,
    )


def _parse_memories(memories_json: str) -> FourDimensionalMemory:
    try:
        return FourDimensionalMemory.model_validate_json(memories_json)
    except Exception:
        empty = MemoryDimension(summary="")
        return FourDimensionalMemory(
            evaluative=empty,
            affective=empty,
            eudaimonic=empty,
            tradeoffs_and_regrets=empty,
        )


def _twin_to_response(twin: FutureTwin) -> TwinResponse:
    return TwinResponse(
        id=twin.id,
        session_id=twin.session_id,
        path_key=twin.path_key,
        display_name=twin.display_name,
        path_title=twin.path_title,
        future_age=twin.future_age,
        future_year=twin.future_year,
        future_role=twin.future_role,
        future_location=twin.future_location,
        visual_context=twin.visual_context,
        persona_summary=twin.persona_summary,
        speaking_style=twin.speaking_style,
        memories=_parse_memories(twin.memories_json),
        portrait_url=_media_url(twin.portrait_path),
        idle_video_url=_media_url(twin.idle_video_path),
        speaking_video_url=_media_url(twin.speaking_video_path),
        avatar_status=twin.avatar_status,
        avatar_error=twin.avatar_error,
        created_at=twin.created_at,
    )


def _message_to_response(msg: ChatMessage) -> ChatMessageResponse:
    try:
        cited = json.loads(msg.cited_dimensions_json or "[]")
        if not isinstance(cited, list):
            cited = []
        cited_clean = [str(d) for d in cited if str(d).strip()]
    except json.JSONDecodeError:
        cited_clean = []

    return ChatMessageResponse(
        id=msg.id,
        session_id=msg.session_id,
        twin_id=msg.twin_id,
        channel=msg.channel,
        role=msg.role,
        speaker_key=msg.speaker_key,
        speaker_label=msg.speaker_label,
        content=msg.content,
        cited_dimensions=cited_clean,
        critique_target=msg.critique_target,
        audio_url=_media_url(msg.audio_path),
        roundtable_round_id=msg.roundtable_round_id,
        created_at=msg.created_at,
    )


def _compute_dcs_delta(session: DecisionSession) -> float | None:
    if session.post_dcs_score is None:
        return None
    return round(session.post_dcs_score - session.pre_dcs_score, 1)


def _session_to_summary(session: DecisionSession) -> SessionSummaryResponse:
    return SessionSummaryResponse(
        id=session.id,
        title=session.title,
        domain=session.domain,
        horizon_years=session.horizon_years,
        option_a_title=session.option_a_title,
        option_b_title=session.option_b_title,
        option_c_title=session.option_c_title,
        status=session.status,
        pre_leaning=session.pre_leaning,
        pre_dcs_score=session.pre_dcs_score,
        post_leaning=session.post_leaning,
        post_dcs_score=session.post_dcs_score,
        dcs_delta=_compute_dcs_delta(session),
        option_c_expanded_choice=session.option_c_expanded_choice,
        created_at=session.created_at,
        updated_at=session.updated_at,
    )


def _session_to_detail(
    session: DecisionSession,
    twins: list[FutureTwin],
    messages: list[ChatMessage],
) -> SessionDetailResponse:
    ordered_twins = sorted(twins, key=lambda t: (PATH_ORDER.get(t.path_key, 99), t.created_at))
    ordered_messages = sorted(messages, key=lambda m: m.created_at)

    return SessionDetailResponse(
        id=session.id,
        title=session.title,
        context=session.context,
        domain=session.domain,
        horizon_years=session.horizon_years,
        option_a_title=session.option_a_title,
        option_a_description=session.option_a_description,
        option_b_title=session.option_b_title,
        option_b_description=session.option_b_description,
        latent_tension=session.latent_tension,
        option_c_title=session.option_c_title,
        option_c_description=session.option_c_description,
        option_c_rationale=session.option_c_rationale,
        status=session.status,
        error_message=session.error_message,
        pre_leaning=session.pre_leaning,
        pre_leaning_strength=session.pre_leaning_strength,
        pre_dcs_informed=session.pre_dcs_informed,
        pre_dcs_values=session.pre_dcs_values,
        pre_dcs_support=session.pre_dcs_support,
        pre_dcs_uncertainty=session.pre_dcs_uncertainty,
        pre_dcs_score=session.pre_dcs_score,
        pre_notes=session.pre_notes,
        post_leaning=session.post_leaning,
        post_leaning_strength=session.post_leaning_strength,
        post_dcs_informed=session.post_dcs_informed,
        post_dcs_values=session.post_dcs_values,
        post_dcs_support=session.post_dcs_support,
        post_dcs_uncertainty=session.post_dcs_uncertainty,
        post_dcs_score=session.post_dcs_score,
        dcs_delta=_compute_dcs_delta(session),
        post_reflection=session.post_reflection,
        option_c_expanded_choice=session.option_c_expanded_choice,
        most_valuable_dimension=session.most_valuable_dimension,
        audited_at=session.audited_at,
        created_at=session.created_at,
        updated_at=session.updated_at,
        twins=[_twin_to_response(t) for t in ordered_twins],
        messages=[_message_to_response(m) for m in ordered_messages],
    )


# ---------------------------------------------------------------------------
# Database Seed & Query Helpers
# ---------------------------------------------------------------------------


async def _ensure_profile(db: AsyncSession) -> UserProfile:
    profile = await db.get(UserProfile, 1)
    if profile is None:
        profile = UserProfile(id=1)
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
    return profile


async def _ensure_runtime_config(db: AsyncSession) -> AppRuntimeConfig:
    cfg = await db.get(AppRuntimeConfig, 1)
    if cfg is None:
        cfg = AppRuntimeConfig(
            id=1,
            llm_provider=settings.llm_provider,
            antigravity_model=settings.antigravity_model,
            gemini_cli_model=settings.gemini_cli_model,
            ollama_base_url=settings.ollama_base_url,
            ollama_model=settings.ollama_model,
            gemini_model=settings.gemini_model,
            anthropic_model=settings.anthropic_model,
            tts_provider=settings.tts_provider,
            avatar_mode=settings.avatar_mode,
        )
        db.add(cfg)
        await db.commit()
        await db.refresh(cfg)
    return cfg


async def _load_session_twins(db: AsyncSession, session_id: str) -> list[FutureTwin]:
    res = await db.exec(select(FutureTwin).where(FutureTwin.session_id == session_id))
    twins = list(res.all())
    return sorted(twins, key=lambda t: (PATH_ORDER.get(t.path_key, 99), t.created_at))


async def _load_session_messages(
    db: AsyncSession,
    session_id: str,
    *,
    channel: str | None = None,
    twin_id: str | None = None,
) -> list[ChatMessage]:
    stmt = select(ChatMessage).where(ChatMessage.session_id == session_id)
    if channel is not None:
        stmt = stmt.where(ChatMessage.channel == channel)
    if twin_id is not None:
        stmt = stmt.where(ChatMessage.twin_id == twin_id)
    stmt = stmt.order_by(ChatMessage.created_at.asc())
    res = await db.exec(stmt)
    return list(res.all())


async def _collect_diagnostics(runtime_cfg: AppRuntimeConfig) -> dict[str, Any]:
    llm_diag = await check_llm_diagnostics(runtime_cfg)
    if isinstance(llm_diag, dict) and "ollama_models" not in llm_diag:
        try:
            llm_diag["ollama_models"] = await list_ollama_models(runtime_cfg.ollama_base_url)
        except Exception:
            llm_diag["ollama_models"] = []

    tts_diag = check_tts_diagnostics()
    if inspect.isawaitable(tts_diag):
        tts_diag = await tts_diag

    avatar_diag = check_avatar_diagnostics()
    if inspect.isawaitable(avatar_diag):
        avatar_diag = await avatar_diag

    return {
        "llm": llm_diag,
        "tts": tts_diag,
        "avatar": avatar_diag,
    }


async def _synthesize_message_audio(
    *,
    text: str,
    twin_id: str | None,
    message_id: str,
    profile: UserProfile,
    runtime_cfg: AppRuntimeConfig,
) -> str | None:
    if runtime_cfg.tts_provider == "disabled":
        return None
    tts = get_tts_provider(runtime_cfg)
    audio_dir = TWINS_MEDIA_DIR / (twin_id or "roundtable") / "audio"
    audio_dir.mkdir(parents=True, exist_ok=True)
    out_path = audio_dir / f"{message_id}.wav"

    ref_audio_path = _resolve_media_path(profile.reference_voice_path)
    voice_id = (profile.elevenlabs_voice_id or settings.elevenlabs_voice_id or "").strip()

    saved_path = await tts.synthesize(
        text=text,
        output_path=out_path,
        ref_audio_path=ref_audio_path,
        ref_text=profile.reference_voice_transcript or "",
        voice_id=voice_id,
    )
    if saved_path is None:
        return None
    return _to_rel_media_path(saved_path)


# ---------------------------------------------------------------------------
# Twin & Option C Synthesis Pipeline
# ---------------------------------------------------------------------------


def _apply_avatar_result(twin: FutureTwin, avatar_info: dict[str, Any]) -> None:
    twin.portrait_path = avatar_info.get("portrait_path")
    twin.idle_video_path = avatar_info.get("idle_video_path")
    twin.speaking_video_path = avatar_info.get("speaking_video_path")
    twin.avatar_status = avatar_info.get("avatar_status", "none")
    twin.avatar_error = avatar_info.get("avatar_error")


async def _resolve_option_c(
    session: DecisionSession,
    profile: UserProfile,
    llm: Any,
    *,
    custom_c_title: str | None = None,
    custom_c_description: str | None = None,
) -> OptionCSynthesisResult:
    cleaned_title = (custom_c_title or "").strip()
    cleaned_desc = (custom_c_description or "").strip()
    has_custom_c = bool(cleaned_title and cleaned_desc)

    if has_custom_c:
        session.option_c_title = cleaned_title
        session.option_c_description = cleaned_desc
        if not session.latent_tension or session.domain == "other":
            try:
                sys_prompt, user_prompt = build_option_c_prompt(
                    profile=profile,
                    title=session.title,
                    context=session.context,
                    horizon_years=session.horizon_years,
                    option_a_title=session.option_a_title,
                    option_a_description=session.option_a_description,
                    option_b_title=session.option_b_title,
                    option_b_description=session.option_b_description,
                )
                inferred = await llm.complete_json(sys_prompt, user_prompt, OptionCSynthesisResult)
                if session.domain == "other" and inferred.domain:
                    session.domain = inferred.domain
                if not session.latent_tension and inferred.latent_tension:
                    session.latent_tension = inferred.latent_tension
                if not session.option_c_rationale and inferred.option_c_rationale:
                    session.option_c_rationale = inferred.option_c_rationale
            except Exception as exc:
                logger.warning("Fallback domain/tension inference for custom Option C: %s", exc)
                if not session.latent_tension:
                    session.latent_tension = (
                        f"Balancing '{session.option_a_title}' against '{session.option_b_title}'"
                    )
                if not session.option_c_rationale:
                    session.option_c_rationale = "Custom third trajectory reframing the binary choice."
        elif not session.option_c_rationale:
            session.option_c_rationale = "Custom third trajectory reframing the binary choice."
    elif not session.option_c_title:
        sys_prompt, user_prompt = build_option_c_prompt(
            profile=profile,
            title=session.title,
            context=session.context,
            horizon_years=session.horizon_years,
            option_a_title=session.option_a_title,
            option_a_description=session.option_a_description,
            option_b_title=session.option_b_title,
            option_b_description=session.option_b_description,
        )
        synthesized = await llm.complete_json(sys_prompt, user_prompt, OptionCSynthesisResult)
        session.domain = synthesized.domain or "other"
        session.latent_tension = synthesized.latent_tension
        session.option_c_title = synthesized.option_c_title
        session.option_c_description = synthesized.option_c_description
        session.option_c_rationale = synthesized.option_c_rationale

    return OptionCSynthesisResult(
        domain=session.domain,
        latent_tension=session.latent_tension,
        option_c_title=session.option_c_title,
        option_c_description=session.option_c_description,
        option_c_rationale=session.option_c_rationale,
    )


async def _build_single_twin(
    *,
    sem: asyncio.Semaphore,
    session: DecisionSession,
    profile: UserProfile,
    runtime_cfg: AppRuntimeConfig,
    llm: Any,
    path_key: str,
    paths: dict[str, tuple[str, str]],
) -> FutureTwin:
    path_title, path_desc = paths[path_key]
    other_summary = "\n".join(
        f"- Path {ok}: {otitle} — {odesc or '(no extra details)'}"
        for ok, (otitle, odesc) in paths.items()
        if ok != path_key
    )
    sys_prompt, user_prompt = build_memory_generation_prompt(
        profile=profile,
        session_title=session.title,
        session_context=session.context,
        horizon_years=session.horizon_years,
        path_key=path_key,
        path_title=path_title,
        path_description=path_desc,
        other_paths_summary=other_summary,
        latent_tension=session.latent_tension,
    )

    async with sem:
        blueprint = await llm.complete_json(sys_prompt, user_prompt, GeneratedTwinBlueprint)

    future_year = datetime.now(timezone.utc).year + session.horizon_years
    future_age = profile.age + session.horizon_years
    display_name = (
        blueprint.display_name.strip()
        if blueprint.display_name and blueprint.display_name.strip()
        else f"{profile.name or 'You'} at {future_age} · Path {path_key}"
    )

    twin = FutureTwin(
        session_id=session.id,
        path_key=path_key,
        display_name=display_name,
        path_title=path_title,
        future_age=future_age,
        future_year=future_year,
        future_role=blueprint.future_role,
        future_location=blueprint.future_location,
        visual_context=blueprint.visual_context,
        persona_summary=blueprint.persona_summary,
        speaking_style=blueprint.speaking_style,
        memories_json=blueprint.memories.model_dump_json(),
        avatar_status="generating",
    )

    effective_avatar_mode = (runtime_cfg.avatar_mode or "css_waveform").strip().lower()
    if effective_avatar_mode not in ("css_waveform", "portrait_only", "liveportrait_loops"):
        effective_avatar_mode = "css_waveform"

    try:
        avatar_info = await generate_twin_avatar(
            twin=twin,
            profile=profile,
            avatar_mode=effective_avatar_mode,
            horizon_years=session.horizon_years,
        )
        _apply_avatar_result(twin, avatar_info)
    except Exception as exc:
        logger.warning("Avatar generation failed for twin %s (%s): %s", twin.id, path_key, exc)
        twin.avatar_status = "failed"
        twin.avatar_error = str(exc)

    return twin


def _create_session_row(payload: CreateSessionPayload) -> DecisionSession:
    pre_dcs = compute_dcs_score(
        payload.pre_dcs_informed,
        payload.pre_dcs_values,
        payload.pre_dcs_support,
        payload.pre_dcs_uncertainty,
    )
    return DecisionSession(
        title=payload.title.strip(),
        context=payload.context.strip(),
        horizon_years=payload.horizon_years,
        option_a_title=payload.option_a_title.strip(),
        option_a_description=payload.option_a_description.strip(),
        option_b_title=payload.option_b_title.strip(),
        option_b_description=payload.option_b_description.strip(),
        status="synthesizing",
        pre_leaning=payload.pre_leaning,
        pre_leaning_strength=payload.pre_leaning_strength,
        pre_dcs_informed=payload.pre_dcs_informed,
        pre_dcs_values=payload.pre_dcs_values,
        pre_dcs_support=payload.pre_dcs_support,
        pre_dcs_uncertainty=payload.pre_dcs_uncertainty,
        pre_dcs_score=pre_dcs,
        pre_notes=payload.pre_notes.strip(),
    )


async def _run_session_synthesis_sync(
    db: AsyncSession,
    session: DecisionSession,
    profile: UserProfile,
    runtime_cfg: AppRuntimeConfig,
    *,
    custom_c_title: str | None = None,
    custom_c_description: str | None = None,
    missing_keys: list[str] | None = None,
) -> tuple[DecisionSession, list[FutureTwin]]:
    llm = get_llm_provider(runtime_cfg)
    try:
        await _resolve_option_c(
            session,
            profile,
            llm,
            custom_c_title=custom_c_title,
            custom_c_description=custom_c_description,
        )
        session.updated_at = utcnow()
        db.add(session)
        await db.commit()
        await db.refresh(session)

        paths = {
            "A": (session.option_a_title, session.option_a_description),
            "B": (session.option_b_title, session.option_b_description),
            "C": (session.option_c_title, session.option_c_description),
        }
        keys_to_build = missing_keys if missing_keys is not None else ["A", "B", "C"]
        sequential_llm = runtime_cfg.llm_provider in ("antigravity_cli", "gemini_cli", "ollama")
        concurrency = 1 if sequential_llm else 3
        sem = asyncio.Semaphore(concurrency)

        if keys_to_build:
            if sequential_llm:
                built_twins: list[FutureTwin] = []
                for k in keys_to_build:
                    twin = await _build_single_twin(
                        sem=sem,
                        session=session,
                        profile=profile,
                        runtime_cfg=runtime_cfg,
                        llm=llm,
                        path_key=k,
                        paths=paths,
                    )
                    built_twins.append(twin)
            else:
                built_twins = list(
                    await asyncio.gather(
                        *[
                            _build_single_twin(
                                sem=sem,
                                session=session,
                                profile=profile,
                                runtime_cfg=runtime_cfg,
                                llm=llm,
                                path_key=k,
                                paths=paths,
                            )
                            for k in keys_to_build
                        ]
                    )
                )
            for twin in built_twins:
                db.add(twin)
            await db.commit()

        session.status = "ready"
        session.error_message = None
        session.updated_at = utcnow()
        db.add(session)
        await db.commit()
        await db.refresh(session)
    except Exception as exc:
        logger.exception("Session synthesis failed for %s: %s", session.id, exc)
        session.status = "error"
        session.error_message = str(exc)
        session.updated_at = utcnow()
        db.add(session)
        await db.commit()
        await db.refresh(session)

    twins = await _load_session_twins(db, session.id)
    return session, twins


# ---------------------------------------------------------------------------
# FastAPI Lifespan & Application Setup
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    ensure_data_dirs()
    _voice_lab_dir()
    await database.init_db()
    async with database.async_session_factory() as db:
        await _ensure_profile(db)
        await _ensure_runtime_config(db)
    yield


ensure_data_dirs()
_voice_lab_dir()

app = FastAPI(
    title="lifepaths API",
    version="0.1.0",
    description="Multi-Path Future Self Digital Twins backend",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/media", StaticFiles(directory=str(MEDIA_DIR)), name="media")


# ---------------------------------------------------------------------------
# Health & Runtime Settings
# ---------------------------------------------------------------------------


@app.get("/api/health")
async def get_health(db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    runtime_cfg = await _ensure_runtime_config(db)
    diagnostics = await _collect_diagnostics(runtime_cfg)
    return {
        "status": "ok",
        "runtime": _runtime_to_dict(runtime_cfg),
        "diagnostics": diagnostics,
    }


@app.get("/api/settings")
async def get_settings(db: AsyncSession = Depends(get_session)) -> dict[str, Any]:
    runtime_cfg = await _ensure_runtime_config(db)
    diagnostics = await _collect_diagnostics(runtime_cfg)
    return {
        "runtime": _runtime_to_dict(runtime_cfg),
        "diagnostics": diagnostics,
    }


@app.put("/api/settings")
async def update_settings(
    payload: RuntimeConfigPayload,
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    runtime_cfg = await _ensure_runtime_config(db)
    updates = payload.model_dump(exclude_none=True)
    for field, value in updates.items():
        setattr(runtime_cfg, field, value)
    runtime_cfg.updated_at = utcnow()
    db.add(runtime_cfg)
    await db.commit()
    await db.refresh(runtime_cfg)

    diagnostics = await _collect_diagnostics(runtime_cfg)
    return {
        "runtime": _runtime_to_dict(runtime_cfg),
        "diagnostics": diagnostics,
    }


# ---------------------------------------------------------------------------
# One-on-one future chat
# ---------------------------------------------------------------------------


@app.get("/api/future-chat/style", response_model=WritingStylePayload)
async def get_writing_style(db: AsyncSession = Depends(get_session)) -> WritingStyle:
    return await db.get(WritingStyle, 1) or WritingStyle()


@app.put("/api/future-chat/style", response_model=WritingStylePayload)
async def save_writing_style(
    payload: WritingStylePayload, db: AsyncSession = Depends(get_session)
) -> WritingStyle:
    style = await get_writing_style(db)
    style.enabled = payload.enabled
    style.examples = payload.examples.strip()
    style.notes = payload.notes.strip()
    db.add(style)
    await db.commit()
    await db.refresh(style)
    return style


@app.post("/api/future-chat/stream")
async def stream_future_chat(
    payload: FutureChatPayload, db: AsyncSession = Depends(get_session)
) -> StreamingResponse:
    # History lives in the browser. Keep complete pairs within the CLI prompt budget.
    if len(payload.messages) % 2 == 0 or any(
        m.role != ("user" if i % 2 == 0 else "assistant")
        for i, m in enumerate(payload.messages)
    ):
        raise HTTPException(status_code=422, detail="Expected alternating turns ending with you.")
    messages = [m.model_dump() for m in payload.messages]
    while sum(len(m["content"]) for m in messages) > 24000:
        del messages[:2]

    profile = await _ensure_profile(db) if payload.use_profile else None
    style = await get_writing_style(db)
    prompt = build_future_chat_prompt(
        payload.years,
        profile,
        style=style,
        rhythm=payload.rhythm,
        starter=payload.starter and len(messages) == len(payload.messages),
        rephrase=payload.rephrase,
    )
    runtime = await _ensure_runtime_config(db)

    async def events() -> AsyncIterator[str]:
        try:
            provider = get_llm_provider(runtime)
            received_text = False
            async for delta in provider.stream_chat(prompt, messages):
                if delta:
                    received_text |= bool(delta.strip())
                    yield _sse("token", {"delta": delta})
            if not received_text:
                raise LLMError("Empty response")
        except Exception as exc:
            # CLI errors can include private prompt text. Keep it out of logs and UI.
            logger.warning("Future chat failed (%s, %s)", runtime.llm_provider, type(exc).__name__)
            yield _sse("error", {"detail": "No reply came through. Try again or check your AI settings."})
            return
        yield _sse("done", {})

    return _sse_response(events())


# ---------------------------------------------------------------------------
# User Profile & Reference Media
# ---------------------------------------------------------------------------


@app.get("/api/profile", response_model=UserProfileResponse)
async def get_profile(db: AsyncSession = Depends(get_session)) -> UserProfileResponse:
    profile = await _ensure_profile(db)
    return _profile_to_response(profile)


@app.put("/api/profile", response_model=UserProfileResponse)
async def update_profile(
    payload: UserProfilePayload,
    db: AsyncSession = Depends(get_session),
) -> UserProfileResponse:
    profile = await _ensure_profile(db)
    profile.name = payload.name.strip()
    profile.age = payload.age
    profile.location = payload.location.strip()
    profile.current_role = payload.current_role.strip()
    profile.life_story = payload.life_story
    profile.core_values_json = json.dumps([v.strip() for v in payload.core_values if v.strip()])
    profile.key_relationships = payload.key_relationships
    profile.fears_and_constraints = payload.fears_and_constraints
    profile.aspirations = payload.aspirations
    profile.reference_voice_transcript = payload.reference_voice_transcript
    profile.elevenlabs_voice_id = payload.elevenlabs_voice_id.strip()
    profile.updated_at = utcnow()

    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return _profile_to_response(profile)


@app.post("/api/profile/voice", response_model=UserProfileResponse)
async def upload_profile_voice(
    file: UploadFile = File(...),
    transcript: str | None = Form(default=None),
    db: AsyncSession = Depends(get_session),
) -> UserProfileResponse:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded voice file is empty.")

    REFERENCE_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    suffix = Path(file.filename or "voice.wav").suffix or ".wav"
    tmp_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            dir=REFERENCE_MEDIA_DIR,
            prefix="upload_voice_",
            suffix=suffix,
            delete=False,
        ) as tmp_file:
            tmp_file.write(raw_bytes)
            tmp_path = Path(tmp_file.name)

        dst_path = REFERENCE_MEDIA_DIR / "reference_voice.wav"
        saved_path = await normalize_reference_audio(tmp_path, dst_path)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to process voice audio: {exc}") from exc
    finally:
        if tmp_path is not None and tmp_path.exists():
            try:
                tmp_path.unlink()
            except OSError:
                pass

    profile = await _ensure_profile(db)
    profile.reference_voice_path = _to_rel_media_path(saved_path)
    if transcript is not None:
        profile.reference_voice_transcript = transcript.strip()
    profile.updated_at = utcnow()
    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return _profile_to_response(profile)


@app.post("/api/profile/face", response_model=UserProfileResponse)
async def upload_profile_face(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_session),
) -> UserProfileResponse:
    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Uploaded face image is empty.")

    REFERENCE_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    dst_path = REFERENCE_MEDIA_DIR / "reference_face.jpg"

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            normalized = ImageOps.exif_transpose(img).convert("RGB")
            normalized.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
            normalized.save(dst_path, format="JPEG", quality=92, optimize=True)
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {exc}") from exc

    profile = await _ensure_profile(db)
    profile.reference_face_path = _to_rel_media_path(dst_path)
    profile.updated_at = utcnow()
    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return _profile_to_response(profile)


def _active_interview_model_label(runtime_cfg: AppRuntimeConfig) -> str:
    provider = (runtime_cfg.llm_provider or "").strip().lower()
    if provider == "antigravity_cli":
        return INTERVIEW_MODEL_OVERRIDE
    if provider == "ollama":
        return (runtime_cfg.ollama_model or "ollama").strip()
    if provider == "gemini":
        return (runtime_cfg.gemini_model or "gemini").strip()
    if provider == "anthropic":
        return (runtime_cfg.anthropic_model or "anthropic").strip()
    return (runtime_cfg.gemini_cli_model or provider or "gemini_cli").strip()


@app.post("/api/profile/interview/turn", response_model=InterviewTurnResponse)
async def profile_interview_turn(
    payload: InterviewTurnPayload,
    db: AsyncSession = Depends(get_session),
) -> InterviewTurnResponse:
    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)
    model_used = _active_interview_model_label(runtime_cfg)
    transcript = [m.model_dump() for m in payload.messages]
    focus, ready = interview_position(transcript, payload.deeper)
    if not transcript:
        opening_question, covered = build_initial_interview_question(profile)
        return InterviewTurnResponse(
            assistant_message=opening_question,
            covered_topics=covered,
            chapter=focus,
            chapters=interview_outline(),
            ready_to_assimilate=False,
            model_used=model_used,
        )

    if transcript[-1]["role"] != "user" and not payload.deeper:
        raise HTTPException(422, "Send an answer before requesting a follow-up.")
    sys_prompt, user_prompt = build_life_story_interview_turn_prompt(profile, transcript, payload.deeper)
    # Chapter-based interviews use the configured fast chat model for each exchange.
    # Keep the original override for legacy clients and the final editorial pass.
    override = None if transcript[-1]["chapter"] else INTERVIEW_MODEL_OVERRIDE
    if not override and runtime_cfg.llm_provider == "antigravity_cli":
        model_used = runtime_cfg.antigravity_model
    try:
        llm = get_llm_provider(runtime_cfg, model_override=override)
        turn = await llm.complete_json(sys_prompt, user_prompt, InterviewTurnLLMOutput)
        question = turn.assistant_message.strip()
        if not question or any(m["content"] == question for m in transcript):
            raise LLMError("Missing or repeated question")
    except Exception as exc:
        logger.warning("Interview turn failed (%s)", type(exc).__name__)
        raise HTTPException(502, "Couldn’t get the next question. Retry or choose another question.") from exc
    return InterviewTurnResponse(
        assistant_message=question,
        covered_topics=list(dict.fromkeys(
            key for t in turn.covered_topics if (key := t.strip().lower()) in INTERVIEW_TOPICS
        )),
        chapter=focus,
        chapters=interview_outline(),
        ready_to_assimilate=ready,
        model_used=model_used,
    )


def _apply_interview(profile: UserProfile, draft: UserProfilePayload) -> None:
    # Never take voice IDs, media paths or voice transcripts from an interview draft.
    for key in ("name", "location", "current_role", "life_story",
                "key_relationships", "fears_and_constraints", "aspirations"):
        setattr(profile, key, getattr(draft, key).strip())
    profile.age = draft.age
    profile.core_values_json = json.dumps([v.strip() for v in draft.core_values if v.strip()])
    profile.updated_at = utcnow()


@app.post("/api/profile/interview/assimilate", response_model=InterviewAssimilateResponse)
async def profile_interview_assimilate(
    payload: InterviewAssimilatePayload,
    db: AsyncSession = Depends(get_session),
) -> InterviewAssimilateResponse:
    if not any(m.role == "user" for m in payload.messages):
        raise HTTPException(422, "Answer at least one question first.")
    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)
    transcript = [m.model_dump() for m in payload.messages]
    sys_prompt, user_prompt = build_life_story_assimilate_prompt(profile, transcript)
    try:
        llm = get_llm_provider(runtime_cfg, model_override=INTERVIEW_MODEL_OVERRIDE)
        result = await llm.complete_json(sys_prompt, user_prompt, InterviewAssimilateLLMOutput)
        if not result.life_story.strip():
            raise LLMError("No narrative")
    except Exception as exc:
        logger.warning("Story draft failed (%s)", type(exc).__name__)
        raise HTTPException(502, "Couldn’t draft the story. Your answers are still here. Please retry.") from exc

    # Prepare a detached response so preview cannot flush changes to the live profile.
    draft = _profile_to_response(profile)
    for key in ("name", "age", "location", "current_role", "life_story", "core_values",
                "key_relationships", "fears_and_constraints", "aspirations"):
        value = getattr(result, key)
        if key in result.model_fields_set and value and (not isinstance(value, str) or value.strip()):
            setattr(draft, key, value)
    if payload.save_immediately:
        _apply_interview(profile, draft)
        db.add(profile)
        await db.commit()
        await db.refresh(profile)
        draft = _profile_to_response(profile)

    return InterviewAssimilateResponse(
        profile=draft,
        style_notes=result.style_notes.strip()[:400],
        synthesis_summary=result.synthesis_summary.strip(),
        model_used=_active_interview_model_label(runtime_cfg),
    )


@app.post("/api/profile/interview/save", response_model=UserProfileResponse)
async def save_reviewed_story(
    payload: InterviewSavePayload, db: AsyncSession = Depends(get_session)
) -> UserProfileResponse:
    profile = await _ensure_profile(db)
    if payload.based_on != profile.updated_at:
        raise HTTPException(409, "Your profile changed. Return to the conversation and draft it again to include the changes.")
    if not payload.profile.life_story.strip():
        raise HTTPException(422, "Your story is empty.")
    if notes := payload.style_notes.strip():
        style = await get_writing_style(db)
        if notes not in style.notes:
            combined = f"{style.notes}\n{notes}".strip()
            if len(combined) > 1000:
                raise HTTPException(422, "Your style notes are full. Shorten the addition or uncheck it to save just your story.")
            style.notes = combined
            db.add(style)
    _apply_interview(profile, payload.profile)
    db.add(profile)
    await db.commit()
    await db.refresh(profile)
    return _profile_to_response(profile)


# ---------------------------------------------------------------------------
# Voice Lab & ElevenLabs Instant Cloning / Accent Tuning
# ---------------------------------------------------------------------------


@app.get("/api/voice-lab/elevenlabs/voices")
async def voice_lab_list_elevenlabs_voices() -> dict[str, Any]:
    api_key = resolve_elevenlabs_api_key()
    if not api_key:
        return {
            "configured": False,
            "voices": [],
            "subscription": None,
            "error": None,
        }

    voices_res, sub_res = await asyncio.gather(
        list_elevenlabs_voices(api_key=api_key),
        get_elevenlabs_subscription(api_key=api_key),
        return_exceptions=True,
    )

    subscription = None if isinstance(sub_res, BaseException) else sub_res
    if isinstance(voices_res, BaseException):
        logger.warning("Failed to list ElevenLabs voices: %s", voices_res)
        return {
            "configured": True,
            "voices": [],
            "subscription": subscription,
            "error": str(voices_res),
        }

    return {
        "configured": True,
        "voices": voices_res,
        "subscription": subscription,
        "error": None,
    }


@app.post("/api/voice-lab/elevenlabs/clone")
async def voice_lab_clone_elevenlabs_voice(
    files: list[UploadFile] = File(...),
    name: str = Form(...),
    description: str = Form(""),
    accent: str = Form(""),
    remove_background_noise: bool = Form(False),
    set_as_active: bool = Form(True),
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    cleaned_name = name.strip()
    if not cleaned_name:
        raise HTTPException(status_code=400, detail="Voice name is required.")

    file_tuples: list[tuple[str, bytes, str]] = []
    for idx, upload in enumerate(files):
        raw = await upload.read()
        if not raw:
            continue
        filename = upload.filename or f"sample_{idx + 1}.wav"
        content_type = upload.content_type or "audio/wav"
        file_tuples.append((filename, raw, content_type))

    if not file_tuples:
        raise HTTPException(status_code=400, detail="At least one non-empty audio sample is required.")

    try:
        result = await create_elevenlabs_instant_voice(
            name=cleaned_name,
            files=file_tuples,
            description=description.strip(),
            accent=accent.strip(),
            remove_background_noise=remove_background_noise,
        )
    except TTSError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Voice cloning failed: {exc}") from exc

    voice_id = str(result.get("voice_id", "")).strip()
    if not voice_id:
        raise HTTPException(status_code=502, detail="ElevenLabs did not return a voice_id.")

    voice_name = str(result.get("name") or cleaned_name)
    requires_verification = bool(result.get("requires_verification", False))

    if set_as_active:
        profile = await _ensure_profile(db)
        profile.elevenlabs_voice_id = voice_id
        profile.updated_at = utcnow()
        db.add(profile)
        await db.commit()

    return {
        "voice_id": voice_id,
        "name": voice_name,
        "set_as_active": bool(set_as_active),
        "requires_verification": requires_verification,
    }


@app.delete("/api/voice-lab/elevenlabs/voices/{voice_id}")
async def voice_lab_delete_elevenlabs_voice(
    voice_id: str,
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    cleaned_id = voice_id.strip()
    if not cleaned_id:
        raise HTTPException(status_code=400, detail="voice_id is required.")

    try:
        await delete_elevenlabs_voice(cleaned_id)
    except TTSError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to delete voice: {exc}") from exc

    profile = await _ensure_profile(db)
    if (profile.elevenlabs_voice_id or "").strip() == cleaned_id:
        profile.elevenlabs_voice_id = ""
        profile.updated_at = utcnow()
        db.add(profile)
        await db.commit()

    return {"deleted": True, "voice_id": cleaned_id}


@app.post("/api/voice-lab/preview-tts")
async def voice_lab_preview_tts(
    payload: VoiceLabPreviewPayload,
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    cleaned_text = payload.text.strip()
    if not cleaned_text:
        raise HTTPException(status_code=400, detail="Preview text cannot be empty.")

    profile = await _ensure_profile(db)
    out_dir = _voice_lab_dir()
    preview_id = new_id()
    characters = len(cleaned_text)

    try:
        if payload.provider == "f5_tts":
            ref_audio_path = _resolve_media_path(profile.reference_voice_path)
            ref_text = (
                payload.ref_text
                if payload.ref_text is not None
                else (profile.reference_voice_transcript or "")
            )
            effective_model = "f5_tts_mlx"
            effective_voice_id = ""
            provider = LocalF5TTSProvider(speed=payload.speed)
            saved_path = await provider.synthesize(
                text=cleaned_text,
                output_path=out_dir / f"{preview_id}.wav",
                ref_audio_path=ref_audio_path,
                ref_text=ref_text,
            )
        else:
            effective_voice_id = (
                payload.voice_id
                or profile.elevenlabs_voice_id
                or settings.elevenlabs_voice_id
                or ""
            ).strip()
            if not effective_voice_id:
                raise HTTPException(
                    status_code=400,
                    detail="No ElevenLabs voice_id selected. Pick a voice or clone one first.",
                )
            effective_model = (payload.model_id or "eleven_flash_v2_5").strip()
            provider = ElevenLabsProvider(
                default_voice_id=effective_voice_id,
                model_id=effective_model,
                stability=payload.stability,
                similarity_boost=payload.similarity_boost,
                style=payload.style,
                use_speaker_boost=payload.use_speaker_boost,
                speed=payload.speed,
            )
            saved_path = await provider.synthesize(
                text=cleaned_text,
                output_path=out_dir / f"{preview_id}.mp3",
                voice_id=effective_voice_id,
            )
    except HTTPException:
        raise
    except TTSError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Preview TTS synthesis failed: {exc}") from exc

    if saved_path is None:
        raise HTTPException(status_code=502, detail="TTS provider returned no audio output.")

    return {
        "preview_id": preview_id,
        "audio_url": _media_url(_to_rel_media_path(saved_path)),
        "provider": payload.provider,
        "model_id": effective_model,
        "voice_id": effective_voice_id,
        "characters": characters,
        "estimated_credits": _estimate_tts_credits(payload.provider, effective_model, characters),
    }


# ---------------------------------------------------------------------------
# Decision Sessions & Option C / 4D Twin Synthesis
# ---------------------------------------------------------------------------


@app.get("/api/sessions", response_model=list[SessionSummaryResponse])
async def list_sessions(db: AsyncSession = Depends(get_session)) -> list[SessionSummaryResponse]:
    res = await db.exec(select(DecisionSession).order_by(DecisionSession.created_at.desc()))
    return [_session_to_summary(s) for s in res.all()]


@app.post("/api/sessions/preview-option-c", response_model=OptionCSynthesisResult)
async def preview_option_c(
    payload: PreviewOptionCPayload,
    db: AsyncSession = Depends(get_session),
) -> OptionCSynthesisResult:
    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)
    llm = get_llm_provider(runtime_cfg)

    sys_prompt, user_prompt = build_option_c_prompt(
        profile=profile,
        title=payload.title,
        context=payload.context,
        horizon_years=payload.horizon_years,
        option_a_title=payload.option_a_title,
        option_a_description=payload.option_a_description,
        option_b_title=payload.option_b_title,
        option_b_description=payload.option_b_description,
    )
    try:
        return await llm.complete_json(sys_prompt, user_prompt, OptionCSynthesisResult)
    except LLMError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Option C synthesis failed: {exc}") from exc


@app.post("/api/sessions", response_model=SessionDetailResponse)
async def create_session(
    payload: CreateSessionPayload,
    db: AsyncSession = Depends(get_session),
) -> SessionDetailResponse:
    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)

    session = _create_session_row(payload)
    db.add(session)
    await db.commit()
    await db.refresh(session)

    session, twins = await _run_session_synthesis_sync(
        db=db,
        session=session,
        profile=profile,
        runtime_cfg=runtime_cfg,
        custom_c_title=payload.custom_option_c_title,
        custom_c_description=payload.custom_option_c_description,
    )
    messages = await _load_session_messages(db, session.id)
    return _session_to_detail(session, twins, messages)


@app.post("/api/sessions/stream")
async def create_session_stream(payload: CreateSessionPayload) -> StreamingResponse:
    async def event_stream() -> AsyncIterator[str]:
        async with database.async_session_factory() as db:
            profile = await _ensure_profile(db)
            runtime_cfg = await _ensure_runtime_config(db)

            session = _create_session_row(payload)
            db.add(session)
            await db.commit()
            await db.refresh(session)

            yield _sse(
                "status",
                {
                    "stage": "option_c",
                    "progress": 10,
                    "session_id": session.id,
                    "message": "Uncovering latent value tension and synthesizing Option C...",
                },
            )

            llm = get_llm_provider(runtime_cfg)
            tasks: list[asyncio.Task[FutureTwin]] = []
            try:
                opt_c = await _resolve_option_c(
                    session,
                    profile,
                    llm,
                    custom_c_title=payload.custom_option_c_title,
                    custom_c_description=payload.custom_option_c_description,
                )
                session.updated_at = utcnow()
                db.add(session)
                await db.commit()
                await db.refresh(session)

                yield _sse("option_c", opt_c.model_dump(mode="json"))
                yield _sse(
                    "status",
                    {
                        "stage": "twins",
                        "progress": 30,
                        "session_id": session.id,
                        "message": f"Synthesizing 4D autobiographical memories across T+{session.horizon_years}y futures...",
                    },
                )

                paths = {
                    "A": (session.option_a_title, session.option_a_description),
                    "B": (session.option_b_title, session.option_b_description),
                    "C": (session.option_c_title, session.option_c_description),
                }
                sequential_llm = runtime_cfg.llm_provider in ("antigravity_cli", "gemini_cli", "ollama")
                concurrency = 1 if sequential_llm else 3
                sem = asyncio.Semaphore(concurrency)

                if sequential_llm:
                    for idx, k in enumerate(("A", "B", "C")):
                        yield _sse(
                            "status",
                            {
                                "stage": "twins",
                                "step": f"twin_{k.lower()}",
                                "progress": 30 + idx * 22,
                                "session_id": session.id,
                                "message": f"Synthesizing Path {k} future memories...",
                            },
                        )
                        twin = await _build_single_twin(
                            sem=sem,
                            session=session,
                            profile=profile,
                            runtime_cfg=runtime_cfg,
                            llm=llm,
                            path_key=k,
                            paths=paths,
                        )
                        db.add(twin)
                        await db.commit()
                        await db.refresh(twin)

                        yield _sse("twin_ready", _twin_to_response(twin).model_dump(mode="json"))
                        yield _sse(
                            "status",
                            {
                                "stage": "twins",
                                "step": f"twin_{k.lower()}_ready",
                                "progress": 30 + (idx + 1) * 22,
                                "session_id": session.id,
                                "message": f"Future self ready: {twin.display_name} ({idx + 1}/3)",
                            },
                        )
                else:
                    tasks = [
                        asyncio.create_task(
                            _build_single_twin(
                                sem=sem,
                                session=session,
                                profile=profile,
                                runtime_cfg=runtime_cfg,
                                llm=llm,
                                path_key=k,
                                paths=paths,
                            )
                        )
                        for k in ("A", "B", "C")
                    ]

                    completed_count = 0
                    for fut in asyncio.as_completed(tasks):
                        twin = await fut
                        db.add(twin)
                        await db.commit()
                        await db.refresh(twin)

                        completed_count += 1
                        yield _sse("twin_ready", _twin_to_response(twin).model_dump(mode="json"))
                        yield _sse(
                            "status",
                            {
                                "stage": "twins",
                                "progress": 30 + completed_count * 22,
                                "session_id": session.id,
                                "message": f"Future self ready: {twin.display_name} ({completed_count}/3)",
                            },
                        )

                session.status = "ready"
                session.error_message = None
                session.updated_at = utcnow()
                db.add(session)
                await db.commit()
                await db.refresh(session)

                twins = await _load_session_twins(db, session.id)
                messages = await _load_session_messages(db, session.id)
                detail = _session_to_detail(session, twins, messages)
                yield _sse("complete", detail.model_dump(mode="json"))
            except Exception as exc:
                for task in tasks:
                    if not task.done():
                        task.cancel()
                if tasks:
                    await asyncio.gather(*tasks, return_exceptions=True)

                logger.exception("Streaming session synthesis failed for %s: %s", session.id, exc)
                session.status = "error"
                session.error_message = str(exc)
                session.updated_at = utcnow()
                db.add(session)
                await db.commit()
                yield _sse(
                    "error",
                    {
                        "session_id": session.id,
                        "detail": str(exc),
                        "message": str(exc),
                    },
                )

    return _sse_response(event_stream())


@app.get("/api/sessions/{session_id}", response_model=SessionDetailResponse)
async def get_session_detail(
    session_id: str,
    db: AsyncSession = Depends(get_session),
) -> SessionDetailResponse:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    twins = await _load_session_twins(db, session_id)
    messages = await _load_session_messages(db, session_id)
    return _session_to_detail(session, twins, messages)


@app.delete("/api/sessions/{session_id}")
async def delete_session(
    session_id: str,
    db: AsyncSession = Depends(get_session),
) -> dict[str, bool]:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    twins = await _load_session_twins(db, session_id)
    messages = await _load_session_messages(db, session_id)

    for twin in twins:
        twin_media_dir = TWINS_MEDIA_DIR / twin.id
        if twin_media_dir.exists():
            shutil.rmtree(twin_media_dir, ignore_errors=True)

    for msg in messages:
        await db.delete(msg)
    for twin in twins:
        await db.delete(twin)
    await db.delete(session)
    await db.commit()
    return {"deleted": True}


@app.post("/api/sessions/{session_id}/regenerate", response_model=SessionDetailResponse)
async def regenerate_session(
    session_id: str,
    db: AsyncSession = Depends(get_session),
) -> SessionDetailResponse:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)

    existing_twins = await _load_session_twins(db, session_id)
    existing_by_key = {t.path_key: t for t in existing_twins}
    missing_keys = [k for k in ("A", "B", "C") if k not in existing_by_key]

    session.status = "synthesizing"
    session.error_message = None
    session.updated_at = utcnow()
    db.add(session)
    await db.commit()
    await db.refresh(session)

    session, twins = await _run_session_synthesis_sync(
        db=db,
        session=session,
        profile=profile,
        runtime_cfg=runtime_cfg,
        missing_keys=missing_keys,
    )

    if session.status == "ready":
        for twin in twins:
            if twin.avatar_status in ("none", "failed"):
                try:
                    avatar_info = await generate_twin_avatar(
                        twin=twin,
                        profile=profile,
                        avatar_mode=runtime_cfg.avatar_mode,
                        horizon_years=session.horizon_years,
                    )
                    _apply_avatar_result(twin, avatar_info)
                    db.add(twin)
                except Exception as exc:
                    twin.avatar_status = "failed"
                    twin.avatar_error = str(exc)
                    db.add(twin)
        await db.commit()
        twins = await _load_session_twins(db, session.id)

    messages = await _load_session_messages(db, session.id)
    return _session_to_detail(session, twins, messages)


# ---------------------------------------------------------------------------
# Twin Avatar & Reflection Probes
# ---------------------------------------------------------------------------


@app.post("/api/sessions/{session_id}/twins/{twin_id}/avatar", response_model=TwinResponse)
async def regenerate_twin_avatar(
    session_id: str,
    twin_id: str,
    db: AsyncSession = Depends(get_session),
) -> TwinResponse:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    twin = await db.get(FutureTwin, twin_id)
    if twin is None or twin.session_id != session_id:
        raise HTTPException(status_code=404, detail="Twin not found in session.")

    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)

    effective_avatar_mode = (runtime_cfg.avatar_mode or "css_waveform").strip().lower()
    if effective_avatar_mode not in ("css_waveform", "portrait_only", "liveportrait_loops"):
        effective_avatar_mode = "css_waveform"

    try:
        avatar_info = await generate_twin_avatar(
            twin=twin,
            profile=profile,
            avatar_mode=effective_avatar_mode,
            horizon_years=session.horizon_years,
        )
        _apply_avatar_result(twin, avatar_info)
    except Exception as exc:
        twin.avatar_status = "failed"
        twin.avatar_error = str(exc)

    db.add(twin)
    await db.commit()
    await db.refresh(twin)
    return _twin_to_response(twin)


@app.get("/api/sessions/{session_id}/twins/{twin_id}/probes")
async def get_twin_probes(
    session_id: str,
    twin_id: str,
    db: AsyncSession = Depends(get_session),
) -> dict[str, list[str]]:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    twin = await db.get(FutureTwin, twin_id)
    if twin is None or twin.session_id != session_id:
        raise HTTPException(status_code=404, detail="Twin not found in session.")
    return {"probes": suggest_reflection_probes(twin, session)}


# ---------------------------------------------------------------------------
# Direct 1-on-1 Twin Chat (SSE) & On-Demand TTS
# ---------------------------------------------------------------------------


@app.post("/api/sessions/{session_id}/twins/{twin_id}/chat/stream")
async def stream_twin_chat(
    session_id: str,
    twin_id: str,
    payload: ChatSendPayload,
    db: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    twin = await db.get(FutureTwin, twin_id)
    if twin is None or twin.session_id != session_id:
        raise HTTPException(status_code=404, detail="Twin not found in session.")

    async def event_stream() -> AsyncIterator[str]:
        async with database.async_session_factory() as stream_db:
            db_session = await stream_db.get(DecisionSession, session_id)
            db_twin = await stream_db.get(FutureTwin, twin_id)
            if db_session is None or db_twin is None:
                yield _sse("error", {"detail": "Session or twin no longer exists."})
                return

            profile = await _ensure_profile(stream_db)
            runtime_cfg = await _ensure_runtime_config(stream_db)
            all_twins = await _load_session_twins(stream_db, session_id)
            other_twins = [t for t in all_twins if t.id != db_twin.id]

            prior_messages = await _load_session_messages(
                stream_db,
                session_id,
                channel="direct",
                twin_id=db_twin.id,
            )

            user_msg = ChatMessage(
                session_id=session_id,
                twin_id=db_twin.id,
                channel="direct",
                role="user",
                speaker_key="user",
                speaker_label=profile.name or "You",
                content=payload.message.strip(),
            )
            stream_db.add(user_msg)
            await stream_db.commit()
            await stream_db.refresh(user_msg)

            yield _sse("user_message", _message_to_response(user_msg).model_dump(mode="json"))

            style = await get_writing_style(stream_db)
            system_prompt = build_twin_system_prompt(
                profile,
                db_session,
                db_twin,
                other_twins,
                style=style,
            )
            history_messages = [
                {"role": m.role, "content": m.content} for m in prior_messages
            ] + [{"role": "user", "content": user_msg.content}]

            llm = get_llm_provider(runtime_cfg)
            chunks: list[str] = []
            try:
                token_stream = llm.stream_chat(system_prompt, history_messages)
                if inspect.isawaitable(token_stream):
                    token_stream = await token_stream
                async for delta in token_stream:
                    if delta:
                        chunks.append(delta)
                        yield _sse("token", {"delta": delta})

                full_reply = "".join(chunks).strip()
                if not full_reply:
                    raise LLMError("Future twin returned an empty response.")
            except Exception as exc:
                logger.exception("Direct twin chat stream failed: %s", exc)
                yield _sse("error", {"detail": str(exc), "message": str(exc)})
                return

            memories = _parse_memories(db_twin.memories_json)
            cited_dimensions = infer_cited_dimensions(full_reply, memories)

            assistant_msg = ChatMessage(
                session_id=session_id,
                twin_id=db_twin.id,
                channel="direct",
                role="assistant",
                speaker_key=db_twin.path_key,
                speaker_label=db_twin.display_name,
                content=full_reply,
                cited_dimensions_json=json.dumps(cited_dimensions),
            )
            stream_db.add(assistant_msg)
            await stream_db.commit()
            await stream_db.refresh(assistant_msg)

            yield _sse(
                "message_complete",
                _message_to_response(assistant_msg).model_dump(mode="json"),
            )

            if payload.generate_audio and runtime_cfg.tts_provider != "disabled":
                try:
                    rel_audio_path = await _synthesize_message_audio(
                        text=full_reply,
                        twin_id=db_twin.id,
                        message_id=assistant_msg.id,
                        profile=profile,
                        runtime_cfg=runtime_cfg,
                    )
                    if rel_audio_path:
                        assistant_msg.audio_path = rel_audio_path
                        stream_db.add(assistant_msg)
                        await stream_db.commit()
                        yield _sse(
                            "audio_ready",
                            {
                                "message_id": assistant_msg.id,
                                "audio_url": _media_url(rel_audio_path),
                            },
                        )
                except (TTSError, Exception) as exc:
                    logger.warning("TTS synthesis failed for message %s: %s", assistant_msg.id, exc)
                    yield _sse(
                        "audio_error",
                        {
                            "message_id": assistant_msg.id,
                            "detail": str(exc),
                        },
                    )

            yield _sse("done", {"ok": True})

    return _sse_response(event_stream())


@app.post("/api/sessions/{session_id}/messages/{message_id}/tts")
async def synthesize_message_tts(
    session_id: str,
    message_id: str,
    db: AsyncSession = Depends(get_session),
) -> dict[str, Any]:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    msg = await db.get(ChatMessage, message_id)
    if msg is None or msg.session_id != session_id:
        raise HTTPException(status_code=404, detail="Message not found in session.")
    if msg.role != "assistant":
        raise HTTPException(status_code=400, detail="TTS is only available for assistant messages.")

    if msg.audio_path and _resolve_media_path(msg.audio_path) is not None:
        return {
            "message_id": msg.id,
            "audio_url": _media_url(msg.audio_path),
        }

    profile = await _ensure_profile(db)
    runtime_cfg = await _ensure_runtime_config(db)
    if runtime_cfg.tts_provider == "disabled":
        raise HTTPException(status_code=400, detail="TTS provider is currently disabled.")

    try:
        rel_audio_path = await _synthesize_message_audio(
            text=msg.content,
            twin_id=msg.twin_id,
            message_id=msg.id,
            profile=profile,
            runtime_cfg=runtime_cfg,
        )
    except TTSError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"TTS synthesis failed: {exc}") from exc

    if not rel_audio_path:
        raise HTTPException(status_code=502, detail="TTS provider returned no audio output.")

    msg.audio_path = rel_audio_path
    db.add(msg)
    await db.commit()
    return {
        "message_id": msg.id,
        "audio_url": _media_url(rel_audio_path),
    }


# ---------------------------------------------------------------------------
# 3-Way Roundtable Cross-Twin Debate (SSE)
# ---------------------------------------------------------------------------


def _normalize_critique_target(raw: str | None, self_path_key: str) -> str | None:
    if not raw:
        return None
    cleaned = raw.strip().upper()
    if cleaned.startswith("PATH "):
        cleaned = cleaned[5:].strip()
    if cleaned in ("A", "B", "C") and cleaned != self_path_key:
        return cleaned
    return None


@app.post("/api/sessions/{session_id}/roundtable/stream")
async def stream_roundtable(
    session_id: str,
    payload: RoundtableSendPayload,
    db: AsyncSession = Depends(get_session),
) -> StreamingResponse:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")
    twins = await _load_session_twins(db, session_id)
    if not twins:
        raise HTTPException(status_code=400, detail="Session has no generated future twins.")

    async def event_stream() -> AsyncIterator[str]:
        async with database.async_session_factory() as stream_db:
            db_session = await stream_db.get(DecisionSession, session_id)
            if db_session is None:
                yield _sse("error", {"detail": "Session no longer exists."})
                return

            profile = await _ensure_profile(stream_db)
            runtime_cfg = await _ensure_runtime_config(stream_db)
            all_twins = await _load_session_twins(stream_db, session_id)
            if not all_twins:
                yield _sse("error", {"detail": "Session has no future twins."})
                return

            prior_rt_messages = await _load_session_messages(
                stream_db,
                session_id,
                channel="roundtable",
            )
            prior_round_ids = {
                m.roundtable_round_id for m in prior_rt_messages if m.roundtable_round_id
            }
            round_index = len(prior_round_ids)
            round_id = new_id()

            user_msg = ChatMessage(
                session_id=session_id,
                twin_id=None,
                channel="roundtable",
                role="user",
                speaker_key="user",
                speaker_label=profile.name or "You",
                content=payload.prompt.strip(),
                roundtable_round_id=round_id,
            )
            stream_db.add(user_msg)
            await stream_db.commit()
            await stream_db.refresh(user_msg)

            yield _sse("user_message", _message_to_response(user_msg).model_dump(mode="json"))

            twins_by_key = {t.path_key: t for t in all_twins}
            rotation = ROUNDTABLE_ROTATIONS[round_index % len(ROUNDTABLE_ROTATIONS)]
            ordered_twins = [twins_by_key[k] for k in rotation if k in twins_by_key]
            for extra in all_twins:
                if extra not in ordered_twins:
                    ordered_twins.append(extra)

            recent_history = [
                {"speaker_label": m.speaker_label, "content": m.content}
                for m in prior_rt_messages
            ]
            prior_round_turns: list[dict[str, str]] = []
            style = await get_writing_style(stream_db)
            llm = get_llm_provider(runtime_cfg)

            try:
                speaking_order = [t.path_key for t in ordered_twins]
                for twin in ordered_twins:
                    yield _sse(
                        "twin_thinking",
                        {
                            "twin_id": twin.id,
                            "path_key": twin.path_key,
                            "speaker_key": twin.path_key,
                            "display_name": twin.display_name,
                            "speaker_label": twin.display_name,
                            "order": speaking_order,
                            "round_id": round_id,
                        },
                    )

                    sys_prompt, user_prompt = build_roundtable_turn_prompt(
                        profile=profile,
                        session=db_session,
                        speaking_twin=twin,
                        all_twins=all_twins,
                        user_prompt=user_msg.content,
                        focus_tension=payload.focus_tension,
                        prior_round_turns=prior_round_turns,
                        recent_roundtable_history=recent_history,
                        style=style,
                    )

                    try:
                        turn_out = await llm.complete_json(
                            sys_prompt,
                            user_prompt,
                            RoundtableTurnOutput,
                        )
                    except Exception as json_exc:
                        logger.warning(
                            "Roundtable JSON parse failed for Path %s; falling back to raw text: %s",
                            twin.path_key,
                            json_exc,
                        )
                        raw_text = await llm.complete(sys_prompt, user_prompt)
                        turn_out = RoundtableTurnOutput(
                            content=raw_text.strip(),
                            critique_target=None,
                            cited_dimensions=[],
                        )

                    content = turn_out.content.strip()
                    if not content:
                        raise LLMError(f"Path {twin.path_key} returned an empty roundtable response.")

                    memories = _parse_memories(twin.memories_json)
                    valid_dims = [
                        d for d in turn_out.cited_dimensions if d in VALID_DIMENSIONS
                    ]
                    if not valid_dims:
                        valid_dims = infer_cited_dimensions(content, memories)

                    critique_target = _normalize_critique_target(
                        turn_out.critique_target,
                        twin.path_key,
                    )

                    rt_msg = ChatMessage(
                        session_id=session_id,
                        twin_id=twin.id,
                        channel="roundtable",
                        role="assistant",
                        speaker_key=twin.path_key,
                        speaker_label=twin.display_name,
                        content=content,
                        cited_dimensions_json=json.dumps(valid_dims),
                        critique_target=critique_target,
                        roundtable_round_id=round_id,
                    )
                    stream_db.add(rt_msg)
                    await stream_db.commit()
                    await stream_db.refresh(rt_msg)

                    if payload.generate_audio and runtime_cfg.tts_provider != "disabled":
                        try:
                            rel_audio_path = await _synthesize_message_audio(
                                text=content,
                                twin_id=twin.id,
                                message_id=rt_msg.id,
                                profile=profile,
                                runtime_cfg=runtime_cfg,
                            )
                            if rel_audio_path:
                                rt_msg.audio_path = rel_audio_path
                                stream_db.add(rt_msg)
                                await stream_db.commit()
                                await stream_db.refresh(rt_msg)
                        except (TTSError, Exception) as tts_exc:
                            logger.warning(
                                "Roundtable TTS failed for message %s: %s",
                                rt_msg.id,
                                tts_exc,
                            )

                    prior_round_turns.append(
                        {
                            "speaker_key": twin.path_key,
                            "speaker_label": twin.display_name,
                            "content": content,
                        }
                    )
                    yield _sse(
                        "twin_message",
                        _message_to_response(rt_msg).model_dump(mode="json"),
                    )

                yield _sse("done", {"round_id": round_id})
            except Exception as exc:
                logger.exception("Roundtable stream failed for session %s: %s", session_id, exc)
                yield _sse("error", {"detail": str(exc), "message": str(exc)})

    return _sse_response(event_stream())


# ---------------------------------------------------------------------------
# Post-Session Decision Audit (Pre vs. Post DCS Delta)
# ---------------------------------------------------------------------------


@app.post("/api/sessions/{session_id}/audit", response_model=SessionDetailResponse)
async def submit_decision_audit(
    session_id: str,
    payload: DecisionAuditPayload,
    db: AsyncSession = Depends(get_session),
) -> SessionDetailResponse:
    session = await db.get(DecisionSession, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found.")

    post_dcs = compute_dcs_score(
        payload.post_dcs_informed,
        payload.post_dcs_values,
        payload.post_dcs_support,
        payload.post_dcs_uncertainty,
    )

    session.post_leaning = payload.post_leaning
    session.post_leaning_strength = payload.post_leaning_strength
    session.post_dcs_informed = payload.post_dcs_informed
    session.post_dcs_values = payload.post_dcs_values
    session.post_dcs_support = payload.post_dcs_support
    session.post_dcs_uncertainty = payload.post_dcs_uncertainty
    session.post_dcs_score = post_dcs
    session.post_reflection = payload.post_reflection.strip()
    session.option_c_expanded_choice = payload.option_c_expanded_choice
    session.most_valuable_dimension = payload.most_valuable_dimension
    session.status = "audited"
    session.audited_at = utcnow()
    session.updated_at = utcnow()

    db.add(session)
    await db.commit()
    await db.refresh(session)

    twins = await _load_session_twins(db, session_id)
    messages = await _load_session_messages(db, session_id)
    return _session_to_detail(session, twins, messages)
