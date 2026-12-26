from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, Field as PydanticField
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex[:12]


# ---------------------------------------------------------------------------
# 4D Autobiographical Future Memory Schemas (Structured JSON)
# ---------------------------------------------------------------------------


class MemoryDimension(BaseModel):
    summary: str = PydanticField(
        description="Grounded 2-3 sentence synthesis of this dimension from the future self's lived perspective."
    )
    concrete_details: list[str] = PydanticField(
        default_factory=list,
        description="3-5 specific, non-generic autobiographical facts, habits, or turning points.",
    )
    signature_quote: str = PydanticField(
        default="",
        description="One candid first-person sentence capturing the emotional or reflective core of this dimension.",
    )


class TimelineMilestone(BaseModel):
    year_offset: int = PydanticField(description="Years after the decision (e.g. 1, 3, 5, 10).")
    age: int = PydanticField(description="Future self's age at this milestone.")
    headline: str
    detail: str
    emotional_tone: str = PydanticField(default="reflective")


class EpisodicVignette(BaseModel):
    title: str
    setting: str = PydanticField(description="Specific place, time of day, sensory anchor.")
    memory: str = PydanticField(description="First-person episodic memory snapshot.")
    dimension: Literal["evaluative", "affective", "eudaimonic", "tradeoffs_and_regrets"]


class FourDimensionalMemory(BaseModel):
    evaluative: MemoryDimension
    affective: MemoryDimension
    eudaimonic: MemoryDimension
    tradeoffs_and_regrets: MemoryDimension
    timeline_milestones: list[TimelineMilestone] = PydanticField(default_factory=list)
    episodic_vignettes: list[EpisodicVignette] = PydanticField(default_factory=list)
    blind_spots: list[str] = PydanticField(
        default_factory=list,
        description="2-4 self-acknowledged cognitive biases or blind spots this future self carries.",
    )


class OptionCSynthesisResult(BaseModel):
    domain: str = PydanticField(
        description="Decision domain (career, education, relocation, entrepreneurship, relationship, creative, lifestyle, other)."
    )
    latent_tension: str = PydanticField(
        description="The deeper value tension underneath Option A vs. Option B inferred from the user's Life Story."
    )
    option_c_title: str = PydanticField(
        description="Concise, evocative title for the novel third trajectory (not a 50/50 compromise)."
    )
    option_c_description: str = PydanticField(
        description="Concrete 2-4 sentence description of how Option C works in practice."
    )
    option_c_rationale: str = PydanticField(
        description="Why this path reframes or transcends the A/B false dichotomy while introducing its own distinct risks."
    )


class GeneratedTwinBlueprint(BaseModel):
    display_name: str
    future_role: str
    future_location: str
    visual_context: str = PydanticField(
        description="Concrete portrait wardrobe, lighting, and background setting reflecting this life path."
    )
    persona_summary: str
    speaking_style: str
    memories: FourDimensionalMemory


# ---------------------------------------------------------------------------
# SQLModel Database Tables
# ---------------------------------------------------------------------------


class UserProfile(SQLModel, table=True):
    __tablename__ = "user_profiles"

    id: int = Field(default=1, primary_key=True)
    name: str = Field(default="")
    age: int = Field(default=28)
    location: str = Field(default="")
    current_role: str = Field(default="")
    life_story: str = Field(default="")
    core_values_json: str = Field(default="[]")
    key_relationships: str = Field(default="")
    fears_and_constraints: str = Field(default="")
    aspirations: str = Field(default="")
    reference_voice_path: str | None = Field(default=None)
    reference_voice_transcript: str = Field(default="")
    elevenlabs_voice_id: str = Field(default="")
    reference_face_path: str | None = Field(default=None)
    updated_at: datetime = Field(default_factory=utcnow)

    @property
    def core_values(self) -> list[str]:
        try:
            parsed = json.loads(self.core_values_json or "[]")
            return [str(v) for v in parsed if str(v).strip()]
        except json.JSONDecodeError:
            return []


class WritingStyle(SQLModel, table=True):
    __tablename__ = "writing_style"

    id: int = Field(default=1, primary_key=True)
    enabled: bool = True
    notes: str = ""
    examples: str = ""


class AppRuntimeConfig(SQLModel, table=True):
    __tablename__ = "app_runtime_config"

    id: int = Field(default=1, primary_key=True)
    llm_provider: str = Field(default="antigravity_cli")
    antigravity_model: str = Field(default="gemini-helium")
    gemini_cli_model: str = Field(default="")
    ollama_base_url: str = Field(default="http://127.0.0.1:11434")
    ollama_model: str = Field(default="gemma3:12b")
    gemini_model: str = Field(default="gemini-2.5-flash")
    anthropic_model: str = Field(default="claude-sonnet-4-5")
    tts_provider: str = Field(default="f5_tts")
    elevenlabs_model_id: str = Field(default="eleven_flash_v2_5")
    elevenlabs_stability: float = Field(default=0.40)
    elevenlabs_similarity_boost: float = Field(default=0.85)
    elevenlabs_style: float = Field(default=0.0)
    elevenlabs_use_speaker_boost: bool = Field(default=True)
    elevenlabs_speed: float = Field(default=1.0)
    avatar_mode: str = Field(default="liveportrait_loops")
    updated_at: datetime = Field(default_factory=utcnow)


