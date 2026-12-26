"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Sparkles,
  ArrowRight,
  Clock,
  Scale,
  AlertCircle,
  Loader2,
  CheckCircle2,
  Wand2,
  ChevronDown,
  ChevronUp,
  Pencil,
} from "lucide-react";
import {
  createSession,
  createSessionStream,
  getProfile,
  mediaUrl,
  previewOptionC,
} from "@/lib/api";
import type {
  CreateSessionPayload,
  HorizonYears,
  OptionCSynthesisResult,
  PreLeaningOption,
  SessionDetailResponse,
  TwinResponse,
} from "@/lib/types";
import {
  cn,
  computeDcsScore,
  describeDcsScore,
  formatDomain,
  getPathMeta,
} from "@/lib/utils";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";

const HORIZONS: HorizonYears[] = [5, 10, 30];

const PRE_DCS_QUESTIONS = [
  {
    key: "informed" as const,
    label: "Informed",
    prompt:
      "I feel informed about the realistic upsides and trade-offs of each path.",
  },
  {
    key: "values" as const,
    label: "Values Clarity",
    prompt: "I am clear about which personal values matter most here.",
  },
  {
    key: "support" as const,
    label: "Support & Grounding",
    prompt: "I feel grounded and supported in weighing this decision.",
  },
  {
    key: "uncertainty" as const,
    label: "Certainty",
    prompt: "I feel steady about which direction is right for me.",
  },
];

