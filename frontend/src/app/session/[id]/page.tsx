"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  PanelRightOpen,
  PanelRightClose,
  MessageSquare,
  Swords,
  ClipboardCheck,
  RefreshCw,
  AlertCircle,
  Loader2,
  Sparkles,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
} from "lucide-react";
import {
  getSession,
  getSettings,
  regenerateSession,
  regenerateTwinAvatar,
} from "@/lib/api";
import type {
  AvatarModeType,
  ChatMessageResponse,
  DimensionKey,
  SessionDetailResponse,
  SettingsResponse,
  TTSProviderType,
  TwinResponse,
} from "@/lib/types";
import {
  cn,
  formatDcsDelta,
  formatDomain,
  formatLeaning,
  getPathMeta,
} from "@/lib/utils";
import { AppShell } from "@/components/AppShell";
import { TwinAvatarCard } from "@/components/TwinAvatarCard";
import { MemoryInspector } from "@/components/MemoryInspector";
import { ChatPane } from "@/components/ChatPane";
import { RoundtablePane } from "@/components/RoundtablePane";
import { DecisionAuditModal } from "@/components/DecisionAuditModal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type StudioMode = "roundtable" | "direct";

export default function SessionStudioPage() {
  const params = useParams<{ id: string }>();
  const sessionId = params?.id ?? "";

  const [session, setSession] = React.useState<SessionDetailResponse | null>(
    null
  );
  const [settings, setSettings] = React.useState<SettingsResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  // Roundtable-First default! Memory inspector starts collapsed for a calm seminar view.
  const [studioMode, setStudioMode] = React.useState<StudioMode>("roundtable");
  const [selectedTwinId, setSelectedTwinId] = React.useState<string | null>(
    null
  );
  const [inspectorOpen, setInspectorOpen] = React.useState(false);
  const [auditOpen, setAuditOpen] = React.useState(false);
  const [showTensionBanner, setShowTensionBanner] = React.useState(false);

  // Live audio/avatar synchronization states (used when TTS enabled in 1-on-1 mode)
  const [isSpeaking, setIsSpeaking] = React.useState(false);
  const [audioLevel, setAudioLevel] = React.useState(0);
  const [isThinking, setIsThinking] = React.useState(false);
  const [citedDimensions, setCitedDimensions] = React.useState<string[]>([]);
  const [focusedDimension, setFocusedDimension] =
    React.useState<DimensionKey | null>(null);

  // Regeneration states
  const [regeneratingSession, setRegeneratingSession] = React.useState(false);
  const [regeneratingTwinId, setRegeneratingTwinId] = React.useState<
    string | null
  >(null);
  const [avatarCacheKeys, setAvatarCacheKeys] = React.useState<
    Record<string, number>
  >({});

  const loadSessionData = React.useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const [sess, cfg] = await Promise.all([
        getSession(sessionId),
        getSettings().catch(() => null),
      ]);
      setSession(sess);
      if (cfg) setSettings(cfg);
      if (sess.twins && sess.twins.length > 0) {
        setSelectedTwinId((prev) =>
          prev && sess.twins.some((t) => t.id === prev)
            ? prev
            : sess.twins[0].id
        );
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load roundtable."
      );
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  React.useEffect(() => {
    loadSessionData();
  }, [loadSessionData]);

  const sortedTwins = React.useMemo(() => {
    if (!session?.twins) return [];
    const order: Record<string, number> = { A: 0, B: 1, C: 2 };
    return [...session.twins].sort(
      (a, b) => (order[a.path_key] ?? 9) - (order[b.path_key] ?? 9)
    );
  }, [session?.twins]);

  const activeTwin: TwinResponse | null = React.useMemo(() => {
    if (sortedTwins.length === 0) return null;
    return sortedTwins.find((t) => t.id === selectedTwinId) ?? sortedTwins[0];
  }, [sortedTwins, selectedTwinId]);

  const directMessagesForActiveTwin = React.useMemo(() => {
    if (!session?.messages || !activeTwin) return [];
    return session.messages.filter(
      (m) => m.channel === "direct" && m.twin_id === activeTwin.id
    );
  }, [session?.messages, activeTwin]);

  const roundtableMessages = React.useMemo(() => {
    if (!session?.messages) return [];
    return session.messages.filter((m) => m.channel === "roundtable");
  }, [session?.messages]);

  const directCountByTwinId = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of session?.messages ?? []) {
      if (m.channel === "direct" && m.twin_id) {
        counts[m.twin_id] = (counts[m.twin_id] || 0) + 1;
      }
    }
    return counts;
  }, [session?.messages]);

  const handleMessageUpserted = React.useCallback(
    (incoming: ChatMessageResponse) => {
      setSession((prev) => {
        if (!prev) return prev;
        const exists = prev.messages.some((m) => m.id === incoming.id);
        const nextMessages = exists
          ? prev.messages.map((m) => (m.id === incoming.id ? incoming : m))
          : [...prev.messages, incoming];
        return { ...prev, messages: nextMessages };
      });
    },
    []
  );

  const handleSpeakingStateChange = React.useCallback(
    (speaking: boolean, level: number) => {
      setIsSpeaking(speaking);
      setAudioLevel(level);
    },
    []
  );

  const handleRegenerateSession = async () => {
    if (!session) return;
    setRegeneratingSession(true);
    setError(null);
    try {
      const updated = await regenerateSession(session.id);
      setSession(updated);
      if (updated.twins.length > 0) {
        setSelectedTwinId(updated.twins[0].id);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to regenerate twins."
      );
    } finally {
      setRegeneratingSession(false);
    }
  };

  const handleRegenerateAvatar = async (twinId: string) => {
    if (!session) return;
    setRegeneratingTwinId(twinId);
    try {
      const updatedTwin = await regenerateTwinAvatar(session.id, twinId);
      setSession((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          twins: prev.twins.map((t) => (t.id === twinId ? updatedTwin : t)),
        };
      });
      setAvatarCacheKeys((prev) => ({ ...prev, [twinId]: Date.now() }));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Avatar regeneration failed."
      );
    } finally {
      setRegeneratingTwinId(null);
    }
  };

  const handleSelectTwin = (twinId: string) => {
    setSelectedTwinId(twinId);
    setFocusedDimension(null);
    setIsSpeaking(false);
    setAudioLevel(0);
  };

  const handleInspectFromRoundtable = (
    twinId: string,
    dimension?: DimensionKey
  ) => {
    setSelectedTwinId(twinId);
    setInspectorOpen(true);
    if (dimension) {
      setFocusedDimension(dimension);
    }
  };

  const handleTalkOneOnOneFromRoundtable = (twinId: string) => {
    handleSelectTwin(twinId);
    setStudioMode("direct");
  };

  const activePathThesis = React.useMemo(() => {
    if (!session || !activeTwin) return null;
    if (activeTwin.path_key === "A") {
      return {
        title: session.option_a_title,
        description: session.option_a_description,
        rationale: "",
      };
    }
    if (activeTwin.path_key === "B") {
      return {
        title: session.option_b_title,
        description: session.option_b_description,
        rationale: "",
      };
    }
    return {
      title: session.option_c_title,
      description: session.option_c_description,
      rationale: session.option_c_rationale,
    };
  }, [session, activeTwin]);

  const ttsProvider: TTSProviderType =
    settings?.runtime?.tts_provider ?? "disabled";
  const ttsEnabled = ttsProvider !== "disabled";
  const avatarMode: AvatarModeType =
    settings?.runtime?.avatar_mode ?? "css_waveform";

  return (
    <AppShell fullWidth onSettingsUpdated={(updated) => setSettings(updated)}>
      {loading ? (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 text-sm text-[#6E6A60]">
          <Loader2 className="h-6 w-6 animate-spin text-[#2F6F5E]" />
          <span>Opening roundtable studio...</span>
        </div>
      ) : !session ? (
        <div className="mx-auto max-w-lg rounded-2xl border border-[#E5E0D5] bg-white p-8 text-center space-y-4">
          <AlertCircle className="mx-auto h-8 w-8 text-[#B4533C]" />
          <h1 className="font-serif text-2xl font-medium text-[#1A1916]">
            Roundtable unavailable
          </h1>
          <p className="text-sm text-[#6E6A60]">
            {error || "This decision roundtable could not be loaded."}
          </p>
          <Button asChild>
            <Link href="/roundtables">
              <ArrowLeft className="h-4 w-4" />
              Back to Roundtables
            </Link>
          </Button>
        </div>
      ) : (
        <div className="space-y-4 pb-8">
          {/* Top Session Header Bar */}
          <section className="rounded-2xl border border-[#E5E0D5] bg-white px-4 py-3.5 sm:px-5 shadow-[0_1px_4px_rgba(26,25,22,0.03)] space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href="/roundtables"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#6E6A60] hover:text-[#1A1916]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Roundtables
                  </Link>
                  <span className="text-[#D5CEC0]">/</span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    T + {session.horizon_years}Y
                  </Badge>
                  <Badge variant="secondary" className="text-[10px]">
                    {formatDomain(session.domain)}
                  </Badge>
                  {session.post_dcs_score !== null && (
                    <Badge variant="pathC" className="font-mono text-[10px]">
                      <CheckCircle2 className="h-3 w-3" />
                      DCS {session.pre_dcs_score.toFixed(1)} →{" "}
                      {session.post_dcs_score.toFixed(1)} (
                      {formatDcsDelta(session.dcs_delta)})
                    </Badge>
                  )}
                </div>
                <h1 className="font-serif text-2xl font-medium leading-tight tracking-[-0.015em] text-[#1A1916]">
                  {session.title}
                </h1>
              </div>

              {/* Roundtable-First Mode Switcher & Actions */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center rounded-lg border border-[#E5E0D5] bg-[#F2EFE8] p-0.5">
                  <button
                    type="button"
                    onClick={() => setStudioMode("roundtable")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                      studioMode === "roundtable"
                        ? "bg-white text-[#1A1916] shadow-xs"
                        : "text-[#6E6A60] hover:text-[#1A1916]"
                    )}
                  >
                    <Swords className="h-3.5 w-3.5" />
                    3-Way Roundtable
                  </button>
                  <button
                    type="button"
                    onClick={() => setStudioMode("direct")}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer",
                      studioMode === "direct"
                        ? "bg-white text-[#1A1916] shadow-xs"
                        : "text-[#6E6A60] hover:text-[#1A1916]"
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    1-on-1 Chat
                  </button>
                </div>

                {/* Wrap Up & Audit CTA */}
                <Button
                  type="button"
                  variant={session.post_dcs_score !== null ? "outline" : "sage"}
                  size="sm"
                  onClick={() => setAuditOpen(true)}
                >
                  <ClipboardCheck className="h-3.5 w-3.5" />
                  {session.post_dcs_score !== null
                    ? "View / Edit Audit"
                    : "Wrap Up & Audit"}
                </Button>

                {/* 4D Memory Inspector Toggle */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setInspectorOpen((v) => !v)}
                  title={
                    inspectorOpen
                      ? "Hide 4D Memory Inspector"
                      : "Show 4D Memory Inspector"
                  }
                >
                  {inspectorOpen ? (
                    <PanelRightClose className="h-3.5 w-3.5" />
                  ) : (
                    <PanelRightOpen className="h-3.5 w-3.5" />
                  )}
                  <span className="hidden sm:inline">4D Memory</span>
                </Button>
              </div>
            </div>

            {/* Expandable Latent Tension & Audit Summary strip */}
            {(session.latent_tension || session.post_reflection) && (
              <div className="border-t border-[#EFEBE2] pt-2.5">
                <button
                  type="button"
                  onClick={() => setShowTensionBanner((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 text-left text-xs text-[#4A4740] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 truncate">
                    <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#9A671F]" />
                    <span className="font-medium text-[#1A1916]">
                      Latent Tension:
                    </span>
                    <span className="truncate text-[#6E6A60]">
                      {session.latent_tension || "Session synthesis notes"}
                    </span>
                  </span>
                  {showTensionBanner ? (
                    <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#8B8579]" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8B8579]" />
                  )}
                </button>
                {showTensionBanner && (
                  <div className="mt-2.5 grid gap-3 rounded-xl border border-[#EFEBE2] bg-[#FAF8F4] p-3 text-xs sm:grid-cols-2">
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#9A671F]">
                        Underlying Value Tension
                      </div>
                      <p className="mt-1 leading-relaxed text-[#2C2A26]">
                        {session.latent_tension}
                      </p>
                      {session.option_c_rationale && (
                        <p className="mt-2 text-[#2F6F5E]">
                          <strong>Option C Rationale:</strong>{" "}
                          {session.option_c_rationale}
                        </p>
                      )}
                    </div>
                    <div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E6A60]">
                        Decision Audit Snapshot
                      </div>
                      <p className="mt-1 text-[#2C2A26]">
                        Baseline:{" "}
                        <strong>{formatLeaning(session.pre_leaning)}</strong>{" "}
                        (DCS {session.pre_dcs_score.toFixed(1)})
                        {session.post_leaning && (
                          <>
                            {" → "}Now:{" "}
                            <strong>
                              {formatLeaning(session.post_leaning)}
                            </strong>{" "}
                            (DCS {session.post_dcs_score?.toFixed(1)})
                          </>
                        )}
                      </p>
                      {session.post_reflection && (
                        <p className="mt-1.5 italic font-serif text-[#4A4740]">
                          &ldquo;{session.post_reflection}&rdquo;
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {error && (
            <div className="flex items-center gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-4 py-3 text-xs text-[#B4533C]">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Incomplete / Errored Session Recovery */}
          {(session.status === "error" || sortedTwins.length === 0) && (
            <div className="rounded-2xl border border-[#E8C5BC] bg-[#FAF0ED] p-6 text-center space-y-3">
              <AlertCircle className="mx-auto h-7 w-7 text-[#B4533C]" />
              <h2 className="font-serif text-xl font-medium text-[#1A1916]">
                Twin synthesis did not finish cleanly
              </h2>
              <p className="mx-auto max-w-lg text-xs leading-relaxed text-[#6E3628]">
                {session.error_message ||
                  "One or more future twins were not generated. Check your LLM runtime settings and retry synthesis."}
              </p>
              <Button
                type="button"
                onClick={handleRegenerateSession}
                disabled={regeneratingSession}
              >
                <RefreshCw
                  className={cn(
                    "h-4 w-4",
                    regeneratingSession && "animate-spin"
                  )}
                />
                {regeneratingSession
                  ? "Regenerating Future Selves..."
                  : "Retry Twin Synthesis"}
              </Button>
            </div>
          )}

          {/* MAIN WORKSPACE */}
          {sortedTwins.length > 0 && activeTwin && (
            <>
              {studioMode === "roundtable" ? (
                /* DEFAULT: 3-WAY ROUNDTABLE MODE */
                <div className="grid gap-4 lg:grid-cols-12 items-start">
                  <div
                    className={cn(
                      "lg:h-[calc(100vh-195px)] lg:min-h-[620px]",
                      inspectorOpen ? "lg:col-span-8" : "lg:col-span-12"
                    )}
                  >
                    <RoundtablePane
                      sessionId={session.id}
                      latentTension={session.latent_tension}
                      twins={sortedTwins}
                      messages={roundtableMessages}
                      ttsEnabled={ttsEnabled}
                      inspectedTwinId={inspectorOpen ? activeTwin.id : null}
                      onMessageUpserted={handleMessageUpserted}
                      onInspectTwin={handleInspectFromRoundtable}
                      onTalkOneOnOne={handleTalkOneOnOneFromRoundtable}
                    />
                  </div>

                  {inspectorOpen && (
                    <div className="lg:col-span-4 lg:h-[calc(100vh-195px)] lg:min-h-[620px] flex flex-col gap-2.5">
                      <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-[#E5E0D5] bg-white p-1.5">
                        {sortedTwins.map((twin) => {
                          const meta = getPathMeta(twin.path_key);
                          const active = twin.id === activeTwin.id;
                          return (
                            <button
                              key={twin.id}
                              type="button"
                              onClick={() => handleSelectTwin(twin.id)}
                              className={cn(
                                "rounded-lg py-1.5 font-mono text-[11px] font-medium transition-colors cursor-pointer",
                                active
                                  ? "text-white"
                                  : "text-[#4A4740] hover:bg-[#F2EFE8]"
                              )}
                              style={
                                active
                                  ? { backgroundColor: meta.hex }
                                  : undefined
                              }
                            >
                              Path {twin.path_key}
                            </button>
                          );
                        })}
                      </div>
                      <div className="min-h-0 flex-1">
                        <MemoryInspector
                          twin={activeTwin}
                          focusedDimension={focusedDimension}
                          onClose={() => setInspectorOpen(false)}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* SECONDARY: 1-ON-1 CHAT STUDIO MODE */
                <div className="space-y-4">
                  {/* Path A / B / C Clean Switcher Bar */}
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {sortedTwins.map((twin) => {
                      const meta = getPathMeta(twin.path_key);
                      const selected = twin.id === activeTwin.id;
                      const msgCount = directCountByTwinId[twin.id] || 0;
                      return (
                        <button
                          key={twin.id}
                          type="button"
                          onClick={() => handleSelectTwin(twin.id)}
                          className={cn(
                            "flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer",
                            selected
                              ? "bg-white shadow-[0_2px_10px_rgba(26,25,22,0.06)] ring-2"
                              : "border-[#E5E0D5] bg-white/65 hover:bg-white hover:border-[#CFC8BA]"
                          )}
                          style={
                            selected
                              ? {
                                  borderColor: meta.hex,
                                  boxShadow: `0 0 0 2px ${meta.hex}22`,
                                }
                              : undefined
                          }
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-semibold"
                              style={{
                                backgroundColor: selected
                                  ? meta.hex
                                  : meta.tintHex,
                                color: selected ? "#F8F6F1" : meta.hex,
                              }}
                            >
                              {twin.path_key}
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="font-serif text-base font-medium text-[#1A1916] truncate">
                                  {twin.display_name}
                                </span>
                                <span className="font-mono text-[10px] text-[#8B8579] shrink-0">
                                  Age {twin.future_age}
                                </span>
                              </div>
                              <div className="truncate text-[11px] text-[#6E6A60]">
                                {twin.path_title}
                              </div>
                            </div>
                          </div>
                          {msgCount > 0 && (
                            <span className="shrink-0 rounded-full border border-[#E5E0D5] bg-[#FAF8F4] px-2 py-0.5 font-mono text-[10px] text-[#6E6A60]">
                              {msgCount}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* 3-Column 1-on-1 Reflective Studio Grid */}
                  <div className="grid gap-4 lg:grid-cols-12 items-start">
                    <div className="lg:col-span-3 space-y-3.5">
                      <TwinAvatarCard
                        twin={activeTwin}
                        isSpeaking={isSpeaking}
                        audioLevel={audioLevel}
                        avatarMode={avatarMode}
                        isThinking={isThinking}
                        onRegenerateAvatar={() =>
                          handleRegenerateAvatar(activeTwin.id)
                        }
                        isRegenerating={regeneratingTwinId === activeTwin.id}
                        cacheKey={avatarCacheKeys[activeTwin.id]}
                      />

                      {activePathThesis && (
                        <div className="rounded-2xl border border-[#E5E0D5] bg-white p-4 space-y-2">
                          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                            Path {activeTwin.path_key} Premise
                          </div>
                          <div className="font-serif text-sm font-medium text-[#1A1916]">
                            {activePathThesis.title}
                          </div>
                          {activePathThesis.description && (
                            <p className="text-xs leading-relaxed text-[#4A4740]">
                              {activePathThesis.description}
                            </p>
                          )}
                          {activePathThesis.rationale && (
                            <p className="border-t border-[#EFEBE2] pt-2 text-[11.5px] leading-relaxed text-[#2F6F5E]">
                              {activePathThesis.rationale}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    <div
                      className={cn(
                        "lg:h-[calc(100vh-230px)] lg:min-h-[600px]",
                        inspectorOpen ? "lg:col-span-5" : "lg:col-span-9"
                      )}
                    >
                      <ChatPane
                        sessionId={session.id}
                        twin={activeTwin}
                        messages={directMessagesForActiveTwin}
                        ttsEnabled={ttsEnabled}
                        onMessageUpserted={handleMessageUpserted}
                        onSpeakingStateChange={handleSpeakingStateChange}
                        onThinkingChange={setIsThinking}
                        onCitedDimensionsChange={setCitedDimensions}
                        onDimensionClick={(dim) => {
                          setInspectorOpen(true);
                          setFocusedDimension(dim);
                        }}
                      />
                    </div>

                    {inspectorOpen && (
                      <div className="lg:col-span-4 lg:h-[calc(100vh-230px)] lg:min-h-[600px]">
                        <MemoryInspector
                          twin={activeTwin}
                          citedDimensions={citedDimensions}
                          focusedDimension={focusedDimension}
                          onClose={() => setInspectorOpen(false)}
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {/* Post-Session Decision Audit Modal */}
          <DecisionAuditModal
            open={auditOpen}
            onOpenChange={setAuditOpen}
            session={session}
            onAuditCompleted={(updated) => setSession(updated)}
          />
        </div>
      )}
    </AppShell>
  );
}