class DecisionSession(SQLModel, table=True):
    __tablename__ = "decision_sessions"

    id: str = Field(default_factory=new_id, primary_key=True)
    title: str
    context: str = Field(default="")
    domain: str = Field(default="other")
    horizon_years: int = Field(default=10)

    option_a_title: str
    option_a_description: str = Field(default="")
    option_b_title: str
    option_b_description: str = Field(default="")

    latent_tension: str = Field(default="")
    option_c_title: str = Field(default="")
    option_c_description: str = Field(default="")
    option_c_rationale: str = Field(default="")

    status: str = Field(default="draft")  # draft | synthesizing | ready | audited | error
    error_message: str | None = Field(default=None)

    # Pre-session baseline audit (O'Connor Decisional Conflict Scale inspired 4-item brief)
    pre_leaning: str = Field(default="undecided")  # A | B | C | undecided
    pre_leaning_strength: int = Field(default=50)
    pre_dcs_informed: int = Field(default=3)
    pre_dcs_values: int = Field(default=3)
    pre_dcs_support: int = Field(default=3)
    pre_dcs_uncertainty: int = Field(default=2)
    pre_dcs_score: float = Field(default=50.0)
    pre_notes: str = Field(default="")

    # Post-session audit
    post_leaning: str | None = Field(default=None)
    post_leaning_strength: int | None = Field(default=None)
    post_dcs_informed: int | None = Field(default=None)
    post_dcs_values: int | None = Field(default=None)
    post_dcs_support: int | None = Field(default=None)
    post_dcs_uncertainty: int | None = Field(default=None)
    post_dcs_score: float | None = Field(default=None)
    post_reflection: str | None = Field(default=None)
    option_c_expanded_choice: bool | None = Field(default=None)
    most_valuable_dimension: str | None = Field(default=None)
    audited_at: datetime | None = Field(default=None)

    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class FutureTwin(SQLModel, table=True):
    __tablename__ = "future_twins"

    id: str = Field(default_factory=new_id, primary_key=True)
    session_id: str = Field(index=True, foreign_key="decision_sessions.id")
    path_key: str = Field(index=True)  # A | B | C
    display_name: str
    path_title: str
    future_age: int
    future_year: int
    future_role: str = Field(default="")
    future_location: str = Field(default="")
    visual_context: str = Field(default="")
    persona_summary: str = Field(default="")
    speaking_style: str = Field(default="")
    memories_json: str = Field(default="{}")

    portrait_path: str | None = Field(default=None)
    idle_video_path: str | None = Field(default=None)
    speaking_video_path: str | None = Field(default=None)
    avatar_status: str = Field(default="none")  # none | generating | portrait_ready | loops_ready | failed
    avatar_error: str | None = Field(default=None)

    created_at: datetime = Field(default_factory=utcnow)


class ChatMessage(SQLModel, table=True):
    __tablename__ = "chat_messages"

    id: str = Field(default_factory=new_id, primary_key=True)
    session_id: str = Field(index=True, foreign_key="decision_sessions.id")
    twin_id: str | None = Field(default=None, index=True, foreign_key="future_twins.id")
    channel: str = Field(default="direct", index=True)  # direct | roundtable
    role: str = Field(default="user")  # user | assistant
    speaker_key: str = Field(default="user")  # user | A | B | C
    speaker_label: str = Field(default="You")
    content: str
    cited_dimensions_json: str = Field(default="[]")
    critique_target: str | None = Field(default=None)
    audio_path: str | None = Field(default=None)
    roundtable_round_id: str | None = Field(default=None, index=True)
    created_at: datetime = Field(default_factory=utcnow)


# ---------------------------------------------------------------------------
# Helpers & API Request/Response DTOs
# ---------------------------------------------------------------------------


def compute_dcs_score(informed: int, values: int, support: int, uncertainty: int) -> float:
    """
    Compute 0-100 Decisional Conflict Scale score from four 1-5 clarity/readiness ratings
    (1 = strongly disagree / low clarity, 5 = strongly agree / high clarity).
    Higher DCS score = higher decisional conflict (0 = no conflict, 100 = extreme conflict).
    """
    clamped = [max(1, min(5, v)) for v in (informed, values, support, uncertainty)]
    conflict_points = [5 - v for v in clamped]  # 0 (best clarity) .. 4 (worst conflict)
    return round((sum(conflict_points) / 16.0) * 100.0, 1)