export default function NewDecisionPage() {
  const router = useRouter();
  const [userAge, setUserAge] = React.useState<number>(28);
  const currentYear = new Date().getFullYear();

  // Core Quick Start fields
  const [title, setTitle] = React.useState("");
  const [context, setContext] = React.useState("");
  const [horizonYears, setHorizonYears] = React.useState<HorizonYears>(10);
  const [optionATitle, setOptionATitle] = React.useState("");
  const [optionADesc, setOptionADesc] = React.useState("");
  const [optionBTitle, setOptionBTitle] = React.useState("");
  const [optionBDesc, setOptionBDesc] = React.useState("");

  // Optional inline Novel Option C preview
  const [optionCPreview, setOptionCPreview] =
    React.useState<OptionCSynthesisResult | null>(null);
  const [previewingC, setPreviewingC] = React.useState(false);
  const [previewCError, setPreviewCError] = React.useState<string | null>(null);
  const [customizeOptionC, setCustomizeOptionC] = React.useState(false);
  const [customOptionCTitle, setCustomOptionCTitle] = React.useState("");
  const [customOptionCDesc, setCustomOptionCDesc] = React.useState("");

  // Optional Pre-Session Baseline Audit (collapsed by default!)
  const [showBaselineAudit, setShowBaselineAudit] = React.useState(false);
  const [preLeaning, setPreLeaning] =
    React.useState<PreLeaningOption>("undecided");
  const [preStrength, setPreStrength] = React.useState(50);
  const [dcsInformed, setDcsInformed] = React.useState(3);
  const [dcsValues, setDcsValues] = React.useState(3);
  const [dcsSupport, setDcsSupport] = React.useState(3);
  const [dcsUncertainty, setDcsUncertainty] = React.useState(2);
  const [preNotes, setPreNotes] = React.useState("");

  // Synthesis SSE state
  const [synthesizing, setSynthesizing] = React.useState(false);
  const [statusLogs, setStatusLogs] = React.useState<string[]>([]);
  const [progressPct, setProgressPct] = React.useState(8);
  const [streamOptionC, setStreamOptionC] =
    React.useState<OptionCSynthesisResult | null>(null);
  const [readyTwins, setReadyTwins] = React.useState<TwinResponse[]>([]);
  const [completedSession, setCompletedSession] =
    React.useState<SessionDetailResponse | null>(null);
  const [submitError, setSubmitError] = React.useState<string | null>(null);

  const abortRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    getProfile()
      .then((p) => {
        if (typeof p.age === "number" && p.age >= 16) setUserAge(p.age);
      })
      .catch(() => {});
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const baselineDcs = computeDcsScore(
    dcsInformed,
    dcsValues,
    dcsSupport,
    dcsUncertainty
  );
  const dcsDesc = describeDcsScore(baselineDcs);

  const canLaunch =
    title.trim().length >= 3 &&
    optionATitle.trim().length >= 2 &&
    optionBTitle.trim().length >= 2;

  const handlePreviewOptionC = async () => {
    if (!canLaunch || previewingC) return;
    setPreviewingC(true);
    setPreviewCError(null);
    try {
      const res = await previewOptionC({
        title: title.trim(),
        context: context.trim(),
        horizon_years: horizonYears,
        option_a_title: optionATitle.trim(),
        option_a_description: optionADesc.trim(),
        option_b_title: optionBTitle.trim(),
        option_b_description: optionBDesc.trim(),
      });
      setOptionCPreview(res);
      setCustomOptionCTitle(res.option_c_title);
      setCustomOptionCDesc(res.option_c_description);
    } catch (err) {
      setPreviewCError(
        err instanceof Error
          ? err.message
          : "Could not preview Option C right now."
      );
    } finally {
      setPreviewingC(false);
    }
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canLaunch || synthesizing) {
      setSubmitError(
        "Enter a decision title along with Option A and Option B to begin."
      );
      return;
    }

    const payload: CreateSessionPayload = {
      title: title.trim(),
      context: context.trim(),
      horizon_years: horizonYears,
      option_a_title: optionATitle.trim(),
      option_a_description: optionADesc.trim(),
      option_b_title: optionBTitle.trim(),
      option_b_description: optionBDesc.trim(),
      pre_leaning: preLeaning,
      pre_leaning_strength: preStrength,
      pre_dcs_informed: dcsInformed,
      pre_dcs_values: dcsValues,
      pre_dcs_support: dcsSupport,
      pre_dcs_uncertainty: dcsUncertainty,
      pre_notes: preNotes.trim(),
      custom_option_c_title:
        customizeOptionC && customOptionCTitle.trim()
          ? customOptionCTitle.trim()
          : optionCPreview?.option_c_title || null,
      custom_option_c_description:
        customizeOptionC && customOptionCDesc.trim()
          ? customOptionCDesc.trim()
          : optionCPreview?.option_c_description || null,
    };

    setSynthesizing(true);
    setSubmitError(null);
    setCompletedSession(null);
    setReadyTwins([]);
    setStreamOptionC(optionCPreview);
    setProgressPct(10);
    setStatusLogs(["Uncovering latent tension & Option C..."]);

    const controller = new AbortController();
    abortRef.current = controller;

    let receivedAnyEvent = false;
    let finishedSession: SessionDetailResponse | null = null;
    let streamErrored = false;

    try {
      await createSessionStream(
        payload,
        {
          onStatus: (ev) => {
            receivedAnyEvent = true;
            const msg = ev.message || ev.detail || ev.step || ev.stage;
            if (msg) {
              setStatusLogs((prev) =>
                prev[prev.length - 1] === msg ? prev : [...prev, msg]
              );
            }
            if (typeof ev.progress === "number") {
              setProgressPct(Math.max(10, Math.min(96, ev.progress)));
            } else {
              setProgressPct((p) => Math.min(92, p + 12));
            }
          },
          onOptionC: (res) => {
            receivedAnyEvent = true;
            setStreamOptionC(res);
            setProgressPct((p) => Math.max(p, 30));
            setStatusLogs((prev) => [
              ...prev,
              `Option C synthesized: "${res.option_c_title}"`,
            ]);
          },
          onTwinReady: (twin) => {
            receivedAnyEvent = true;
            setReadyTwins((prev) => {
              const filtered = prev.filter((t) => t.id !== twin.id);
              return [...filtered, twin].sort((a, b) =>
                a.path_key.localeCompare(b.path_key)
              );
            });
            setProgressPct((p) => Math.min(95, Math.max(p + 20, 48)));
            setStatusLogs((prev) => [
              ...prev,
              `Path ${twin.path_key} ready — ${twin.display_name} (${twin.future_year}, Age ${twin.future_age})`,
            ]);
          },
          onComplete: (sess) => {
            receivedAnyEvent = true;
            finishedSession = sess;
            setCompletedSession(sess);
            setReadyTwins(sess.twins || []);
            setProgressPct(100);
            setStatusLogs((prev) => [
              ...prev,
              "All three future selves seated. Opening roundtable...",
            ]);
            setTimeout(() => {
              router.push(`/session/${sess.id}`);
            }, 550);
          },
          onError: (errMsg) => {
            receivedAnyEvent = true;
            streamErrored = true;
            setSubmitError(errMsg);
          },
        },
        controller.signal
      );

      if (!receivedAnyEvent && !streamErrored) {
        setStatusLogs((prev) => [
          ...prev,
          "Switching to direct synthesis request...",
        ]);
        const sess = await createSession(payload);
        finishedSession = sess;
        setCompletedSession(sess);
        setReadyTwins(sess.twins || []);
        setProgressPct(100);
        router.push(`/session/${sess.id}`);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setSynthesizing(false);
        return;
      }
      if (!receivedAnyEvent) {
        try {
          setStatusLogs((prev) => [
            ...prev,
            "Stream interrupted — running fallback synthesis...",
          ]);
          const sess = await createSession(payload);
          finishedSession = sess;
          setCompletedSession(sess);
          setReadyTwins(sess.twins || []);
          setProgressPct(100);
          router.push(`/session/${sess.id}`);
          return;
        } catch (fallbackErr) {
          setSubmitError(
            fallbackErr instanceof Error
              ? fallbackErr.message
              : "Failed to synthesize roundtable."
          );
        }
      } else {
        setSubmitError(
          err instanceof Error
            ? err.message
            : "Synthesis stream encountered an error."
        );
      }
    } finally {
      if (!finishedSession) {
        setSynthesizing(false);
      }
      abortRef.current = null;
    }
  };

  const dcsState = {
    informed: dcsInformed,
    values: dcsValues,
    support: dcsSupport,
    uncertainty: dcsUncertainty,
  };
  const setDcsByKey = (
    key: "informed" | "values" | "support" | "uncertainty",
    val: number
  ) => {
    if (key === "informed") setDcsInformed(val);
    if (key === "values") setDcsValues(val);
    if (key === "support") setDcsSupport(val);
    if (key === "uncertainty") setDcsUncertainty(val);
  };

  // LIVE SYNTHESIS THEATRE VIEW
  if (synthesizing || completedSession) {
    return (
      <AppShell>
        <div className="mx-auto max-w-4xl space-y-6 py-4 pb-16">
          <div className="space-y-2 text-center">
            <Badge variant="pathC" className="font-mono text-[10px]">
              SYNTHESIZING T + {horizonYears}Y ROUNDTABLE
            </Badge>
            <h1 className="font-serif text-3xl font-medium text-[#1A1916]">
              {title}
            </h1>
            <p className="text-sm text-[#6E6A60]">
              Grounding Path A, Path B, and Novel Option C in four
              autobiographical memory dimensions—including trade-offs &amp;
              regrets.
            </p>
          </div>

          <Card>
            <CardContent className="p-5 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-2 font-medium text-[#1A1916]">
                  {completedSession ? (
                    <CheckCircle2 className="h-4 w-4 text-[#2F6F5E]" />
                  ) : (
                    <Loader2 className="h-4 w-4 animate-spin text-[#2F6F5E]" />
                  )}
                  {statusLogs[statusLogs.length - 1] || "Synthesizing..."}
                </span>
                <span className="font-mono text-[#6E6A60]">
                  {Math.round(progressPct)}%
                </span>
              </div>
              <Progress
                value={progressPct}
                indicatorClassName="bg-[#2F6F5E]"
              />

              {streamOptionC && (
                <div className="rounded-xl border border-[#BDD9D0] bg-[#EDF5F2]/75 p-4 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="pathC" className="text-[10px]">
                      Path C · Novel Synthesis
                    </Badge>
                    <span className="font-mono text-[10.5px] text-[#2F6F5E]">
                      {formatDomain(streamOptionC.domain)}
                    </span>
                  </div>
                  <div className="font-serif text-lg font-medium text-[#1A1916]">
                    {streamOptionC.option_c_title}
                  </div>
                  <p className="text-xs leading-relaxed text-[#38574E]">
                    {streamOptionC.option_c_description}
                  </p>
                  {streamOptionC.latent_tension && (
                    <p className="pt-1 text-[11px] text-[#2F6F5E]">
                      <strong>Latent tension:</strong>{" "}
                      {streamOptionC.latent_tension}
                    </p>
                  )}
                </div>
              )}

              {/* 3-Twin Reveal Grid */}
              <div className="grid gap-3.5 sm:grid-cols-3 pt-1">
                {(["A", "B", "C"] as const).map((key) => {
                  const meta = getPathMeta(key);
                  const twin = readyTwins.find((t) => t.path_key === key);
                  const portrait = mediaUrl(twin?.portrait_url);
                  return (
                    <div
                      key={key}
                      className={cn(
                        "rounded-xl border p-4 transition-all",
                        twin
                          ? "bg-white shadow-xs"
                          : "border-dashed border-[#D8D1C4] bg-[#FAF8F4]"
                      )}
                      style={twin ? { borderColor: meta.borderHex } : undefined}
                    >
                      <div className="flex items-center justify-between gap-2 pb-2.5">
                        <Badge
                          variant={meta.badgeVariant}
                          className="text-[10px]"
                        >
                          Path {key}
                        </Badge>
                        {twin ? (
                          <CheckCircle2 className="h-4 w-4 text-[#2F6F5E]" />
                        ) : (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9C9689]" />
                        )}
                      </div>

                      {twin ? (
                        <div className="space-y-2.5">
                          <div className="flex items-center gap-2.5">
                            <div
                              className="h-10 w-10 shrink-0 overflow-hidden rounded-full border flex items-center justify-center font-serif text-sm font-medium"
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
                            <div className="min-w-0">
                              <div className="font-serif text-base font-medium text-[#1A1916] truncate">
                                {twin.display_name}
                              </div>
                              <div className="font-mono text-[10px] text-[#6E6A60]">
                                {twin.future_year} · Age {twin.future_age}
                              </div>
                            </div>
                          </div>
                          <p className="text-xs text-[#4A4740] line-clamp-2">
                            {twin.future_role}
                          </p>
                          <div className="font-mono text-[10px] text-[#9A671F]">
                            4D memories &amp; regrets ready
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2 py-2">
                          <div className="h-3.5 w-2/3 animate-pulse rounded bg-[#E8E2D6]" />
                          <div className="h-3 w-full animate-pulse rounded bg-[#EFEBE2]" />
                          <p className="pt-1 text-[11px] text-[#8B8579]">
                            Synthesizing Path {key} memories...
                          </p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {statusLogs.length > 1 && (
                <div className="rounded-xl border border-[#EFEBE2] bg-[#FAF8F4] p-3 font-mono text-[11px] text-[#6E6A60] space-y-1 max-h-28 overflow-y-auto">
                  {statusLogs.map((log, i) => (
                    <div key={i} className="flex items-start gap-2">
                      <span className="text-[#9C9689]">
                        {String(i + 1).padStart(2, "0")}
                      </span>
                      <span>{log}</span>
                    </div>
                  ))}
                </div>
              )}

              {submitError && (
                <div className="flex items-start justify-between gap-3 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] p-3.5 text-xs text-[#B4533C]">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>{submitError}</span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSynthesizing(false)}
                  >
                    Back
                  </Button>
                </div>
              )}

              {completedSession && (
                <div className="flex justify-end pt-2">
                  <Button
                    type="button"
                    variant="sage"
                    onClick={() =>
                      router.push(`/session/${completedSession.id}`)
                    }
                  >
                    Open 3-Way Roundtable
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </AppShell>
    );
  }

  // FRICTIONLESS 1-SCREEN QUICK START CARD
  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6 pb-16">
        <div className="space-y-1.5">
          <h1 className="font-serif text-3xl font-medium tracking-[-0.02em] text-[#1A1916]">
            New 3-Way Roundtable
          </h1>
          <p className="text-sm text-[#6E6A60]">
            Name the crossroads and two competing paths. We&apos;ll synthesize a
            novel third option and bring all three future selves to the table.
          </p>
        </div>

        <form onSubmit={handleCreateSession} className="space-y-4">
          <Card>
            <CardContent className="p-5 sm:p-6 space-y-5">
              {/* 1. Decision Title + Optional Brief Context */}
              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#1A1916]">
                    What decision are you weighing?{" "}
                    <span className="text-[#B4533C]">*</span>
                  </label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Leave staff engineering to build an independent company?"
                    className="h-10 text-sm"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#6E6A60]">
                    Brief context{" "}
                    <span className="font-normal text-[#9C9689]">
                      (optional — stakes, constraints, or timing)
                    </span>
                  </label>
                  <Textarea
                    value={context}
                    onChange={(e) => setContext(e.target.value)}
                    placeholder="What makes this choice genuinely hard right now?"
                    rows={2}
                    className="min-h-[68px]"
                  />
                </div>
              </div>

              {/* 2. Option A & Option B Side-by-Side */}
              <div className="grid gap-3.5 sm:grid-cols-2">
                <div className="rounded-xl border border-[#C5D4E8] bg-[#EEF3F9]/45 p-3.5 space-y-2.5">
                  <Badge variant="pathA" className="text-[10px]">
                    Option A
                  </Badge>
                  <Input
                    value={optionATitle}
                    onChange={(e) => setOptionATitle(e.target.value)}
                    placeholder="e.g. Stay on the Principal track"
                    required
                  />
                  <Input
                    value={optionADesc}
                    onChange={(e) => setOptionADesc(e.target.value)}
                    placeholder="Optional 1-line detail..."
                    className="text-xs bg-white/90"
                  />
                </div>

                <div className="rounded-xl border border-[#E8C5BC] bg-[#FAF0ED]/45 p-3.5 space-y-2.5">
                  <Badge variant="pathB" className="text-[10px]">
                    Option B
                  </Badge>
                  <Input
                    value={optionBTitle}
                    onChange={(e) => setOptionBTitle(e.target.value)}
                    placeholder="e.g. Co-found a seed-stage startup"
                    required
                  />
                  <Input
                    value={optionBDesc}
                    onChange={(e) => setOptionBDesc(e.target.value)}
                    placeholder="Optional 1-line detail..."
                    className="text-xs bg-white/90"
                  />
                </div>
              </div>

              {/* 3. Horizon Segmented Buttons */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1A1916]">
                    <Clock className="h-3.5 w-3.5 text-[#6E6A60]" />
                    Horizon
                  </label>
                  <span className="font-mono text-[11px] text-[#6E6A60]">
                    Meet yourself in {currentYear + horizonYears} (Age{" "}
                    {userAge + horizonYears})
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#E5E0D5] bg-[#F2EFE8] p-1">
                  {HORIZONS.map((years) => {
                    const active = horizonYears === years;
                    return (
                      <button
                        key={years}
                        type="button"
                        onClick={() => setHorizonYears(years)}
                        className={cn(
                          "flex flex-col items-center justify-center rounded-lg py-2 px-2 transition-all cursor-pointer",
                          active
                            ? "bg-white text-[#1A1916] shadow-xs"
                            : "text-[#6E6A60] hover:text-[#1A1916]"
                        )}
                      >
                        <span className="text-xs font-semibold">
                          {years} years
                        </span>
                        <span className="font-mono text-[10px] text-[#8B8579]">
                          {currentYear + years} · Age {userAge + years}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 4. Optional Inline Preview Novel Option C */}
              <div className="rounded-xl border border-[#BDD9D0] bg-[#EDF5F2]/50 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sparkles className="h-3.5 w-3.5 text-[#2F6F5E] shrink-0" />
                    <span className="text-xs font-medium text-[#2F6F5E]">
                      Novel Option C{" "}
                      <span className="font-normal text-[#38574E]">
                        — auto-synthesized when you start, or preview now
                      </span>
                    </span>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 border-[#BDD9D0] bg-white text-[11px] text-[#2F6F5E] hover:bg-[#EDF5F2]"
                    disabled={!canLaunch || previewingC}
                    onClick={handlePreviewOptionC}
                  >
                    {previewingC ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" />
                        Synthesizing...
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-3 w-3" />
                        {optionCPreview
                          ? "Re-preview Option C"
                          : "Preview Novel Option C"}
                      </>
                    )}
                  </Button>
                </div>

                {previewCError && (
                  <div className="flex items-start gap-2 rounded-lg border border-[#E8C5BC] bg-white px-3 py-2 text-xs text-[#B4533C]">
                    <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                    <span>{previewCError}</span>
                  </div>
                )}

                {optionCPreview && (
                  <div className="rounded-lg border border-[#BDD9D0] bg-white p-3.5 space-y-2">
                    {optionCPreview.latent_tension && (
                      <div className="text-[11px] text-[#4A4740]">
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#9A671F]">
                          Latent tension:{" "}
                        </span>
                        {optionCPreview.latent_tension}
                      </div>
                    )}
                    <div className="font-serif text-base font-medium text-[#1A1916]">
                      {optionCPreview.option_c_title}
                    </div>
                    <p className="text-xs leading-relaxed text-[#2C2A26]">
                      {optionCPreview.option_c_description}
                    </p>
                    <div className="flex items-center justify-between border-t border-[#EFEBE2] pt-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#2F6F5E] cursor-pointer">
                        <Pencil className="h-3 w-3" />
                        Edit Option C
                        <Switch
                          checked={customizeOptionC}
                          onCheckedChange={setCustomizeOptionC}
                        />
                      </label>
                      <span className="font-mono text-[10px] text-[#8B8579]">
                        {formatDomain(optionCPreview.domain)}
                      </span>
                    </div>
                    {customizeOptionC && (
                      <div className="grid gap-2 pt-1">
                        <Input
                          value={customOptionCTitle}
                          onChange={(e) =>
                            setCustomOptionCTitle(e.target.value)
                          }
                          placeholder="Custom Option C title..."
                          className="text-xs"
                        />
                        <Textarea
                          value={customOptionCDesc}
                          onChange={(e) => setCustomOptionCDesc(e.target.value)}
                          placeholder="Custom Option C description..."
                          rows={2}
                          className="text-xs min-h-[60px]"
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Optional Collapsed Pre-Session Baseline Check-In */}
              <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4]/70">
                <button
                  type="button"
                  onClick={() => setShowBaselineAudit((v) => !v)}
                  className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-xs font-medium text-[#4A4740] hover:text-[#1A1916] cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2">
                    <Scale className="h-3.5 w-3.5 text-[#9A671F]" />
                    Optional: Record baseline leaning &amp; decisional conflict
                    (for pre/post comparison)
                  </span>
                  <span className="inline-flex items-center gap-2 shrink-0">
                    {showBaselineAudit && (
                      <Badge
                        variant={
                          dcsDesc.tone === "sage"
                            ? "pathC"
                            : dcsDesc.tone === "amber"
                              ? "amber"
                              : "pathB"
                        }
                        className="font-mono text-[10px]"
                      >
                        DCS {baselineDcs.toFixed(1)}
                      </Badge>
                    )}
                    {showBaselineAudit ? (
                      <ChevronUp className="h-4 w-4 text-[#8B8579]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#8B8579]" />
                    )}
                  </span>
                </button>

                {showBaselineAudit && (
                  <div className="border-t border-[#E5E0D5] px-4 py-4 space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[#4A4740]">
                          Current Leaning
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: "A", label: "Path A" },
                              { id: "undecided", label: "Undecided" },
                              { id: "B", label: "Path B" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setPreLeaning(opt.id)}
                              className={cn(
                                "rounded-lg border py-2 text-xs font-medium transition-colors cursor-pointer",
                                preLeaning === opt.id
                                  ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                                  : "border-[#E5E0D5] bg-white text-[#4A4740]"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-2 rounded-lg border border-[#EFEBE2] bg-white p-3">
                        <div className="flex justify-between text-xs">
                          <span className="text-[#4A4740]">Strength</span>
                          <span className="font-mono font-semibold">
                            {preStrength}%
                          </span>
                        </div>
                        <Slider
                          value={[preStrength]}
                          onValueChange={(v) => setPreStrength(v[0] ?? 50)}
                          min={0}
                          max={100}
                          step={5}
                        />
                      </div>
                    </div>

                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {PRE_DCS_QUESTIONS.map((item) => {
                        const val = dcsState[item.key];
                        return (
                          <div
                            key={item.key}
                            className="rounded-lg border border-[#E5E0D5] bg-white p-3 space-y-2"
                          >
                            <div className="flex justify-between text-xs">
                              <span className="font-semibold text-[#1A1916]">
                                {item.label}
                              </span>
                              <span className="font-mono text-[11px] text-[#6E6A60]">
                                {val}/5
                              </span>
                            </div>
                            <p className="text-[11px] text-[#6E6A60]">
                              {item.prompt}
                            </p>
                            <div className="grid grid-cols-5 gap-1">
                              {[1, 2, 3, 4, 5].map((n) => (
                                <button
                                  key={n}
                                  type="button"
                                  onClick={() => setDcsByKey(item.key, n)}
                                  className={cn(
                                    "rounded border py-1 font-mono text-xs cursor-pointer",
                                    val === n
                                      ? "border-[#1A1916] bg-[#1A1916] text-white"
                                      : "border-[#E5E0D5] bg-[#FAF8F4] text-[#4A4740]"
                                  )}
                                >
                                  {n}
                                </button>
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <Input
                      value={preNotes}
                      onChange={(e) => setPreNotes(e.target.value)}
                      placeholder="Optional baseline note before speaking with your future selves..."
                      className="bg-white text-xs"
                    />
                  </div>
                )}
              </div>

              {submitError && (
                <div className="flex items-center gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-3.5 py-2.5 text-xs text-[#B4533C]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* Primary Launch CTA */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="text-xs text-[#6E6A60]">
                  Streams live Path A, B &amp; C synthesis directly into your
                  roundtable.
                </span>
                <Button
                  type="submit"
                  size="lg"
                  disabled={!canLaunch || synthesizing}
                >
                  Synthesize Twins &amp; Open Roundtable
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </form>
      </div>
    </AppShell>
  );
}
