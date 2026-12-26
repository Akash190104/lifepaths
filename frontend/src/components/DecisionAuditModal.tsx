"use client";

import * as React from "react";
import {
  CheckCircle2,
  TrendingDown,
  TrendingUp,
  Minus,
  Sparkles,
  Scale,
} from "lucide-react";
import { submitDecisionAudit } from "@/lib/api";
import type {
  DimensionKey,
  LeaningOption,
  SessionDetailResponse,
} from "@/lib/types";
import {
  cn,
  computeDcsScore,
  describeDcsScore,
  DIMENSION_META,
  DIMENSION_ORDER,
  formatLeaning,
} from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";

interface DecisionAuditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  session: SessionDetailResponse;
  onAuditCompleted: (updated: SessionDetailResponse) => void;
}

const DCS_ITEMS = [
  {
    key: "informed" as const,
    label: "Informed",
    prompt:
      "I now feel well-informed about the realistic benefits, risks, and trade-offs of each trajectory.",
  },
  {
    key: "values" as const,
    label: "Values Clarity",
    prompt:
      "I am clear about which personal values and life textures matter most to me in this choice.",
  },
  {
    key: "support" as const,
    label: "Support & Grounding",
    prompt:
      "I feel grounded and less alone in weighing the hidden tensions behind this decision.",
  },
  {
    key: "uncertainty" as const,
    label: "Certainty",
    prompt:
      "I feel clear and steady about which direction—or concrete next experiment—I want to pursue.",
  },
];

const SCALE_LABELS = [
  "1 · Strongly Disagree",
  "2 · Disagree",
  "3 · Neutral",
  "4 · Agree",
  "5 · Strongly Agree",
];