class UserProfilePayload(BaseModel):
    name: str = ""
    age: int = PydanticField(default=28, ge=16, le=95)
    location: str = ""
    current_role: str = ""
    life_story: str = ""
    core_values: list[str] = PydanticField(default_factory=list)
    key_relationships: str = ""
    fears_and_constraints: str = ""
    aspirations: str = ""
    reference_voice_transcript: str = ""
    elevenlabs_voice_id: str = ""


class UserProfileResponse(UserProfilePayload):
    id: int
    reference_voice_url: str | None = None
    reference_face_url: str | None = None
    updated_at: datetime


class WritingStylePayload(BaseModel):
    enabled: bool
    notes: str = PydanticField(max_length=1000)
    examples: str = PydanticField(max_length=4000)


class FutureChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = PydanticField(min_length=1, max_length=8000, pattern=r"\S")


class FutureChatPayload(BaseModel):
    years: Literal[1, 5, 10, 20, 30] = 10
    use_profile: bool = True
    rhythm: str = PydanticField(default="", max_length=1000)
    starter: bool = False
    rephrase: str = PydanticField(default="", max_length=8000)
    messages: list[FutureChatMessage] = PydanticField(min_length=1, max_length=31)


class InterviewMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = PydanticField(min_length=1, max_length=12000, pattern=r"\S")
    chapter: str = PydanticField(default="", max_length=32)


class InterviewChapter(BaseModel):
    key: str
    title: str
    goal: int
    questions: list[str]


class InterviewTurnPayload(BaseModel):
    deeper: bool = False
    messages: list[InterviewMessage] = PydanticField(default_factory=list)


class InterviewTurnLLMOutput(BaseModel):
    assistant_message: str
    covered_topics: list[str] = PydanticField(default_factory=list)
    ready_to_assimilate: bool = False


class InterviewTurnResponse(InterviewTurnLLMOutput):
    chapter: str
    chapters: list[InterviewChapter]
    model_used: str


class InterviewAssimilatePayload(BaseModel):
    messages: list[InterviewMessage] = PydanticField(min_length=1)
    save_immediately: bool = False


class InterviewAssimilateLLMOutput(BaseModel):
    name: str = ""
    age: int = PydanticField(default=28, ge=16, le=95)
    location: str = ""
    current_role: str = ""
    life_story: str = ""
    core_values: list[str] = PydanticField(default_factory=list)
    key_relationships: str = ""
    fears_and_constraints: str = ""
    aspirations: str = ""
    synthesis_summary: str = ""
    style_notes: str = ""


class InterviewSavePayload(BaseModel):
    profile: UserProfilePayload
    based_on: datetime
    style_notes: str = PydanticField(default="", max_length=400)


class InterviewAssimilateResponse(BaseModel):
    style_notes: str = ""
    profile: UserProfileResponse
    synthesis_summary: str
    model_used: str


class RuntimeConfigPayload(BaseModel):
    llm_provider: Literal["antigravity_cli", "gemini_cli", "ollama", "gemini", "anthropic"] | None = None
    antigravity_model: str | None = None
    gemini_cli_model: str | None = None
    ollama_base_url: str | None = None
    ollama_model: str | None = None
    gemini_model: str | None = None
    anthropic_model: str | None = None
    tts_provider: Literal["f5_tts", "elevenlabs", "disabled"] | None = None
    elevenlabs_model_id: str | None = None
    elevenlabs_stability: float | None = PydanticField(default=None, ge=0.0, le=1.0)
    elevenlabs_similarity_boost: float | None = PydanticField(default=None, ge=0.0, le=1.0)
    elevenlabs_style: float | None = PydanticField(default=None, ge=0.0, le=1.0)
    elevenlabs_use_speaker_boost: bool | None = None
    elevenlabs_speed: float | None = PydanticField(default=None, ge=0.7, le=1.2)
    avatar_mode: Literal["css_waveform", "portrait_only", "liveportrait_loops"] | None = None


class VoiceLabPreviewPayload(BaseModel):
    text: str = PydanticField(min_length=1, max_length=2500)
    provider: Literal["elevenlabs", "f5_tts"] = "elevenlabs"
    voice_id: str = ""
    model_id: str = "eleven_flash_v2_5"
    stability: float = PydanticField(default=0.40, ge=0.0, le=1.0)
    similarity_boost: float = PydanticField(default=0.85, ge=0.0, le=1.0)
    style: float = PydanticField(default=0.0, ge=0.0, le=1.0)
    use_speaker_boost: bool = True
    speed: float = PydanticField(default=1.0, ge=0.7, le=1.2)
    ref_text: str | None = None


