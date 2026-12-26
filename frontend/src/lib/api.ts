import type { WritingStyle } from "./writing-style";
import type {
  AudioErrorEvent,
  AudioReadyEvent,
  ChatMessageResponse,
  ChatSendPayload,
  ChatTokenEvent,
  CreateSessionPayload,
  DecisionAuditPayload,
  ElevenLabsCloneResponse,
  ElevenLabsDeleteVoiceResponse,
  ElevenLabsVoicesResponse,
  HealthResponse,
  InterviewAssimilatePayload,
  InterviewAssimilateResponse,
  InterviewTurnPayload,
  InterviewTurnResponse,
  OptionCSynthesisResult,
  PreviewOptionCPayload,
  RoundtableSendPayload,
  RuntimeConfigPayload,
  SessionDetailResponse,
  SessionStreamStatusEvent,
  SessionSummaryResponse,
  SettingsResponse,
  StreamErrorEvent,
  TwinResponse,
  TwinThinkingEvent,
  UserProfilePayload,
  UserProfileResponse,
  VoiceLabPreviewPayload,
  VoiceLabPreviewResponse,
} from "./types";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

export function mediaUrl(
  path: string | null | undefined,
  cacheBust?: string | number
): string | null {
  if (!path) return null;
  let fullUrl: string;
  if (
    path.startsWith("http://") ||
    path.startsWith("https://") ||
    path.startsWith("blob:") ||
    path.startsWith("data:")
  ) {
    fullUrl = path;
  } else {
    const normalized = path.startsWith("/") ? path : `/${path}`;
    fullUrl = `${API_BASE_URL}${normalized}`;
  }
  if (cacheBust !== undefined && cacheBust !== "") {
    const sep = fullUrl.includes("?") ? "&" : "?";
    return `${fullUrl}${sep}v=${encodeURIComponent(String(cacheBust))}`;
  }
  return fullUrl;
}

export class ApiError extends Error {
  status: number;
  detail: string;

  constructor(status: number, detail: string) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
  }
}

async function parseErrorDetail(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === "string") return data.detail;
    if (Array.isArray(data?.detail)) {
      return data.detail
        .map((item: { msg?: string; loc?: string[] }) =>
          item?.loc ? `${item.loc.join(".")}: ${item.msg}` : item?.msg
        )
        .filter(Boolean)
        .join("; ");
    }
    if (typeof data?.message === "string") return data.message;
    if (typeof data?.error === "string") return data.error;
  } catch {
    try {
      const text = await res.text();
      if (text.trim()) return text.trim().slice(0, 300);
    } catch {
      // ignore
    }
  }
  return `Request failed with status ${res.status}`;
}

async function apiFetch<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const url = `${API_BASE_URL}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        ...(init.body instanceof FormData
          ? {}
          : { "Content-Type": "application/json" }),
        ...(init.headers || {}),
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      0,
      `Cannot reach backend at ${API_BASE_URL}. Make sure the FastAPI server is running.`
    );
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    throw new ApiError(res.status, detail);
  }

  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Generic Fetch ReadableStream SSE Client
// ---------------------------------------------------------------------------

export async function streamSSE(
  path: string,
  body: unknown,
  onEvent: (eventName: string, data: unknown) => void,
  signal?: AbortSignal
): Promise<void> {
  const url = `${API_BASE_URL}${path}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new ApiError(
      0,
      `Cannot reach backend stream at ${API_BASE_URL}. Make sure FastAPI is running.`
    );
  }

  if (!res.ok) {
    const detail = await parseErrorDetail(res);
    throw new ApiError(res.status, detail);
  }

  if (!res.body) {
    throw new ApiError(500, "Server did not return a readable event stream.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  const dispatchBlock = (rawBlock: string) => {
    const trimmed = rawBlock.trim();
    if (!trimmed) return;

    let eventName = "message";
    const dataLines: string[] = [];

    for (const line of rawBlock.split(/\r?\n/)) {
      if (line.startsWith(":") || !line.trim()) continue;
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        const val = line.slice(5);
        dataLines.push(val.startsWith(" ") ? val.slice(1) : val);
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    let parsed: unknown = rawData;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      // Keep raw string if not JSON
    }
    onEvent(eventName, parsed);
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      // SSE blocks are separated by double newline (\n\n or \r\n\r\n)
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? "";
      for (const block of parts) {
        dispatchBlock(block);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      dispatchBlock(buffer);
    }
  } finally {
    reader.releaseLock();
  }
}

