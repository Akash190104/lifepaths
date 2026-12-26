"use client";

import * as React from "react";
import {
  Send,
  Volume2,
  Square,
  Loader2,
  Sparkles,
  AlertCircle,
  MessageSquareQuote,
  VolumeX,
  StopCircle,
} from "lucide-react";
import {
  getTwinProbes,
  mediaUrl,
  streamTwinChat,
  synthesizeMessageTTS,
} from "@/lib/api";
import type {
  ChatMessageResponse,
  DimensionKey,
  TwinResponse,
} from "@/lib/types";
import {
  cn,
  DIMENSION_META,
  formatTimeShort,
  getPathMeta,
  normalizeDimensionKey,
} from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";

interface ChatPaneProps {
  sessionId: string;
  twin: TwinResponse;
  messages: ChatMessageResponse[];
  ttsEnabled: boolean;
  onMessageUpserted: (message: ChatMessageResponse) => void;
  onSpeakingStateChange: (isSpeaking: boolean, audioLevel: number) => void;
  onThinkingChange: (isThinking: boolean) => void;
  onCitedDimensionsChange: (dimensions: string[]) => void;
  onDimensionClick?: (dimension: DimensionKey) => void;
}

export function ChatPane({
  sessionId,
  twin,
  messages,
  ttsEnabled,
  onMessageUpserted,
  onSpeakingStateChange,
  onThinkingChange,
  onCitedDimensionsChange,
  onDimensionClick,
}: ChatPaneProps) {
  const pathMeta = getPathMeta(twin.path_key);

  const [input, setInput] = React.useState("");
  const [autoVoice, setAutoVoice] = React.useState(ttsEnabled);
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [optimisticUserMsg, setOptimisticUserMsg] =
    React.useState<ChatMessageResponse | null>(null);
  const [streamingDraft, setStreamingDraft] = React.useState("");
  const [chatError, setChatError] = React.useState<string | null>(null);
  const [audioErrors, setAudioErrors] = React.useState<Record<string, string>>(
    {}
  );
  const [synthesizingMsgId, setSynthesizingMsgId] = React.useState<
    string | null
  >(null);
  const [playingMsgId, setPlayingMsgId] = React.useState<string | null>(null);
  const [probes, setProbes] = React.useState<string[]>([]);
  const [loadingProbes, setLoadingProbes] = React.useState(false);

  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  // Web Audio API refs
  const audioCtxRef = React.useRef<AudioContext | null>(null);
  const analyserRef = React.useRef<AnalyserNode | null>(null);
  const sourceRef = React.useRef<AudioBufferSourceNode | null>(null);
  const rafRef = React.useRef<number | null>(null);
  const smoothLevelRef = React.useRef<number>(0);

  React.useEffect(() => {
    setAutoVoice(ttsEnabled);
  }, [ttsEnabled]);

  const stopAudio = React.useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceRef.current) {
      try {
        sourceRef.current.onended = null;
        sourceRef.current.stop();
        sourceRef.current.disconnect();
      } catch {
        // ignore if already stopped
      }
      sourceRef.current = null;
    }
    smoothLevelRef.current = 0;
    setPlayingMsgId(null);
    onSpeakingStateChange(false, 0);
  }, [onSpeakingStateChange]);

  const ensureAudioContext = React.useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === "suspended") {
      audioCtxRef.current.resume().catch(() => {});
    }
    return audioCtxRef.current;
  }, []);

  const playAudioUrl = React.useCallback(
    async (messageId: string, rawAudioPath: string) => {
      const fullUrl = mediaUrl(rawAudioPath);
      if (!fullUrl) return;

      stopAudio();

      try {
        const ctx = ensureAudioContext();
        if (!ctx) {
          throw new Error("Web Audio API is unavailable in this browser.");
        }
        if (ctx.state === "suspended") {
          await ctx.resume();
        }

        const res = await fetch(fullUrl);
        if (!res.ok) {
          throw new Error(`Could not load audio (${res.status}).`);
        }
        const arrayBuffer = await res.arrayBuffer();
        const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        analyserRef.current = analyser;

        const source = ctx.createBufferSource();
        source.buffer = audioBuffer;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        sourceRef.current = source;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        setPlayingMsgId(messageId);
        onSpeakingStateChange(true, 0.15);

        const tick = () => {
          if (!analyserRef.current || !sourceRef.current) return;
          analyserRef.current.getByteTimeDomainData(dataArray);
          let sumSq = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const norm = (dataArray[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / dataArray.length);
          const target = Math.min(1, rms * 4.2);
          smoothLevelRef.current =
            smoothLevelRef.current * 0.62 + target * 0.38;
          onSpeakingStateChange(true, smoothLevelRef.current);
          rafRef.current = requestAnimationFrame(tick);
        };

        source.onended = () => {
          stopAudio();
        };

        source.start(0);
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        stopAudio();
        setAudioErrors((prev) => ({
          ...prev,
          [messageId]:
            err instanceof Error ? err.message : "Audio playback failed.",
        }));
      }
    },
    [ensureAudioContext, onSpeakingStateChange, stopAudio]
  );

  // Clean up audio & active stream when switching twins
  React.useEffect(() => {
    stopAudio();
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
    setOptimisticUserMsg(null);
    setStreamingDraft("");
    setChatError(null);
    onThinkingChange(false);

    const lastAssistant = [...messages]
      .reverse()
      .find((m) => m.role === "assistant");
    onCitedDimensionsChange(lastAssistant?.cited_dimensions ?? []);

    let cancelled = false;
    setLoadingProbes(true);
    getTwinProbes(sessionId, twin.id)
      .then((res) => {
        if (!cancelled) {
          setProbes(Array.isArray(res.probes) ? res.probes : []);
        }
      })
      .catch(() => {
        if (!cancelled) setProbes([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingProbes(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, twin.id]);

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
  }, [messages.length, streamingDraft, optimisticUserMsg]);

  const handleSend = async (promptOverride?: string) => {
    const text = (promptOverride ?? input).trim();
    if (!text || isStreaming) return;

    if (ttsEnabled && autoVoice) {
      ensureAudioContext();
    }

    stopAudio();
    setChatError(null);
    setInput("");
    setIsStreaming(true);
    onThinkingChange(true);
    setStreamingDraft("");

    const tempUser: ChatMessageResponse = {
      id: `temp-${Date.now()}`,
      session_id: sessionId,
      twin_id: twin.id,
      channel: "direct",
      role: "user",
      speaker_key: "user",
      speaker_label: "You",
      content: text,
      cited_dimensions: [],
      critique_target: null,
      audio_url: null,
      roundtable_round_id: null,
      created_at: new Date().toISOString(),
    };
    setOptimisticUserMsg(tempUser);

    const controller = new AbortController();
    abortRef.current = controller;

    let completedMsg: ChatMessageResponse | null = null;

    try {
      await streamTwinChat(
        sessionId,
        twin.id,
        {
          message: text,
          generate_audio: ttsEnabled && autoVoice,
        },
        {
          onUserMessage: (confirmedUserMsg) => {
            setOptimisticUserMsg(null);
            onMessageUpserted(confirmedUserMsg);
          },
          onToken: (delta) => {
            setStreamingDraft((prev) => prev + delta);
          },
          onMessageComplete: (assistantMsg) => {
            completedMsg = assistantMsg;
            setStreamingDraft("");
            onMessageUpserted(assistantMsg);
            onCitedDimensionsChange(assistantMsg.cited_dimensions ?? []);
            onThinkingChange(false);
          },
          onAudioReady: (ev) => {
            if (completedMsg && completedMsg.id === ev.message_id) {
              completedMsg = { ...completedMsg, audio_url: ev.audio_url };
              onMessageUpserted(completedMsg);
            } else {
              const existing = messages.find((m) => m.id === ev.message_id);
              if (existing) {
                onMessageUpserted({ ...existing, audio_url: ev.audio_url });
              }
            }
            if (ttsEnabled && autoVoice && ev.audio_url) {
              playAudioUrl(ev.message_id, ev.audio_url);
            }
          },
          onAudioError: (ev) => {
            if (!ttsEnabled) return;
            const msgId = ev.message_id || completedMsg?.id || "latest";
            setAudioErrors((prev) => ({
              ...prev,
              [msgId]:
                ev.detail || ev.error || "Voice synthesis unavailable for turn.",
            }));
          },
          onError: (errMsg) => {
            setChatError(errMsg);
          },
          onDone: () => {
            setStreamingDraft("");
            setOptimisticUserMsg(null);
            onThinkingChange(false);
          },
        },
        controller.signal
      );
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) {
        setChatError(
          err instanceof Error ? err.message : "Failed to complete response."
        );
      }
    } finally {
      setIsStreaming(false);
      setOptimisticUserMsg(null);
      setStreamingDraft("");
      onThinkingChange(false);
      abortRef.current = null;
    }
  };

  const handleSpeakMessage = async (msg: ChatMessageResponse) => {
    if (!ttsEnabled) return;
    if (playingMsgId === msg.id) {
      stopAudio();
      return;
    }

    ensureAudioContext();
    setAudioErrors((prev) => {
      const next = { ...prev };
      delete next[msg.id];
      return next;
    });

    if (msg.audio_url) {
      await playAudioUrl(msg.id, msg.audio_url);
      return;
    }

    setSynthesizingMsgId(msg.id);
    try {
      const res = await synthesizeMessageTTS(sessionId, msg.id);
      if (res.audio_url) {
        onMessageUpserted({ ...msg, audio_url: res.audio_url });
        await playAudioUrl(msg.id, res.audio_url);
      }
    } catch (err) {
      setAudioErrors((prev) => ({
        ...prev,
        [msg.id]:
          err instanceof Error ? err.message : "Voice synthesis failed.",
      }));
    } finally {
      setSynthesizingMsgId(null);
    }
  };

  const handleStopStream = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingDraft("");
    onThinkingChange(false);
  };

  const visibleMessages = optimisticUserMsg
    ? [...messages, optimisticUserMsg]
    : messages;

  return (
    <div className="flex h-full min-h-[540px] flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white shadow-[0_2px_10px_rgba(26,25,22,0.03)]">
      {/* Pane Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E0D5] bg-[#FAF8F4] px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span
              className="h-2.5 w-2.5 rounded-full shrink-0"
              style={{ backgroundColor: pathMeta.hex }}
            />
            <span className="font-serif text-base font-medium text-[#1A1916] truncate">
              1-on-1 with {twin.display_name}
            </span>
          </div>
          <p className="text-[11px] text-[#6E6A60] truncate">
            {twin.future_year} · Age {twin.future_age} · {twin.path_title}
          </p>
        </div>

        {ttsEnabled && (
          <label className="flex items-center gap-2 text-xs text-[#4A4740] cursor-pointer select-none">
            {autoVoice ? (
              <Volume2 className="h-3.5 w-3.5 text-[#2F6F5E]" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 text-[#8B8579]" />
            )}
            <span className="text-[11px] font-medium">Auto-speak</span>
            <Switch checked={autoVoice} onCheckedChange={setAutoVoice} />
          </label>
        )}
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-5 space-y-4">
        {visibleMessages.length === 0 && !streamingDraft && (
          <div className="mx-auto max-w-lg py-6 text-center space-y-4">
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border"
              style={{
                backgroundColor: pathMeta.tintHex,
                borderColor: pathMeta.borderHex,
                color: pathMeta.hex,
              }}
            >
              <MessageSquareQuote className="h-5 w-5" />
            </div>
            <div className="space-y-1.5">
              <h3 className="font-serif text-xl font-medium text-[#1A1916]">
                Pull {twin.display_name} aside for a candid 1-on-1
              </h3>
              <p className="text-xs leading-relaxed text-[#6E6A60]">
                Grounded in four autobiographical dimensions—including{" "}
                <span className="font-medium text-[#9A671F]">
                  trade-offs and regrets
                </span>
                —so they will speak honestly rather than cheerlead.
              </p>
            </div>

            {probes.length > 0 && (
              <div className="space-y-2 pt-2 text-left">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  <Sparkles className="h-3 w-3 text-[#9A671F]" />
                  Reflection Probes
                </div>
                <div className="grid gap-2">
                  {probes.map((probe, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSend(probe)}
                      disabled={isStreaming}
                      className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] px-3.5 py-2.5 text-left text-xs leading-relaxed text-[#2C2A26] transition-all hover:border-[#CFC8BA] hover:bg-[#F2EFE8] cursor-pointer"
                    >
                      &ldquo;{probe}&rdquo;
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {visibleMessages.map((msg) => {
          const isUser = msg.role === "user";
          const isPlaying = playingMsgId === msg.id;
          const isSynth = synthesizingMsgId === msg.id;
          const audioErr = audioErrors[msg.id];
          const dims = (msg.cited_dimensions || [])
            .map(normalizeDimensionKey)
            .filter((k): k is DimensionKey => k !== null);

          return (
            <div
              key={msg.id}
              className={cn(
                "flex flex-col gap-1.5",
                isUser ? "items-end" : "items-start"
              )}
            >
              <div className="flex items-center gap-2 px-1">
                <span className="text-[11px] font-medium text-[#6E6A60]">
                  {isUser ? "You" : msg.speaker_label || twin.display_name}
                </span>
                <span className="font-mono text-[10px] text-[#9C9689]">
                  {formatTimeShort(msg.created_at)}
                </span>
              </div>

              <div
                className={cn(
                  "max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                  isUser
                    ? "bg-[#1A1916] text-[#F8F6F1] rounded-tr-sm"
                    : "border border-[#E5E0D5] bg-[#FAF8F4] text-[#1A1916] rounded-tl-sm"
                )}
              >
                <p className="whitespace-pre-wrap">{msg.content}</p>

                {!isUser && (dims.length > 0 || ttsEnabled) && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E8E2D6] pt-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {dims.length > 0 ? (
                        dims.map((dimKey) => (
                          <button
                            key={dimKey}
                            type="button"
                            onClick={() => onDimensionClick?.(dimKey)}
                            className={cn(
                              "rounded-full border px-2 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-80 cursor-pointer",
                              DIMENSION_META[dimKey].pillClass
                            )}
                            title={`Inspect ${DIMENSION_META[dimKey].label} memory`}
                          >
                            {DIMENSION_META[dimKey].shortLabel}
                          </button>
                        ))
                      ) : (
                        <span className="font-mono text-[10px] text-[#9C9689]">
                          Grounded reply
                        </span>
                      )}
                    </div>

                    {ttsEnabled && (
                      <button
                        type="button"
                        onClick={() => handleSpeakMessage(msg)}
                        disabled={isSynth}
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer",
                          isPlaying
                            ? "border-[#2F6F5E] bg-[#EDF5F2] text-[#2F6F5E]"
                            : "border-[#DFD8CA] bg-white text-[#4A4740] hover:border-[#1A1916]/35 hover:text-[#1A1916]"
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
                )}

                {ttsEnabled && audioErr && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-lg border border-[#E6CE9E] bg-[#FBF4E8] px-2.5 py-1.5 text-[11px] text-[#8A5A16]">
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>{audioErr}</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Live streaming assistant bubble */}
        {isStreaming && (
          <div className="flex flex-col items-start gap-1.5">
            <div className="flex items-center gap-2 px-1">
              <span className="text-[11px] font-medium text-[#6E6A60]">
                {twin.display_name}
              </span>
              <span className="font-mono text-[10px] text-[#2F6F5E]">
                reflecting...
              </span>
            </div>
            <div className="max-w-[88%] rounded-2xl rounded-tl-sm border border-[#E5E0D5] bg-[#FAF8F4] px-4 py-3 text-sm leading-relaxed text-[#1A1916]">
              {streamingDraft ? (
                <p className="whitespace-pre-wrap">
                  {streamingDraft}
                  <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse align-middle bg-[#6E6A60]" />
                </p>
              ) : (
                <div className="flex items-center gap-2 text-xs text-[#6E6A60]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Drawing on 4D memories...</span>
                </div>
              )}
            </div>
          </div>
        )}

        {chatError && (
          <div className="flex items-start gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-3.5 py-2.5 text-xs text-[#B4533C]">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span>{chatError}</span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Compact Probes strip */}
      {visibleMessages.length > 0 && probes.length > 0 && !loadingProbes && (
        <div className="border-t border-[#EFEBE2] bg-[#FAF8F4]/70 px-4 py-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            <span className="shrink-0 font-mono text-[9.5px] uppercase tracking-wider text-[#9A671F]">
              Probes:
            </span>
            {probes.slice(0, 3).map((probe, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => handleSend(probe)}
                disabled={isStreaming}
                className="shrink-0 max-w-[280px] truncate rounded-full border border-[#E5E0D5] bg-white px-2.5 py-1 text-[11px] text-[#4A4740] transition-colors hover:border-[#CFC8BA] hover:text-[#1A1916] cursor-pointer"
                title={probe}
              >
                {probe}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Composer */}
      <div className="border-t border-[#E5E0D5] bg-white p-3.5">
        <div className="flex items-end gap-2.5">
          <Textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder={`Ask ${twin.display_name} what surprised them, what they gave up, or what an ordinary day feels like...`}
            className="min-h-[46px] max-h-[140px] resize-none bg-[#FAF8F4] text-sm"
            rows={2}
            disabled={isStreaming}
          />
          {isStreaming ? (
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={handleStopStream}
              title="Stop response"
              className="h-11 w-11 shrink-0"
            >
              <StopCircle className="h-4 w-4 text-[#B4533C]" />
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => handleSend()}
              disabled={!input.trim()}
              className="h-11 px-4 shrink-0"
            >
              <Send className="h-4 w-4" />
              <span className="hidden sm:inline">Send</span>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