class CreateSessionPayload(BaseModel):
    title: str = PydanticField(min_length=3, max_length=200)
    context: str = PydanticField(default="", max_length=6000)
    horizon_years: Literal[5, 10, 30] = 10
    option_a_title: str = PydanticField(min_length=2, max_length=160)
    option_a_description: str = PydanticField(default="", max_length=3000)
    option_b_title: str = PydanticField(min_length=2, max_length=160)
    option_b_description: str = PydanticField(default="", max_length=3000)
    pre_leaning: Literal["A", "B", "undecided"] = "undecided"
    pre_leaning_strength: int = PydanticField(default=50, ge=0, le=100)
    pre_dcs_informed: int = PydanticField(default=3, ge=1, le=5)
    pre_dcs_values: int = PydanticField(default=3, ge=1, le=5)
    pre_dcs_support: int = PydanticField(default=3, ge=1, le=5)
    pre_dcs_uncertainty: int = PydanticField(default=2, ge=1, le=5)
    pre_notes: str = PydanticField(default="", max_length=3000)
    custom_option_c_title: str | None = None
    custom_option_c_description: str | None = None


class PreviewOptionCPayload(BaseModel):
    title: str
    context: str = ""
    horizon_years: Literal[5, 10, 30] = 10
    option_a_title: str
    option_a_description: str = ""
    option_b_title: str
    option_b_description: str = ""


class ChatSendPayload(BaseModel):
    message: str = PydanticField(min_length=1, max_length=4000)
    generate_audio: bool = True


class RoundtableSendPayload(BaseModel):
    prompt: str = PydanticField(min_length=1, max_length=4000)
    focus_tension: str = ""
    generate_audio: bool = False


class DecisionAuditPayload(BaseModel):
    post_leaning: Literal["A", "B", "C", "undecided"]
    post_leaning_strength: int = PydanticField(ge=0, le=100)
    post_dcs_informed: int = PydanticField(ge=1, le=5)
    post_dcs_values: int = PydanticField(ge=1, le=5)
    post_dcs_support: int = PydanticField(ge=1, le=5)
    post_dcs_uncertainty: int = PydanticField(ge=1, le=5)
    post_reflection: str = PydanticField(default="", max_length=5000)
    option_c_expanded_choice: bool = False
    most_valuable_dimension: Literal[
        "evaluative", "affective", "eudaimonic", "tradeoffs_and_regrets"
    ] = "evaluative"


class TwinResponse(BaseModel):
    id: str
    session_id: str
    path_key: str
    display_name: str
    path_title: str
    future_age: int
    future_year: int
    future_role: str
    future_location: str
    visual_context: str
    persona_summary: str
    speaking_style: str
    memories: FourDimensionalMemory
    portrait_url: str | None = None
    idle_video_url: str | None = None
    speaking_video_url: str | None = None
    avatar_status: str
    avatar_error: str | None = None
    created_at: datetime


class ChatMessageResponse(BaseModel):
    id: str
    session_id: str
    twin_id: str | None
    channel: str
    role: str
    speaker_key: str
    speaker_label: str
    content: str
    cited_dimensions: list[str] = PydanticField(default_factory=list)
    critique_target: str | None = None
    audio_url: str | None = None
    roundtable_round_id: str | None = None
    created_at: datetime


class SessionSummaryResponse(BaseModel):
    id: str
    title: str
    domain: str
    horizon_years: int
    option_a_title: str
    option_b_title: str
    option_c_title: str
    status: str
    pre_leaning: str
    pre_dcs_score: float
    post_leaning: str | None = None
    post_dcs_score: float | None = None
    dcs_delta: float | None = None
    option_c_expanded_choice: bool | None = None
    created_at: datetime
    updated_at: datetime


class SessionDetailResponse(BaseModel):
    id: str
    title: str
    context: str
    domain: str
    horizon_years: int
    option_a_title: str
    option_a_description: str
    option_b_title: str
    option_b_description: str
    latent_tension: str
    option_c_title: str
    option_c_description: str
    option_c_rationale: str
    status: str
    error_message: str | None = None
    pre_leaning: str
    pre_leaning_strength: int
    pre_dcs_informed: int
    pre_dcs_values: int
    pre_dcs_support: int
    pre_dcs_uncertainty: int
    pre_dcs_score: float
    pre_notes: str
    post_leaning: str | None = None
    post_leaning_strength: int | None = None
    post_dcs_informed: int | None = None
    post_dcs_values: int | None = None
    post_dcs_support: int | None = None
    post_dcs_uncertainty: int | None = None
    post_dcs_score: float | None = None
    dcs_delta: float | None = None
    post_reflection: str | None = None
    option_c_expanded_choice: bool | None = None
    most_valuable_dimension: str | None = None
    audited_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    twins: list[TwinResponse] = PydanticField(default_factory=list)
    messages: list[ChatMessageResponse] = PydanticField(default_factory=list)