// ---------------------------------------------------------------------------
// Health & Settings
// ---------------------------------------------------------------------------

export function getHealth(): Promise<HealthResponse> {
  return apiFetch<HealthResponse>("/api/health");
}

export function getSettings(): Promise<SettingsResponse> {
  return apiFetch<SettingsResponse>("/api/settings");
}

export function updateSettings(
  payload: RuntimeConfigPayload
): Promise<SettingsResponse> {
  return apiFetch<SettingsResponse>("/api/settings", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Profile & Reference Media
// ---------------------------------------------------------------------------

export function getProfile(): Promise<UserProfileResponse> {
  return apiFetch<UserProfileResponse>("/api/profile");
}

export function updateProfile(
  payload: UserProfilePayload
): Promise<UserProfileResponse> {
  return apiFetch<UserProfileResponse>("/api/profile", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function uploadReferenceVoice(
  file: Blob,
  transcript?: string,
  filename = "reference_voice.wav"
): Promise<UserProfileResponse> {
  const form = new FormData();
  form.append("file", file, filename);
  if (transcript !== undefined) {
    form.append("transcript", transcript);
  }
  return apiFetch<UserProfileResponse>("/api/profile/voice", {
    method: "POST",
    body: form,
  });
}

export function uploadReferenceFace(
  file: File
): Promise<UserProfileResponse> {
  const form = new FormData();
  form.append("file", file, file.name);
  return apiFetch<UserProfileResponse>("/api/profile/face", {
    method: "POST",
    body: form,
  });
}

// ---------------------------------------------------------------------------
// Sessions & Option C Preview
// ---------------------------------------------------------------------------

export function listSessions(): Promise<SessionSummaryResponse[]> {
  return apiFetch<SessionSummaryResponse[]>("/api/sessions");
}

export function previewOptionC(
  payload: PreviewOptionCPayload
): Promise<OptionCSynthesisResult> {
  return apiFetch<OptionCSynthesisResult>("/api/sessions/preview-option-c", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createSession(
  payload: CreateSessionPayload
): Promise<SessionDetailResponse> {
  return apiFetch<SessionDetailResponse>("/api/sessions", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export interface CreateSessionStreamHandlers {
  onStatus?: (event: SessionStreamStatusEvent) => void;
  onOptionC?: (result: OptionCSynthesisResult) => void;
  onTwinReady?: (twin: TwinResponse) => void;
  onComplete?: (session: SessionDetailResponse) => void;
  onError?: (error: string) => void;
}

export function createSessionStream(
  payload: CreateSessionPayload,
  handlers: CreateSessionStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  return streamSSE(
    "/api/sessions/stream",
    payload,
    (eventName, data) => {
      switch (eventName) {
        case "status":
          handlers.onStatus?.((data || {}) as SessionStreamStatusEvent);
          break;
        case "option_c":
          handlers.onOptionC?.(data as OptionCSynthesisResult);
          break;
        case "twin_ready":
          handlers.onTwinReady?.(data as TwinResponse);
          break;
        case "complete":
          handlers.onComplete?.(data as SessionDetailResponse);
          break;
        case "error": {
          const err = data as StreamErrorEvent;
          handlers.onError?.(
            err?.detail || err?.error || err?.message || "Synthesis failed."
          );
          break;
        }
      }
    },
    signal
  );
}

export function getSession(sessionId: string): Promise<SessionDetailResponse> {
  return apiFetch<SessionDetailResponse>(`/api/sessions/${sessionId}`);
}

export function deleteSession(
  sessionId: string
): Promise<{ deleted: boolean }> {
  return apiFetch<{ deleted: boolean }>(`/api/sessions/${sessionId}`, {
    method: "DELETE",
  });
}

export function regenerateSession(
  sessionId: string
): Promise<SessionDetailResponse> {
  return apiFetch<SessionDetailResponse>(
    `/api/sessions/${sessionId}/regenerate`,
    { method: "POST" }
  );
}

// ---------------------------------------------------------------------------
// Twin Avatar, Probes, 1-on-1 Chat, TTS, Roundtable & Audit
// ---------------------------------------------------------------------------

export function regenerateTwinAvatar(
  sessionId: string,
  twinId: string
): Promise<TwinResponse> {
  return apiFetch<TwinResponse>(
    `/api/sessions/${sessionId}/twins/${twinId}/avatar`,
    { method: "POST" }
  );
}

export function getTwinProbes(
  sessionId: string,
  twinId: string
): Promise<{ probes: string[] }> {
  return apiFetch<{ probes: string[] }>(
    `/api/sessions/${sessionId}/twins/${twinId}/probes`
  );
}

export interface DirectChatStreamHandlers {
  onUserMessage?: (message: ChatMessageResponse) => void;
  onToken?: (delta: string) => void;
  onMessageComplete?: (message: ChatMessageResponse) => void;
  onAudioReady?: (event: AudioReadyEvent) => void;
  onAudioError?: (event: AudioErrorEvent) => void;
  onDone?: () => void;
  onError?: (error: string) => void;
}

export function streamTwinChat(
  sessionId: string,
  twinId: string,
  payload: ChatSendPayload,
  handlers: DirectChatStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  return streamSSE(
    `/api/sessions/${sessionId}/twins/${twinId}/chat/stream`,
    payload,
    (eventName, data) => {
      switch (eventName) {
        case "user_message":
          handlers.onUserMessage?.(data as ChatMessageResponse);
          break;
        case "token": {
          const tok = data as ChatTokenEvent;
          if (typeof tok?.delta === "string") {
            handlers.onToken?.(tok.delta);
          }
          break;
        }
        case "message_complete":
          handlers.onMessageComplete?.(data as ChatMessageResponse);
          break;
        case "audio_ready":
          handlers.onAudioReady?.(data as AudioReadyEvent);
          break;
        case "audio_error":
          handlers.onAudioError?.((data || {}) as AudioErrorEvent);
          break;
        case "done":
          handlers.onDone?.();
          break;
        case "error": {
          const err = data as StreamErrorEvent;
          handlers.onError?.(
            err?.detail || err?.error || err?.message || "Chat stream failed."
          );
          break;
        }
      }
    },
    signal
  );
}

export function synthesizeMessageTTS(
  sessionId: string,
  messageId: string
): Promise<AudioReadyEvent> {
  return apiFetch<AudioReadyEvent>(
    `/api/sessions/${sessionId}/messages/${messageId}/tts`,
    { method: "POST" }
  );
}

export interface RoundtableStreamHandlers {
  onUserMessage?: (message: ChatMessageResponse) => void;
  onTwinThinking?: (event: TwinThinkingEvent) => void;
  onTwinMessage?: (message: ChatMessageResponse) => void;
  onDone?: (payload: { round_id?: string }) => void;
  onError?: (error: string) => void;
}

export function streamRoundtable(
  sessionId: string,
  payload: RoundtableSendPayload,
  handlers: RoundtableStreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  return streamSSE(
    `/api/sessions/${sessionId}/roundtable/stream`,
    payload,
    (eventName, data) => {
      switch (eventName) {
        case "user_message":
          handlers.onUserMessage?.(data as ChatMessageResponse);
          break;
        case "twin_thinking":
          handlers.onTwinThinking?.((data || {}) as TwinThinkingEvent);
          break;
        case "twin_message":
          handlers.onTwinMessage?.(data as ChatMessageResponse);
          break;
        case "done":
          handlers.onDone?.((data || {}) as { round_id?: string });
          break;
        case "error": {
          const err = data as StreamErrorEvent;
          handlers.onError?.(
            err?.detail ||
              err?.error ||
              err?.message ||
              "Roundtable stream failed."
          );
          break;
        }
      }
    },
    signal
  );
}

export function submitDecisionAudit(
  sessionId: string,
  payload: DecisionAuditPayload
): Promise<SessionDetailResponse> {
  return apiFetch<SessionDetailResponse>(`/api/sessions/${sessionId}/audit`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Voice Lab (ElevenLabs Instant Voice Cloning & TTS Preview)
// ---------------------------------------------------------------------------

export function getElevenLabsVoices(): Promise<ElevenLabsVoicesResponse> {
  return apiFetch<ElevenLabsVoicesResponse>("/api/voice-lab/elevenlabs/voices");
}

export interface CloneElevenLabsVoiceParams {
  files: Array<{ blob: Blob; filename: string }>;
  name: string;
  description?: string;
  accent?: string;
  remove_background_noise?: boolean;
  set_as_active?: boolean;
}

export function cloneElevenLabsVoice(
  params: CloneElevenLabsVoiceParams
): Promise<ElevenLabsCloneResponse> {
  const form = new FormData();
  for (const item of params.files) {
    form.append("files", item.blob, item.filename);
  }
  form.append("name", params.name);
  form.append("description", params.description ?? "");
  form.append("accent", params.accent ?? "");
  form.append(
    "remove_background_noise",
    params.remove_background_noise ? "true" : "false"
  );
  form.append("set_as_active", params.set_as_active === false ? "false" : "true");

  return apiFetch<ElevenLabsCloneResponse>("/api/voice-lab/elevenlabs/clone", {
    method: "POST",
    body: form,
  });
}

export function deleteElevenLabsVoice(
  voiceId: string
): Promise<ElevenLabsDeleteVoiceResponse> {
  return apiFetch<ElevenLabsDeleteVoiceResponse>(
    `/api/voice-lab/elevenlabs/voices/${encodeURIComponent(voiceId)}`,
    { method: "DELETE" }
  );
}

export function previewVoiceLabTTS(
  payload: VoiceLabPreviewPayload
): Promise<VoiceLabPreviewResponse> {
  return apiFetch<VoiceLabPreviewResponse>("/api/voice-lab/preview-tts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Life story interview and review
// ---------------------------------------------------------------------------

export function postProfileInterviewTurn(
  payload: InterviewTurnPayload,
  signal?: AbortSignal
): Promise<InterviewTurnResponse> {
  return apiFetch<InterviewTurnResponse>("/api/profile/interview/turn", {
    signal,
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function postProfileInterviewAssimilate(
  payload: InterviewAssimilatePayload,
  signal?: AbortSignal
): Promise<InterviewAssimilateResponse> {
  return apiFetch<InterviewAssimilateResponse>(
    "/api/profile/interview/assimilate",
    {
      signal,
      method: "POST",
      body: JSON.stringify({
        messages: payload.messages,
        save_immediately: payload.save_immediately ?? false,
      }),
    }
  );
}

export function getWritingStyle() {
  return apiFetch<WritingStyle>("/api/future-chat/style");
}

export function saveWritingStyle(style: WritingStyle) {
  return apiFetch<WritingStyle>("/api/future-chat/style", {
    method: "PUT",
    body: JSON.stringify(style),
  });
}

export function saveReviewedStory(profile: UserProfileResponse, styleNotes: string) {
  return apiFetch<UserProfileResponse>("/api/profile/interview/save", {
    method: "POST",
    body: JSON.stringify({ profile, based_on: profile.updated_at, style_notes: styleNotes }),
  });
}