export function DecisionAuditModal({
  open,
  onOpenChange,
  session,
  onAuditCompleted,
}: DecisionAuditModalProps) {
  const [postLeaning, setPostLeaning] = React.useState<LeaningOption>(
    (session.post_leaning as LeaningOption) ||
      (session.pre_leaning as LeaningOption) ||
      "undecided"
  );
  const [strength, setStrength] = React.useState<number>(
    session.post_leaning_strength ?? session.pre_leaning_strength ?? 60
  );
  const [informed, setInformed] = React.useState<number>(
    session.post_dcs_informed ?? Math.min(5, session.pre_dcs_informed + 1)
  );
  const [values, setValues] = React.useState<number>(
    session.post_dcs_values ?? Math.min(5, session.pre_dcs_values + 1)
  );
  const [support, setSupport] = React.useState<number>(
    session.post_dcs_support ?? Math.min(5, session.pre_dcs_support + 1)
  );
  const [uncertainty, setUncertainty] = React.useState<number>(
    session.post_dcs_uncertainty ?? Math.min(5, session.pre_dcs_uncertainty + 1)
  );
  const [optionCExpanded, setOptionCExpanded] = React.useState<boolean>(
    session.option_c_expanded_choice ?? true
  );
  const [mostValuableDim, setMostValuableDim] = React.useState<DimensionKey>(
    (session.most_valuable_dimension as DimensionKey) || "tradeoffs_and_regrets"
  );
  const [reflection, setReflection] = React.useState<string>(
    session.post_reflection ?? ""
  );
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const postDcs = computeDcsScore(informed, values, support, uncertainty);
  const preDcs = session.pre_dcs_score;
  const delta = Math.round((postDcs - preDcs) * 10) / 10;
  const postDesc = describeDcsScore(postDcs);

  const leaningChoices: Array<{
    value: LeaningOption;
    label: string;
    detail: string;
    accent: string;
  }> = [
    {
      value: "A",
      label: "Path A",
      detail: session.option_a_title,
      accent: "#2B4C7E",
    },
    {
      value: "B",
      label: "Path B",
      detail: session.option_b_title,
      accent: "#B4533C",
    },
    {
      value: "C",
      label: "Path C · Novel",
      detail: session.option_c_title || "Novel Synthesis",
      accent: "#2F6F5E",
    },
    {
      value: "undecided",
      label: "Still Undecided",
      detail: "Holding tension open deliberately",
      accent: "#6E6A60",
    },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const updated = await submitDecisionAudit(session.id, {
        post_leaning: postLeaning,
        post_leaning_strength: strength,
        post_dcs_informed: informed,
        post_dcs_values: values,
        post_dcs_support: support,
        post_dcs_uncertainty: uncertainty,
        post_reflection: reflection.trim(),
        option_c_expanded_choice: optionCExpanded,
        most_valuable_dimension: mostValuableDim,
      });
      onAuditCompleted(updated);
      onOpenChange(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save decision audit."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const dcsValues = { informed, values, support, uncertainty };
  const setDcsValue = (
    key: "informed" | "values" | "support" | "uncertainty",
    val: number
  ) => {
    if (key === "informed") setInformed(val);
    if (key === "values") setValues(val);
    if (key === "support") setSupport(val);
    if (key === "uncertainty") setUncertainty(val);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Badge variant="amber" className="font-mono text-[10px]">
              PRE vs. POST DECISION AUDIT
            </Badge>
            <span className="font-mono text-[11px] text-[#6E6A60]">
              T + {session.horizon_years}Y Horizon
            </span>
          </div>
          <DialogTitle>Record Your Post-Session Clarity &amp; Shift</DialogTitle>
          <DialogDescription>
            Compare your post-reflection Decisional Conflict Scale (0–100, lower is clearer) against your pre-session baseline before meeting your future selves.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Live Pre vs. Post Comparison Banner */}
          <div className="grid gap-3 rounded-xl border border-[#E5E0D5] bg-white p-4 sm:grid-cols-3">
            <div className="space-y-1">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E6A60]">
                Pre-Session Baseline
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-semibold text-[#1A1916]">
                  {preDcs.toFixed(1)}
                </span>
                <span className="text-xs text-[#6E6A60]">/ 100 DCS</span>
              </div>
              <div className="text-xs text-[#4A4740]">
                Leaning: <strong>{formatLeaning(session.pre_leaning)}</strong> (
                {session.pre_leaning_strength}%)
              </div>
            </div>

            <div className="space-y-1 border-t border-[#EFEBE2] pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E6A60]">
                Post-Session Score
              </div>
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-semibold text-[#1A1916]">
                  {postDcs.toFixed(1)}
                </span>
                <Badge
                  variant={
                    postDesc.tone === "sage"
                      ? "pathC"
                      : postDesc.tone === "amber"
                        ? "amber"
                        : "pathB"
                  }
                  className="text-[10px]"
                >
                  {postDesc.label}
                </Badge>
              </div>
              <div className="text-xs text-[#4A4740]">
                Now: <strong>{formatLeaning(postLeaning)}</strong> ({strength}%)
              </div>
            </div>

            <div className="space-y-1 border-t border-[#EFEBE2] pt-3 sm:border-l sm:border-t-0 sm:pl-4 sm:pt-0">
              <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E6A60]">
                Decisional Conflict Delta
              </div>
              <div
                className={cn(
                  "flex items-center gap-1.5 font-mono text-2xl font-semibold",
                  delta < 0
                    ? "text-[#2F6F5E]"
                    : delta > 0
                      ? "text-[#9A671F]"
                      : "text-[#6E6A60]"
                )}
              >
                {delta < 0 ? (
                  <TrendingDown className="h-5 w-5" />
                ) : delta > 0 ? (
                  <TrendingUp className="h-5 w-5" />
                ) : (
                  <Minus className="h-5 w-5" />
                )}
                <span>
                  {delta > 0 ? `+${delta.toFixed(1)}` : delta.toFixed(1)}
                </span>
              </div>
              <div className="text-xs text-[#6E6A60]">
                {delta < 0
                  ? `${Math.abs(delta).toFixed(1)} pts conflict reduced`
                  : delta > 0
                    ? "Productive tension surfaced"
                    : "Unchanged from baseline"}
              </div>
            </div>
          </div>

          {/* Post-Session Leaning */}
          <div className="space-y-2.5">
            <label className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4740]">
              1. Current Leaning After Reflection
            </label>
            <div className="grid gap-2 sm:grid-cols-2">
              {leaningChoices.map((choice) => {
                const selected = postLeaning === choice.value;
                return (
                  <button
                    key={choice.value}
                    type="button"
                    onClick={() => setPostLeaning(choice.value)}
                    className={cn(
                      "rounded-xl border p-3 text-left transition-all cursor-pointer",
                      selected
                        ? "border-[#1A1916] bg-white ring-1 ring-[#1A1916]/15"
                        : "border-[#E5E0D5] bg-white/70 hover:bg-white"
                    )}
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: choice.accent }}
                      />
                      <span className="text-xs font-semibold text-[#1A1916]">
                        {choice.label}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-xs text-[#6E6A60]">
                      {choice.detail}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="rounded-xl border border-[#E5E0D5] bg-white px-4 py-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#4A4740]">
                  Conviction / Leaning Strength
                </span>
                <span className="font-mono font-semibold text-[#1A1916]">
                  {strength}%
                </span>
              </div>
              <Slider
                value={[strength]}
                onValueChange={(v) => setStrength(v[0] ?? 50)}
                min={0}
                max={100}
                step={5}
              />
            </div>
          </div>

          <Separator />

          {/* 4-Item Post DCS */}
          <div className="space-y-3">
            <label className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4740]">
              2. Post-Session Decisional Conflict Scale (1–5)
            </label>
            <div className="space-y-2.5">
              {DCS_ITEMS.map((item) => {
                const current = dcsValues[item.key];
                return (
                  <div
                    key={item.key}
                    className="rounded-xl border border-[#E5E0D5] bg-white p-3.5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#1A1916]">
                          {item.label}
                        </div>
                        <p className="text-xs text-[#6E6A60]">{item.prompt}</p>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-medium text-[#4A4740]">
                        {SCALE_LABELS[current - 1]}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setDcsValue(item.key, n)}
                          className={cn(
                            "rounded-lg border py-1.5 font-mono text-xs font-medium transition-all cursor-pointer",
                            current === n
                              ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                              : "border-[#E5E0D5] bg-[#FAF8F4] text-[#4A4740] hover:border-[#CFC8BA]"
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
          </div>

          <Separator />

          {/* Option C & 4D Dimension Evaluation */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-[#BDD9D0] bg-[#EDF5F2]/60 p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#2F6F5E]">
                <Sparkles className="h-4 w-4" />
                Option C Choice Expansion
              </div>
              <p className="text-xs leading-relaxed text-[#38574E]">
                Did synthesizing{" "}
                <strong>{session.option_c_title || "Path C"}</strong> expand
                your perceived options beyond the original A vs. B framing?
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setOptionCExpanded(true)}
                  className={cn(
                    "rounded-lg border py-2 text-xs font-medium transition-colors cursor-pointer",
                    optionCExpanded
                      ? "border-[#2F6F5E] bg-[#2F6F5E] text-white"
                      : "border-[#BDD9D0] bg-white text-[#2F6F5E]"
                  )}
                >
                  Yes, it expanded
                </button>
                <button
                  type="button"
                  onClick={() => setOptionCExpanded(false)}
                  className={cn(
                    "rounded-lg border py-2 text-xs font-medium transition-colors cursor-pointer",
                    !optionCExpanded
                      ? "border-[#1A1916] bg-[#1A1916] text-white"
                      : "border-[#E5E0D5] bg-white text-[#4A4740]"
                  )}
                >
                  No, stayed A / B
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-[#E5E0D5] bg-white p-3.5 space-y-2.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1916]">
                <Scale className="h-4 w-4 text-[#9A671F]" />
                Most Valuable Memory Dimension
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {DIMENSION_ORDER.map((dimKey) => {
                  const meta = DIMENSION_META[dimKey];
                  const selected = mostValuableDim === dimKey;
                  return (
                    <button
                      key={dimKey}
                      type="button"
                      onClick={() => setMostValuableDim(dimKey)}
                      className={cn(
                        "rounded-lg border px-2.5 py-2 text-left text-[11px] font-medium transition-all cursor-pointer",
                        selected
                          ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                          : "border-[#E5E0D5] bg-[#FAF8F4] text-[#4A4740] hover:border-[#CFC8BA]"
                      )}
                    >
                      {meta.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Post Reflection */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4740]">
              3. Closing Reflection Note
            </label>
            <Textarea
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              placeholder="What shifted after speaking with your three future selves? Which trade-off felt most real, and what concrete next step will you take?"
              rows={3}
            />
          </div>

          {error && (
            <div className="rounded-lg border border-[#E8C5BC] bg-[#FAF0ED] px-3 py-2 text-xs text-[#B4533C]">
              {error}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="sage" disabled={submitting}>
              <CheckCircle2 className="h-4 w-4" />
              {submitting ? "Recording Audit..." : "Save Decision Audit"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
