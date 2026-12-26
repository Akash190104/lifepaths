"use client";

import * as React from "react";
import {
  Send,
  Swords,
  Loader2,
  Volume2,
  Square,
  AlertCircle,
  Scale,
  ArrowRight,
  StopCircle,
  Sparkles,
  BookOpen,
  MessageSquare,
} from "lucide-react";
import {
  mediaUrl,
  streamRoundtable,
  synthesizeMessageTTS,
} from "@/lib/api";
import type {
  ChatMessageResponse,
  DimensionKey,
  TwinResponse,
  TwinThinkingEvent,
} from "@/lib/types";
import {
  cn,
  DIMENSION_META,
  formatTimeShort,
  getPathMeta,
  normalizeDimensionKey,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

interface RoundtablePaneProps {
  sessionId: string;
  latentTension: string;
  twins: TwinResponse[];
  messages: ChatMessageResponse[];
  ttsEnabled: boolean;
  inspectedTwinId?: string | null;
  onMessageUpserted: (message: ChatMessageResponse) => void;
  onInspectTwin?: (twinId: string, dimension?: DimensionKey) => void;
  onTalkOneOnOne?: (twinId: string) => void;
}

const ROUNDTABLE_PROMPTS = [
  "Introduce yourselves — how did your path actually turn out?",
  "Challenge each other's biggest blind spot",
  "What quiet regret hits hardest?",
  "Push back on the twin you disagree with most",
];

export function RoundtablePane({
  sessionId,
  latentTension,
  twins,
  messages,
  ttsEnabled,
  inspectedTwinId = null,
  onMessageUpserted,
  onInspectTwin,
  onTalkOneOnOne,
}: RoundtablePaneProps) {
  const [prompt, setPrompt] = React.useState("");
  const [focusTension, setFocusTension] = React.useState(latentTension || "");
  const [showFocusInput, setShowFocusInput] = React.useState(false);
  const [generateAudio, setGenerateAudio] = React.useState(false);
  const [isRunning, setIsRunning] = React.useState(false);
  const [thinkingTwin, setThinkingTwin] =
    React.useState<TwinThinkingEvent | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [playingMsgId, setPlayingMsgId] = React.useState<string | null>(null);
  const [synthMsgId, setSynthMsgId] = React.useState<string | null>(null);
  const [audioErrors, setAudioErrors] = React.useState<Record<string, string>>(
    {}
  );

  const abortRef = React.useRef<AbortController | null>(null);
  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const sourceRef = React.useRef<AudioBufferSourceNode | null>(null);

  const twinById = React.useMemo(() => {
    const map = new Map<string, TwinResponse>();
    for (const t of twins) map.set(t.id, t);
    return map;
  }, [twins]);

  const twinByKey = React.useMemo(() => {
    const map = new Map<string, TwinResponse>();
    for (const t of twins) map.set(t.path_key, t);
    return map;
  }, [twins]);

  const stopAudio = React.useCallback(() => {
    if (sourceRef.current) {
      try {
        sourceRef.current.onended = null;
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // ignore
      }
      sourceRef.current = null;
    }
    setPlayingMsgId(null);
  }, []);

  React.useEffect(() => {
    if (!ttsEnabled) {
      setGenerateAudio(false);
      stopAudio();
    }
  }, [ttsEnabled, stopAudio]);

  React.useEffect(() => {
    return () => {
      stopAudio();
      abortRef.current?.abort();
      if (audioCtxRef.current && audioCtxRef.current.state !== "closed") {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopAudio]);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, thinkingTwin]);

  const playAudioUrl = async (messageId: string, rawPath: string) => {
    const fullUrl = mediaUrl(rawPath);
    if (!fullUrl) return;
    stopAudio();
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) throw new Error("Web Audio API unavailable.");
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === "suspended") {
        await audioCtxRef.current.resume();
      }
      const res = await fetch(fullUrl);
      if (!res.ok) throw new Error(`Audio load failed (${res.status})`);
      const buf = await res.arrayBuffer();
      const decoded = await audioCtxRef.current.decodeAudioData(buf.slice(0));
      const src = audioCtxRef.current.createBufferSource();
      src.buffer = decoded;
      src.connect(audioCtxRef.current.destination);
      sourceRef.current = src;
      setPlayingMsgId(messageId);
      src.onended = () => stopAudio();
      src.start(0);
    } catch (err) {
      stopAudio();
      setAudioErrors((prev) => ({
        ...prev,
        [messageId]:
          err instanceof Error ? err.message : "Audio playback failed.",
      }));
    }
  };

  const handleSpeak = async (msg: ChatMessageResponse) => {
    if (!ttsEnabled) return;
    if (playingMsgId === msg.id) {
      stopAudio();
      return;
    }
    setAudioErrors((prev) => {
      const next = { ...prev };
      delete next[msg.id];
      return next;
    });
    if (msg.audio_url) {
      await playAudioUrl(msg.id, msg.audio_url);
      return;
    }
    setSynthMsgId(msg.id);
    try {
      const res = await synthesizeMessageTTS(sessionId, msg.id);
      if (res.audio_url) {
        onMessageUpserted({ ...msg, audio_url: res.audio_url });
        await playAudioUrl(msg.id, res.audio_url);
      }
    } catch (err) {
      setAudioErrors((prev) => ({
        ...prev,
        [msg.id]: err instanceof Error ? err.message : "TTS synthesis failed.",
      }));
    } finally {
      setSynthMsgId(null);
    }
  };

  const handleRunRound = async (overridePrompt?: string) => {
    const q = (overridePrompt ?? prompt).trim();
    if (!q || isRunning) return;

    stopAudio();
    setError(null);
    setPrompt("");
    setIsRunning(true);
    setThinkingTwin(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamRoundtable(
        sessionId,
        {
          prompt: q,
          focus_tension: focusTension.trim(),
          generate_audio: ttsEnabled ? generateAudio : false,
        },
        {
          onUserMessage: (msg) => {
            onMessageUpserted(msg);
          },
          onTwinThinking: (ev) => {
            setThinkingTwin(ev);
          },
          onTwinMessage: (msg) => {
            setThinkingTwin(null);
            onMessageUpserted(msg);
          },
          onDone: () => {
            setThinkingTwin(null);
          },
          onError: (errMsg) => {
            setError(errMsg);
            setThinkingTwin(null);
          },
        },
        controller.signal
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setError(
          err instanceof Error ? err.message : "Roundtable round failed."
        );
      }
    } finally {
      setIsRunning(false);
      setThinkingTwin(null);
      abortRef.current = null;
    }
  };

  // Group messages into rounds while preserving chronological order
  const rounds = React.useMemo(() => {
    const groups: Array<{
      id: string;
      index: number;
      userMsg: ChatMessageResponse | null;
      responses: ChatMessageResponse[];
    }> = [];
    const byRound = new Map<string, number>();

    for (const msg of messages) {
      const roundKey = msg.roundtable_round_id || `legacy-${msg.id}`;
      let groupIdx = byRound.get(roundKey);
      if (groupIdx === undefined) {
        groupIdx = groups.length;
        byRound.set(roundKey, groupIdx);
        groups.push({
          id: roundKey,
          index: groups.length + 1,
          userMsg: null,
          responses: [],
        });
      }
      if (msg.role === "user") {
        groups[groupIdx].userMsg = msg;
      } else {
        groups[groupIdx].responses.push(msg);
      }
    }
    return groups;
  }, [messages]);

  const activeThinkingKey =
    thinkingTwin?.path_key || thinkingTwin?.speaker_key || null;

  return (
    <div className="flex h-full min-h-[600px] flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white shadow-[0_2px_10px_rgba(26,25,22,0.03)]">
      {/* Compact 3-Agent Table Strip */}
      <div className="border-b border-[#E5E0D5] bg-[#FAF8F4] px-4 py-3.5 sm:px-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Swords className="h-4 w-4 text-[#1A1916]" />
            <span className="font-serif text-base font-medium text-[#1A1916]">
              3-Way Roundtable Table
            </span>
            <span className="hidden sm:inline font-mono text-[10px] text-[#8B8579]">
              · Rotated turn order (A→B→C / B→C→A / C→A→B)
            </span>
          </div>

          {ttsEnabled && (
            <label className="flex items-center gap-2 text-xs text-[#4A4740] cursor-pointer">
              <span className="text-[11px] font-medium">Voice turns</span>
              <Switch
                checked={generateAudio}
                onCheckedChange={setGenerateAudio}
              />
            </label>
          )}
        </div>

        {/* 3 Future Selves Seated Side-by-Side */}
        <div className="grid gap-2.5 md:grid-cols-3">
          {twins.map((twin) => {
            const meta = getPathMeta(twin.path_key);
            const isThinkingNow = activeThinkingKey === twin.path_key;
            const isInspected = inspectedTwinId === twin.id;
            const portrait = mediaUrl(twin.portrait_url);

            return (
              <div
                key={twin.id}
                className={cn(
                  "flex flex-col justify-between gap-2.5 rounded-xl border bg-white p-3 transition-all",
                  isThinkingNow
                    ? `${meta.borderClass} ring-2 ${meta.ringClass}`
                    : isInspected
                      ? meta.borderClass
                      : "border-[#E5E0D5]"
                )}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div
                    className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border flex items-center justify-center font-serif text-sm font-medium"
                    style={{
                      borderColor: meta.borderHex,
                      backgroundColor: meta.tintHex,
                      color: meta.hex,
                    }}
                  >
                    {portrait ? (
                      <img
                        src={portrait}
                        alt={twin.display_name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      twin.path_key
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <Badge
                        variant={meta.badgeVariant}
                        className="px-2 py-0 text-[10px]"
                      >
                        {twin.path_key === "C"
                          ? "Path C · Novel"
                          : `Path ${twin.path_key}`}
                      </Badge>
                      <span className="font-mono text-[10px] text-[#6E6A60]">
                        {twin.future_year} · Age {twin.future_age}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-1.5">
                      <span className="font-serif text-sm font-medium text-[#1A1916] truncate">
                        {twin.display_name}
                      </span>
                      {isThinkingNow && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-medium shrink-0"
                          style={{
                            backgroundColor: meta.tintHex,
                            color: meta.hex,
                          }}
                        >
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                          Thinking...
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-[#6E6A60]">
                      {twin.future_role || twin.path_title}
                    </p>
                  </div>
                </div>

                {/* Quick Actions: Inspect 4D Memories & Talk 1-on-1 */}
                <div className="flex items-center gap-1.5 border-t border-[#F0ECE3] pt-2">
                  <button
                    type="button"
                    onClick={() => onInspectTwin?.(twin.id)}
                    className={cn(
                      "inline-flex flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                      isInspected
                        ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                        : "border-[#E5E0D5] bg-[#FAF8F4] text-[#4A4740] hover:border-[#CFC8BA] hover:text-[#1A1916]"
                    )}
                  >
                    <BookOpen className="h-3 w-3 shrink-0" />
                    Inspect 4D Memories
                  </button>
                  <button
                    type="button"
                    onClick={() => onTalkOneOnOne?.(twin.id)}
                    className="inline-flex items-center justify-center gap-1 rounded-md border border-[#E5E0D5] bg-white px-2 py-1 text-[11px] font-medium text-[#4A4740] transition-colors hover:border-[#CFC8BA] hover:text-[#1A1916] cursor-pointer shrink-0"
                  >
                    <MessageSquare className="h-3 w-3 shrink-0" />
                    Talk 1-on-1
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Seminar Debate Transcript */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6 space-y-6">
        {rounds.length === 0 && !thinkingTwin && (
          <div className="mx-auto max-w-2xl py-6 space-y-5">
            <div className="text-center space-y-2">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#E5E0D5] bg-[#FAF8F4] text-[#9A671F]">
                <Scale className="h-5 w-5" />
              </div>
              <h3 className="font-serif text-xl font-medium text-[#1A1916]">
                Your three future selves are seated
              </h3>
              <p className="text-xs leading-relaxed text-[#6E6A60] max-w-lg mx-auto">
                Open the table with a question below. Each future self responds
                from lived 4D memory and directly challenges another path&apos;s
                blind spots.
              </p>
            </div>

            <div className="space-y-2">
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                <Sparkles className="h-3 w-3 text-[#9A671F]" />
                Start the Roundtable
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {ROUNDTABLE_PROMPTS.map((rp, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleRunRound(rp)}
                    disabled={isRunning}
                    className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-3.5 text-left text-xs leading-relaxed text-[#2C2A26] transition-all hover:border-[#CFC8BA] hover:bg-[#F2EFE8] cursor-pointer"
                  >
                    &ldquo;{rp}&rdquo;
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {rounds.map((round) => {
          const orderKeys = round.responses.map((r) => r.speaker_key);
          return (
            <div key={round.id} className="space-y-3.5">
              {/* Round Divider */}
              <div className="flex items-center gap-3">
                <div className="h-px flex-1 bg-[#EAE4D9]" />
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  Round {round.index}
                  {orderKeys.length > 0 && ` · Order ${orderKeys.join(" → ")}`}
                </span>
                <div className="h-px flex-1 bg-[#EAE4D9]" />
              </div>

              {/* User Question */}
              {round.userMsg && (
                <div className="rounded-xl border border-[#1A1916]/15 bg-[#1A1916] px-4 py-3 text-sm text-[#F8F6F1]">
                  <div className="flex items-center justify-between gap-2 pb-1">
                    <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#C8C2B5]">
                      Question to the Table
                    </span>
                    <span className="font-mono text-[10px] text-[#A8A295]">
                      {formatTimeShort(round.userMsg.created_at)}
                    </span>
                  </div>
                  <p className="leading-relaxed">{round.userMsg.content}</p>
                </div>
              )}

              {/* Twin Debate Turns */}
              <div className="space-y-3 pl-0 sm:pl-3">
                {round.responses.map((msg) => {
                  const twin =
                    (msg.twin_id ? twinById.get(msg.twin_id) : undefined) ||
                    twinByKey.get(msg.speaker_key);
                  const meta = getPathMeta(msg.speaker_key);
                  const cleanedTarget = msg.critique_target
                    ? msg.critique_target.replace(/^Path\s*/i, "")
                    : null;
                  const targetMeta = cleanedTarget
                    ? getPathMeta(cleanedTarget)
                    : null;
                  const dims = (msg.cited_dimensions || [])
                    .map(normalizeDimensionKey)
                    .filter((k): k is DimensionKey => k !== null);
                  const portrait = mediaUrl(twin?.portrait_url);
                  const isPlaying = playingMsgId === msg.id;
                  const isSynth = synthMsgId === msg.id;

                  return (
                    <article
                      key={msg.id}
                      className="rounded-2xl border bg-[#FAF8F4] p-4 transition-colors"
                      style={{ borderColor: meta.borderHex }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
                        <div className="flex items-center gap-2.5">
                          <div
                            className="h-8 w-8 shrink-0 overflow-hidden rounded-full border flex items-center justify-center font-serif text-xs font-medium"
                            style={{
                              borderColor: meta.borderHex,
                              backgroundColor: meta.tintHex,
                              color: meta.hex,
                            }}
                          >
                            {portrait ? (
                              <img
                                src={portrait}
                                alt={msg.speaker_label}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              msg.speaker_key
                            )}
                          </div>
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-serif text-base font-medium text-[#1A1916]">
                                {twin?.display_name || msg.speaker_label}
                              </span>
                              <Badge
                                variant={meta.badgeVariant}
                                className="text-[10px]"
                              >
                                Path {msg.speaker_key}
                              </Badge>
                              {cleanedTarget && targetMeta && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium"
                                  style={{
                                    borderColor: targetMeta.borderHex,
                                    backgroundColor: targetMeta.tintHex,
                                    color: targetMeta.hex,
                                  }}
                                >
                                  <ArrowRight className="h-2.5 w-2.5" />
                                  Challenging Path {cleanedTarget}
                                </span>
                              )}
                            </div>
                            {twin && (
                              <p className="text-[11px] text-[#6E6A60]">
                                {twin.future_role} · Age {twin.future_age}
                              </p>
                            )}
                          </div>
                        </div>

                        {ttsEnabled && (
                          <button
                            type="button"
                            onClick={() => handleSpeak(msg)}
                            disabled={isSynth}
                            className={cn(
                              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                              isPlaying
                                ? "border-[#2F6F5E] bg-[#EDF5F2] text-[#2F6F5E]"
                                : "border-[#DFD8CA] bg-white text-[#4A4740] hover:border-[#1A1916]/35"
                            )}
                          >
                            {isSynth ? (
                              <>
                                <Loader2 className="h-3 w-3 animate-spin" />
                                <span>Voicing...</span>
                              </>
                            ) : isPlaying ? (
                              <>
                                <Square className="h-2.5 w-2.5 fill-current" />
                                <span>Stop</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="h-3 w-3" />
                                <span>{msg.audio_url ? "Replay" : "Speak"}</span>
                              </>
                            )}
                          </button>
                        )}
                      </div>

                      <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-[#1A1916]">
                        {msg.content}
                      </p>

                      {dims.length > 0 && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-[#E8E2D6] pt-2.5">
                          <span className="font-mono text-[10px] text-[#8B8579] mr-1">
                            4D memories:
                          </span>
                          {dims.map((dimKey) => (
                            <button
                              key={dimKey}
                              type="button"
                              onClick={() =>
                                twin && onInspectTwin?.(twin.id, dimKey)
                              }
                              className={cn(
                                "rounded-full border px-2 py-0.5 text-[10px] font-medium cursor-pointer hover:opacity-80",
                                DIMENSION_META[dimKey].pillClass
                              )}
                            >
                              {DIMENSION_META[dimKey].shortLabel}
                            </button>
                          ))}
                        </div>
                      )}

                      {ttsEnabled && audioErrors[msg.id] && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-[#E6CE9E] bg-[#FBF4E8] px-2.5 py-1.5 text-[11px] text-[#8A5A16]">
                          <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                          <span>{audioErrors[msg.id]}</span>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Active thinking turn indicator */}
        {thinkingTwin && (
          <div className="pl-0 sm:pl-3">
            {(() => {
              const key =
                thinkingTwin.path_key || thinkingTwin.speaker_key || "A";
              const meta = getPathMeta(key);
              return (
                <div
                  className="flex items-center gap-3 rounded-2xl border px-4 py-3.5"
                  style={{
                    borderColor: meta.borderHex,
                    backgroundColor: meta.tintHex,
                  }}
                >
                  <Loader2
                    className="h-4 w-4 animate-spin shrink-0"
                    style={{ color: meta.hex }}
                  />
                  <div className="text-xs">
                    <span
                      className="font-semibold"
                      style={{ color: meta.hex }}
                    >
                      {thinkingTwin.display_name ||
                        thinkingTwin.speaker_label ||
                        `Path ${key}`}
                    </span>{" "}
                    <span className="text-[#4A4740]">
                      is weighing the other paths and composing a response...
                    </span>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-3.5 py-2.5 text-xs text-[#B4533C]">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Follow-up Roundtable Prompt Chips */}
      {rounds.length > 0 && (
        <div className="border-t border-[#EFEBE2] bg-[#FAF8F4]/70 px-4 py-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-wider text-[#9A671F]">
              Prompts:
            </span>
            {ROUNDTABLE_PROMPTS.map((rp, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleRunRound(rp)}
                disabled={isRunning}
                className="shrink-0 max-w-[290px] truncate rounded-full border border-[#E5E0D5] bg-white px-2.5 py-1 text-[11px] text-[#4A4740] transition-colors hover:border-[#CFC8BA] hover:text-[#1A1916] cursor-pointer"
                title={rp}
              >
                {rp}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-[#E5E0D5] bg-white p-3.5 sm:p-4 space-y-2">
        {showFocusInput ? (
          <div className="flex items-center gap-2">
            <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-[#6E6A60]">
              Focus tension:
            </span>
            <Input
              value={focusTension}
              onChange={(e) => setFocusTension(e.target.value)}
              placeholder="Optional core tension to keep the debate anchored..."
              className="h-8 bg-[#FAF8F4] text-xs"
              disabled={isRunning}
            />
            <button
              type="button"
              onClick={() => setShowFocusInput(false)}
              className="text-[11px] text-[#8B8579] hover:text-[#1A1916] cursor-pointer shrink-0"
            >
              Hide
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-between text-[11px] text-[#8B8579]">
            <span>Ask all three future selves a question or press a tension</span>
            <button
              type="button"
              onClick={() => setShowFocusInput(true)}
              className="hover:text-[#1A1916] cursor-pointer"
            >
              {focusTension ? "Edit focus tension" : "+ Focus tension"}
            </button>
          </div>
        )}

        <div className="flex items-end gap-2.5">
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleRunRound();
              }
            }}
            placeholder="Pose a tough question to Path A, Path B, and Path C..."
            className="min-h-[46px] max-h-[130px] resize-none bg-[#FAF8F4] text-sm"
            rows={2}
            disabled={isRunning}
          />
          {isRunning ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={() => abortRef.current?.abort()}
              className="h-11 w-11 shrink-0"
              title="Cancel round"
            >
              <StopCircle className="h-4 w-4 text-[#B4533C]" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => handleRunRound()}
              disabled={!prompt.trim()}
              className="h-11 px-4 shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Ask Table</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
