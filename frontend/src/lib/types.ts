export type DimensionKey =
  | "evaluative"
  | "affective"
  | "eudaimonic"
  | "tradeoffs_and_regrets";

export type PathKey = "A" | "B" | "C";

export type PreLeaningOption = "A" | "B" | "undecided";
export type LeaningOption = "A" | "B" | "C" | "undecided";

export type HorizonYears = 5 | 10 | 30;

export type LLMProviderType =
  | "antigravity_cli"
  | "gemini_cli"
  | "ollama"
  | "gemini"
  | "anthropic";
export type LLMProvider = LLMProviderType;
export type TTSProviderType = "f5_tts" | "elevenlabs" | "disabled";
export type AvatarModeType =
  | "liveportrait_loops"
  | "portrait_only"
  | "css_waveform";

export type SessionStatus =
  | "draft"
  | "synthesizing"
  | "ready"
  | "audited"
  | "error";

export type AvatarStatus =
  | "none"
  | "generating"
  | "portrait_ready"
  | "loops_ready"
  | "failed";

// ---------------------------------------------------------------------------
// 4D Autobiographical Future Memory Schemas
// ---------------------------------------------------------------------------

export interface MemoryDimension {
  summary: string;
  concrete_details: string[];
  signature_quote: string;
}

export interface TimelineMilestone {
  year_offset: number;
  age: number;
  headline: string;
  detail: string;
  emotional_tone: string;
}

export interface EpisodicVignette {
  title: string;
  setting: string;
  memory: string;
  dimension: DimensionKey;
}

export interface FourDimensionalMemory {
  evaluative: MemoryDimension;
  affective: MemoryDimension;
  eudaimonic: MemoryDimension;
  tradeoffs_and_regrets: MemoryDimension;
  timeline_milestones: TimelineMilestone[];
  episodic_vignettes: EpisodicVignette[];
  blind_spots: string[];
}

export interface OptionCSynthesisResult {
  domain: string;
  latent_tension: string;
  option_c_title: string;
  option_c_description: string;
  option_c_rationale: string;
}

export interface GeneratedTwinBlueprint {
  display_name: string;
  future_role: string;
  future_location: string;
  visual_context: string;
  persona_summary: string;
  speaking_style: string;
  memories: FourDimensionalMemory;
}

// ---------------------------------------------------------------------------
// Profile & Runtime Settings DTOs
// ---------------------------------------------------------------------------

export interface UserProfilePayload {
  name: string;
  age: number;
  location: string;
  current_role: string;
  life_story: string;
  core_values: string[];
  key_relationships: string;
  fears_and_constraints: string;
  aspirations: string;
  reference_voice_transcript: string;
  elevenlabs_voice_id: string;
}

export interface UserProfileResponse extends UserProfilePayload {
  id: number;
  reference_voice_url: string | null;
  reference_face_url: string | null;
  updated_at: string;
}

export interface RuntimeConfig {
  id?: number;
  llm_provider: LLMProviderType;
  antigravity_model: string;
  gemini_cli_model: string;
  ollama_base_url: string;
  ollama_model: string;
  gemini_model: string;
  anthropic_model: string;
  tts_provider: TTSProviderType;
  avatar_mode: AvatarModeType;
  elevenlabs_model_id?: string;
  elevenlabs_stability?: number;
  elevenlabs_similarity_boost?: number;
  elevenlabs_style?: number;
  elevenlabs_use_speaker_boost?: boolean;
  elevenlabs_speed?: number;
  updated_at?: string;
}

export interface RuntimeConfigPayload {
  llm_provider?: LLMProviderType;
  antigravity_model?: string;
  gemini_cli_model?: string;
  ollama_base_url?: string;
  ollama_model?: string;
  gemini_model?: string;
  anthropic_model?: string;
  tts_provider?: TTSProviderType;
  avatar_mode?: AvatarModeType;
  elevenlabs_model_id?: string;
  elevenlabs_stability?: number;
  elevenlabs_similarity_boost?: number;
  elevenlabs_style?: number;
  elevenlabs_use_speaker_boost?: boolean;
  elevenlabs_speed?: number;
}

