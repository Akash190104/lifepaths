"use client";

import * as React from "react";
import {
  ChevronDown,
  ChevronRight,
  Eye,
  Heart,
  Compass,
  Scale,
  Clock,
  BookMarked,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import type { DimensionKey, TwinResponse } from "@/lib/types";
import {
  cn,
  DIMENSION_META,
  DIMENSION_ORDER,
  getPathMeta,
  normalizeDimensionKey,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";

interface MemoryInspectorProps {
  twin: TwinResponse;
  citedDimensions?: string[];
  focusedDimension?: DimensionKey | null;
  onClose?: () => void;
  className?: string;
}

function DimensionIcon({
  dimension,
  className,
}: {
  dimension: DimensionKey;
  className?: string;
}) {
  switch (dimension) {
    case "evaluative":
      return <Eye className={className} />;
    case "affective":
      return <Heart className={className} />;
    case "eudaimonic":
      return <Compass className={className} />;
    case "tradeoffs_and_regrets":
      return <Scale className={className} />;
  }
}

export function MemoryInspector({
  twin,
  citedDimensions = [],
  focusedDimension = null,
  onClose,
  className,
}: MemoryInspectorProps) {
  const pathMeta = getPathMeta(twin.path_key);
  const [activeTab, setActiveTab] = React.useState("dimensions");
  const [expandedDims, setExpandedDims] = React.useState<
    Record<DimensionKey, boolean>
  >({
    evaluative: true,
    affective: true,
    eudaimonic: true,
    tradeoffs_and_regrets: true,
  });

  const normalizedCited = React.useMemo(() => {
    const set = new Set<DimensionKey>();
    for (const raw of citedDimensions) {
      const k = normalizeDimensionKey(raw);
      if (k) set.add(k);
    }
    return set;
  }, [citedDimensions]);

  // If user clicks a dimension chip in chat, jump to Dimensions tab and open it
  React.useEffect(() => {
    if (focusedDimension) {
      setActiveTab("dimensions");
      setExpandedDims((prev) => ({ ...prev, [focusedDimension]: true }));
    }
  }, [focusedDimension]);

  const toggleDim = (key: DimensionKey) => {
    setExpandedDims((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const memories = twin.memories;
  const milestones = memories?.timeline_milestones ?? [];
  const vignettes = memories?.episodic_vignettes ?? [];
  const blindSpots = memories?.blind_spots ?? [];

  return (
    <aside
      className={cn(
        "flex h-full flex-col overflow-hidden rounded-2xl border border-[#E5E0D5] bg-white shadow-[0_2px_10px_rgba(26,25,22,0.03)]",
        className
      )}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 border-b border-[#E5E0D5] bg-[#FAF8F4] px-4 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6E6A60]">
              4D Memory Inspector
            </span>
            <Badge variant={pathMeta.badgeVariant} className="px-2 py-0 text-[10px]">
              Path {twin.path_key}
            </Badge>
          </div>
          <h3 className="mt-1 font-serif text-base font-medium text-[#1A1916] truncate">
            {twin.display_name}&apos;s Grounding Sheet
          </h3>
        </div>
        {onClose && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Close memory inspector"
          >
            <X className="h-4 w-4" />
          </Button>
        )}
      </div>

      {/* Persona summary brief */}
      {(twin.persona_summary || twin.speaking_style) && (
        <div className="border-b border-[#EFEBE2] bg-white px-4 py-3 text-xs leading-relaxed text-[#4A4740]">
          {twin.persona_summary && <p>{twin.persona_summary}</p>}
          {twin.speaking_style && (
            <p className="mt-1.5 text-[11px] text-[#6E6A60]">
              <span className="font-medium text-[#4A4740]">Voice cadence:</span>{" "}
              {twin.speaking_style}
            </p>
          )}
        </div>
      )}

      {/* Tabs */}
      <Tabs
        value={activeTab}
        onValueChange={setActiveTab}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div className="border-b border-[#EFEBE2] px-4 py-2.5">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="dimensions" className="text-[11px]">
              4D Memory
            </TabsTrigger>
            <TabsTrigger value="timeline" className="text-[11px]">
              Timeline ({milestones.length})
            </TabsTrigger>
            <TabsTrigger value="vignettes" className="text-[11px]">
              Depth ({vignettes.length + blindSpots.length})
            </TabsTrigger>
          </TabsList>
        </div>

        <ScrollArea className="flex-1">
          <div className="p-4">
            {/* TAB 1: 4D MEMORY DIMENSIONS */}
            <TabsContent value="dimensions" className="mt-0 space-y-3">
              {normalizedCited.size > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#E5E0D5] bg-[#FAF8F4] px-3 py-2 text-[11px] text-[#4A4740]">
                  <Sparkles className="h-3.5 w-3.5 text-[#2F6F5E] shrink-0" />
                  <span className="font-medium">Cited in latest reply:</span>
                  {Array.from(normalizedCited).map((dimKey) => (
                    <span
                      key={dimKey}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-medium",
                        DIMENSION_META[dimKey].pillClass
                      )}
                    >
                      {DIMENSION_META[dimKey].shortLabel}
                    </span>
                  ))}
                </div>
              )}

              {DIMENSION_ORDER.map((dimKey) => {
                const meta = DIMENSION_META[dimKey];
                const dim = memories?.[dimKey];
                const isCited = normalizedCited.has(dimKey);
                const isFocused = focusedDimension === dimKey;
                const isOpen = expandedDims[dimKey];
                const isCounterweight = Boolean(meta.isCounterweight);

                return (
                  <div
                    key={dimKey}
                    className={cn(
                      "rounded-xl border transition-all",
                      isCounterweight
                        ? "border-[#E6CE9E] bg-[#FBF4E8]/75"
                        : "border-[#E5E0D5] bg-white",
                      (isCited || isFocused) &&
                        "ring-2 ring-offset-1 ring-offset-white",
                      isCited || isFocused
                        ? isCounterweight
                          ? "ring-[#9A671F]/45"
                          : "ring-[#1A1916]/25"
                        : ""
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => toggleDim(dimKey)}
                      className="flex w-full items-start justify-between gap-2 p-3 text-left cursor-pointer"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={cn(
                            "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border",
                            meta.pillClass
                          )}
                        >
                          <DimensionIcon
                            dimension={dimKey}
                            className="h-3.5 w-3.5"
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={cn(
                                "text-xs font-semibold",
                                isCounterweight
                                  ? "text-[#8A5A16]"
                                  : "text-[#1A1916]"
                              )}
                            >
                              {meta.label}
                            </span>
                            {isCounterweight && (
                              <Badge
                                variant="amber"
                                className="px-1.5 py-0 text-[9px] uppercase tracking-wider font-mono"
                              >
                                Anti-Sycophancy
                              </Badge>
                            )}
                            {isCited && (
                              <span
                                className={cn(
                                  "rounded-full border px-1.5 py-0 font-mono text-[9px] uppercase tracking-wider",
                                  meta.pillClass
                                )}
                              >
                                Cited
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-[#6E6A60]">
                            {meta.description}
                          </p>
                        </div>
                      </div>
                      {isOpen ? (
                        <ChevronDown className="h-4 w-4 shrink-0 text-[#6E6A60] mt-1" />
                      ) : (
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#6E6A60] mt-1" />
                      )}
                    </button>

                    {isOpen && dim && (
                      <div className="space-y-2.5 border-t border-[#E5E0D5]/70 px-3.5 py-3 text-xs">
                        {dim.summary && (
                          <p className="leading-relaxed text-[#2C2A26]">
                            {dim.summary}
                          </p>
                        )}

                        {dim.signature_quote && (
                          <blockquote
                            className="border-l-2 pl-3 font-serif italic text-[13px] leading-relaxed text-[#2C2A26]"
                            style={{ borderColor: meta.hex }}
                          >
                            &ldquo;{dim.signature_quote}&rdquo;
                          </blockquote>
                        )}

                        {dim.concrete_details &&
                          dim.concrete_details.length > 0 && (
                            <ul className="space-y-1.5 pt-0.5">
                              {dim.concrete_details.map((detail, idx) => (
                                <li
                                  key={idx}
                                  className="flex items-start gap-2 text-[11.5px] leading-relaxed text-[#4A4740]"
                                >
                                  <span
                                    className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                                    style={{ backgroundColor: meta.hex }}
                                  />
                                  <span>{detail}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                      </div>
                    )}
                  </div>
                );
              })}
            </TabsContent>

            {/* TAB 2: TIMELINE MILESTONES */}
            <TabsContent value="timeline" className="mt-0">
              {milestones.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#D8D1C4] p-6 text-center text-xs text-[#6E6A60]">
                  No timeline milestones recorded for this twin.
                </div>
              ) : (
                <ol className="relative ml-2.5 space-y-4 border-l border-[#DFD8CA] pl-5">
                  {milestones.map((m, idx) => (
                    <li key={idx} className="relative">
                      <span
                        className="absolute -left-[25px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white shadow-xs"
                        style={{ backgroundColor: pathMeta.hex }}
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] font-semibold text-[#1A1916]">
                          T+{m.year_offset}Y · AGE {m.age}
                        </span>
                        {m.emotional_tone && (
                          <Badge
                            variant="secondary"
                            className="px-2 py-0 text-[10px] capitalize"
                          >
                            {m.emotional_tone}
                          </Badge>
                        )}
                      </div>
                      <h4 className="mt-1 font-serif text-sm font-medium text-[#1A1916]">
                        {m.headline}
                      </h4>
                      <p className="mt-1 text-xs leading-relaxed text-[#4A4740]">
                        {m.detail}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </TabsContent>

            {/* TAB 3: EPISODIC VIGNETTES & ACKNOWLEDGED BLIND SPOTS */}
            <TabsContent value="vignettes" className="mt-0 space-y-4">
              {/* Blind Spots */}
              <div className="rounded-xl border border-[#E6CE9E] bg-[#FBF4E8]/80 p-3.5 space-y-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-[#9A671F]" />
                  <h4 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#8A5A16]">
                    Acknowledged Blind Spots
                  </h4>
                </div>
                {blindSpots.length === 0 ? (
                  <p className="text-xs text-[#6E6A60]">
                    No blind spots listed yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {blindSpots.map((spot, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-xs leading-relaxed text-[#5C3D11]"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#9A671F]" />
                        <span>{spot}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Episodic Vignettes */}
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 px-0.5">
                  <BookMarked className="h-4 w-4 text-[#4A4740]" />
                  <h4 className="text-xs font-semibold uppercase tracking-[0.06em] text-[#4A4740]">
                    Episodic Memory Snapshots
                  </h4>
                </div>
                {vignettes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D8D1C4] p-5 text-center text-xs text-[#6E6A60]">
                    No episodic vignettes recorded.
                  </div>
                ) : (
                  vignettes.map((v, idx) => {
                    const dimKey =
                      normalizeDimensionKey(v.dimension) ?? "evaluative";
                    const dimMeta = DIMENSION_META[dimKey];
                    return (
                      <article
                        key={idx}
                        className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h5 className="font-serif text-sm font-medium text-[#1A1916]">
                            {v.title}
                          </h5>
                          <span
                            className={cn(
                              "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                              dimMeta.pillClass
                            )}
                          >
                            {dimMeta.shortLabel}
                          </span>
                        </div>
                        {v.setting && (
                          <p className="flex items-center gap-1.5 font-mono text-[10.5px] text-[#6E6A60]">
                            <Clock className="h-3 w-3 shrink-0" />
                            {v.setting}
                          </p>
                        )}
                        <p className="text-xs leading-relaxed text-[#3A3731]">
                          {v.memory}
                        </p>
                      </article>
                    );
                  })
                )}
              </div>
            </TabsContent>
          </div>
        </ScrollArea>
      </Tabs>
    </aside>
  );
}