export interface LLMDiagnostics {
  active_provider?: string;
  antigravity_cli_available?: boolean;
  antigravity_cli_path?: string | null;
  gemini_cli_available?: boolean;
  gemini_cli_path?: string | null;
  gemini_cli_bin?: string;
  ollama_reachable?: boolean;
  ollama_available?: boolean;
  ollama_models?: string[];
  ollama_base_url?: string;
  gemini_api_configured?: boolean;
  anthropic_api_configured?: boolean;
  [key: string]: unknown;
}

export interface TTSDiagnostics {
  f5_tts_mlx_available?: boolean;
  f5_tts_mlx_installed?: boolean;
  f5_tts_cli_available?: boolean;
  f5_tts_cli_installed?: boolean;
  local_f5_ready?: boolean;
  ffmpeg_available?: boolean;
  elevenlabs_configured?: boolean;
  [key: string]: unknown;
}

export interface AvatarDiagnostics {
  gemini_image_ready?: boolean;
  liveportrait_installed?: boolean;
  liveportrait_weights_ready?: boolean;
  ffmpeg_available?: boolean;
  [key: string]: unknown;
}

export interface SystemDiagnostics {
  llm: LLMDiagnostics;
  tts: TTSDiagnostics;
  avatar: AvatarDiagnostics;
}

export interface SettingsResponse {
  runtime: RuntimeConfig;
  diagnostics: SystemDiagnostics;
}

export interface HealthResponse extends SettingsResponse {
  status: string;
}

// ---------------------------------------------------------------------------
// Session, Twin, Chat, Roundtable, Audit DTOs
// ---------------------------------------------------------------------------

export interface CreateSessionPayload {
  title: string;
  context: string;
  horizon_years: HorizonYears;
  option_a_title: string;
  option_a_description: string;
  option_b_title: string;
  option_b_description: string;
  pre_leaning: PreLeaningOption;
  pre_leaning_strength: number;
  pre_dcs_informed: number;
  pre_dcs_values: number;
  pre_dcs_support: number;
  pre_dcs_uncertainty: number;
  pre_notes: string;
  custom_option_c_title?: string | null;
  custom_option_c_description?: string | null;
}

export interface PreviewOptionCPayload {
  title: string;
  context: string;
  horizon_years: HorizonYears;
  option_a_title: string;
  option_a_description: string;
  option_b_title: string;
  option_b_description: string;
}

export interface ChatSendPayload {
  message: string;
  generate_audio: boolean;
}

export interface RoundtableSendPayload {
  prompt: string;
  focus_tension: string;
  generate_audio: boolean;
}

export interface DecisionAuditPayload {
  post_leaning: LeaningOption;
  post_leaning_strength: number;
  post_dcs_informed: number;
  post_dcs_values: number;
  post_dcs_support: number;
  post_dcs_uncertainty: number;
  post_reflection: string;
  option_c_expanded_choice: boolean;
  most_valuable_dimension: DimensionKey;
}

export interface TwinResponse {
  id: string;
  session_id: string;
  path_key: PathKey | string;
  display_name: string;
  path_title: string;
  future_age: number;
  future_year: number;
  future_role: string;
  future_location: string;
  visual_context: string;
  persona_summary: string;
  speaking_style: string;
  memories: FourDimensionalMemory;
  portrait_url: string | null;
  idle_video_url: string | null;
  speaking_video_url: string | null;
  avatar_status: AvatarStatus | string;
  avatar_error: string | null;
  created_at: string;
}

export interface ChatMessageResponse {
  id: string;
  session_id: string;
  twin_id: string | null;
  channel: "direct" | "roundtable" | string;
  role: "user" | "assistant" | string;
  speaker_key: "user" | PathKey | string;
  speaker_label: string;
  content: string;
  cited_dimensions: string[];
  critique_target: string | null;
  audio_url: string | null;
  roundtable_round_id: string | null;
  created_at: string;
}

export interface SessionSummaryResponse {
  id: string;
  title: string;
  domain: string;
  horizon_years: number;
  option_a_title: string;
  option_b_title: string;
  option_c_title: string;
  status: SessionStatus | string;
  pre_leaning: string;
  pre_dcs_score: number;
  post_leaning: string | null;
  post_dcs_score: number | null;
  dcs_delta: number | null;
  option_c_expanded_choice: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface SessionDetailResponse {
  id: string;
  title: string;
  context: string;
  domain: string;
  horizon_years: number;
  option_a_title: string;
  option_a_description: string;
  option_b_title: string;
  option_b_description: string;
  latent_tension: string;
  option_c_title: string;
  option_c_description: string;
  option_c_rationale: string;
  status: SessionStatus | string;
  error_message: string | null;
  pre_leaning: string;
  pre_leaning_strength: number;
  pre_dcs_informed: number;
  pre_dcs_values: number;
  pre_dcs_support: number;
  pre_dcs_uncertainty: number;
  pre_dcs_score: number;
  pre_notes: string;
  post_leaning: string | null;
  post_leaning_strength: number | null;
  post_dcs_informed: number | null;
  post_dcs_values: number | null;
  post_dcs_support: number | null;
  post_dcs_uncertainty: number | null;
  post_dcs_score: number | null;
  dcs_delta: number | null;
  post_reflection: string | null;
  option_c_expanded_choice: boolean | null;
  most_valuable_dimension: string | null;
  audited_at: string | null;
  created_at: string;
  updated_at: string;
  twins: TwinResponse[];
  messages: ChatMessageResponse[];
}

// ---------------------------------------------------------------------------
// SSE Event Payloads
// ---------------------------------------------------------------------------

export interface SessionStreamStatusEvent {
  step?: string;
  stage?: string;
  message?: string;
  detail?: string;
  progress?: number;
  session_id?: string;
}

export interface ChatTokenEvent {
  delta: string;
}

export interface AudioReadyEvent {
  message_id: string;
  audio_url: string;
}

export interface AudioErrorEvent {
  message_id?: string;
  detail?: string;
  error?: string;
}

export interface TwinThinkingEvent {
  twin_id?: string;
  path_key?: string;
  speaker_key?: string;
  display_name?: string;
  speaker_label?: string;
  order?: string[];
  round_id?: string;
}

export interface StreamErrorEvent {
  detail?: string;
  error?: string;
  message?: string;
}

// ---------------------------------------------------------------------------
// Voice Lab & ElevenLabs Instant Cloning DTOs
// ---------------------------------------------------------------------------

export interface ElevenLabsVoice {
  voice_id: string;
  name: string;
  category: string;
  description: string;
  labels: Record<string, string>;
  preview_url: string | null;
}

export interface ElevenLabsSubscription {
  tier: string;
  character_count: number;
  character_limit: number;
  remaining_characters: number;
  next_character_count_reset_unix?: number | null;
}

export interface ElevenLabsVoicesResponse {
  configured: boolean;
  voices: ElevenLabsVoice[];
  subscription: ElevenLabsSubscription | null;
  error?: string | null;
}

export interface ElevenLabsCloneResponse {
  voice_id: string;
  name: string;
  set_as_active: boolean;
  requires_verification?: boolean;
}

export interface ElevenLabsDeleteVoiceResponse {
  deleted: boolean;
  voice_id: string;
}

export interface VoiceLabPreviewPayload {
  text: string;
  provider: "elevenlabs" | "f5_tts";
  voice_id: string;
  model_id: string;
  stability: number;
  similarity_boost: number;
  style: number;
  use_speaker_boost: boolean;
  speed: number;
  ref_text?: string | null;
}

export interface VoiceLabPreviewResponse {
  preview_id: string;
  audio_url: string;
  provider: string;
  model_id: string;
  voice_id: string;
  characters: number;
  estimated_credits: number;
}

// ---------------------------------------------------------------------------
// Life Story Interview & Assimilation DTOs (Gemini 4 Neon)
// ---------------------------------------------------------------------------

export interface InterviewChapter {
  key: string;
  title: string;
  goal: number;
  questions: string[];
}

export interface InterviewMessage {
  chapter: string;
  role: "user" | "assistant";
  content: string;
}

export interface InterviewTurnPayload {
  deeper?: boolean;
  messages: InterviewMessage[];
}

export interface InterviewTurnResponse {
  chapter: string;
  chapters: InterviewChapter[];
  assistant_message: string;
  covered_topics: string[];
  ready_to_assimilate: boolean;
  model_used: string;
}

export interface InterviewAssimilatePayload {
  messages: InterviewMessage[];
  save_immediately?: boolean;
}

export interface InterviewAssimilateResponse {
  style_notes: string;
  profile: UserProfileResponse;
  synthesis_summary: string;
  model_used: string;
}
