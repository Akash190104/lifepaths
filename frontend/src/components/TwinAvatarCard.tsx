"use client";

import * as React from "react";
import {
  MapPin,
  Briefcase,
  RefreshCw,
  Volume2,
  Sparkles,
  AlertCircle,
  Film,
} from "lucide-react";
import { mediaUrl } from "@/lib/api";
import type { AvatarModeType, TwinResponse } from "@/lib/types";
import { cn, getPathMeta } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface TwinAvatarCardProps {
  twin: TwinResponse;
  isSpeaking: boolean;
  audioLevel: number; // 0..1 live amplitude from Web Audio AnalyserNode
  avatarMode?: AvatarModeType;
  isThinking?: boolean;
  onRegenerateAvatar?: () => Promise<void> | void;
  isRegenerating?: boolean;
  cacheKey?: number;
}

const WAVEFORM_WEIGHTS = [0.42, 0.72, 1.0, 0.84, 0.96, 0.68, 0.45];

export function TwinAvatarCard({
  twin,
  isSpeaking,
  audioLevel,
  avatarMode = "liveportrait_loops",
  isThinking = false,
  onRegenerateAvatar,
  isRegenerating = false,
  cacheKey,
}: TwinAvatarCardProps) {
  const pathMeta = getPathMeta(twin.path_key);
  const [videoFailed, setVideoFailed] = React.useState(false);
  const [portraitFailed, setPortraitFailed] = React.useState(false);

  const idleRef = React.useRef<HTMLVideoElement | null>(null);
  const speakingRef = React.useRef<HTMLVideoElement | null>(null);

  const idleSrc = mediaUrl(twin.idle_video_url, cacheKey);
  const speakingSrc = mediaUrl(twin.speaking_video_url, cacheKey);
  const portraitSrc = mediaUrl(twin.portrait_url, cacheKey);

  // Reset error states when switching twins or after avatar regeneration
  React.useEffect(() => {
    setVideoFailed(false);
    setPortraitFailed(false);
  }, [twin.id, cacheKey, twin.idle_video_url, twin.speaking_video_url, twin.portrait_url]);

  const useDualLoops =
    avatarMode === "liveportrait_loops" &&
    Boolean(idleSrc && speakingSrc) &&
    !videoFailed;

  // Ensure both loops stay playing silently in lockstep for zero-latency crossfade
  React.useEffect(() => {
    if (!useDualLoops) return;
    idleRef.current?.play().catch(() => {});
    speakingRef.current?.play().catch(() => {});
  }, [useDualLoops, idleSrc, speakingSrc, isSpeaking]);

  const clampedLevel = Math.max(0, Math.min(1, audioLevel));
  const ringScale = isSpeaking ? 1 + clampedLevel * 0.08 : 1;
  const initials = twin.display_name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border bg-white shadow-[0_2px_10px_rgba(26,25,22,0.04)] transition-colors",
        isSpeaking ? pathMeta.borderClass : "border-[#E5E0D5]"
      )}
    >
      {/* Visual Viewport */}
      <div
        className="relative aspect-[4/4.6] w-full overflow-hidden bg-[#EFEBE2]"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 35%, ${pathMeta.tintHex}, #EDE8DD 75%)`,
        }}
      >
        {useDualLoops && idleSrc && speakingSrc ? (
          <>
            {/* Base layer: Idle listening loop (always mounted & looping) */}
            <video
              ref={idleRef}
              key={`idle-${twin.id}-${cacheKey ?? 0}`}
              src={idleSrc}
              poster={portraitSrc ?? undefined}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              onError={() => setVideoFailed(true)}
              className="absolute inset-0 h-full w-full object-cover"
            />
            {/* Top layer: Speaking loop (zero-latency opacity crossfade driven by Web Audio playback) */}
            <video
              ref={speakingRef}
              key={`speaking-${twin.id}-${cacheKey ?? 0}`}
              src={speakingSrc}
              poster={portraitSrc ?? undefined}
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              onError={() => setVideoFailed(true)}
              className={cn(
                "absolute inset-0 h-full w-full object-cover transition-opacity duration-200 ease-out",
                isSpeaking ? "opacity-100" : "opacity-0"
              )}
            />
          </>
        ) : portraitSrc && !portraitFailed ? (
          <div className="relative h-full w-full flex items-center justify-center overflow-hidden">
            {/* Subtle CSS breathing portrait */}
            <img
              src={portraitSrc}
              alt={`${twin.display_name} — ${twin.future_role}`}
              onError={() => setPortraitFailed(true)}
              className={cn(
                "h-full w-full object-cover transition-transform duration-300",
                isSpeaking ? "" : "animate-subtle-breathe"
              )}
              style={
                isSpeaking
                  ? {
                      transform: `scale(${(1.015 + clampedLevel * 0.03).toFixed(3)})`,
                    }
                  : undefined
              }
            />
            {/* Audio-reactive concentric waveform ring overlaid on portrait */}
            {isSpeaking && (
              <div
                className="pointer-events-none absolute inset-0 flex items-center justify-center"
                aria-hidden="true"
              >
                <div
                  className="h-[74%] w-[74%] rounded-full border-2 transition-transform duration-75"
                  style={{
                    borderColor: pathMeta.hex,
                    opacity: 0.35 + clampedLevel * 0.55,
                    transform: `scale(${ringScale.toFixed(3)})`,
                    boxShadow: `0 0 ${Math.round(16 + clampedLevel * 32)}px ${pathMeta.hex}55`,
                  }}
                />
                <div
                  className="absolute h-[84%] w-[84%] rounded-full border transition-transform duration-100"
                  style={{
                    borderColor: pathMeta.hex,
                    opacity: 0.16 + clampedLevel * 0.3,
                    transform: `scale(${(1 + clampedLevel * 0.12).toFixed(3)})`,
                  }}
                />
              </div>
            )}
          </div>
        ) : (
          /* Editorial Archival Monogram + Audio-Reactive Halo Fallback */
          <div className="relative flex h-full w-full flex-col items-center justify-center p-6">
            <div
              className="relative flex h-36 w-36 items-center justify-center rounded-full border bg-white/85 shadow-sm transition-transform duration-100"
              style={{
                borderColor: pathMeta.borderHex,
                transform: `scale(${ringScale.toFixed(3)})`,
                boxShadow: isSpeaking
                  ? `0 0 ${Math.round(18 + clampedLevel * 34)}px ${pathMeta.hex}35`
                  : undefined,
              }}
            >
              <div
                className={cn(
                  "absolute -inset-3 rounded-full border border-dashed transition-opacity duration-300",
                  isSpeaking ? "opacity-85" : "opacity-35"
                )}
                style={{ borderColor: pathMeta.hex }}
              />
              <span
                className="font-serif text-4xl font-medium tracking-[-0.02em]"
                style={{ color: pathMeta.hex }}
              >
                {initials || twin.path_key}
              </span>
            </div>
            <span className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#6E6A60]">
              {twin.avatar_status === "generating"
                ? "Composing portrait..."
                : "Editorial Monogram"}
            </span>
          </div>
        )}

        {/* Subtle bottom scrim for legibility */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#1A1916]/72 via-[#1A1916]/25 to-transparent" />

        {/* Top overlay pills */}
        <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          <Badge variant={pathMeta.badgeVariant} className="shadow-sm backdrop-blur-xs">
            {pathMeta.label}
          </Badge>
          <span className="rounded-full border border-white/25 bg-[#1A1916]/65 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#F8F6F1] backdrop-blur-sm">
            {twin.future_year} · AGE {twin.future_age}
          </span>
        </div>

        {/* Bottom live speaking / listening state + audio waveform bars */}
        <div className="absolute inset-x-3 bottom-3 flex items-end justify-between gap-2">
          <div className="flex items-center gap-2 rounded-full border border-white/20 bg-[#1A1916]/68 px-2.5 py-1 text-[11px] font-medium text-[#F8F6F1] backdrop-blur-sm">
            {isSpeaking ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-[#A7E0CE]" />
                <span>Speaking</span>
                <span className="flex items-end gap-[2px] h-3 ml-0.5">
                  {WAVEFORM_WEIGHTS.map((weight, idx) => {
                    const heightPct = Math.max(
                      20,
                      Math.min(100, Math.round((0.18 + clampedLevel * weight) * 100))
                    );
                    return (
                      <span
                        key={idx}
                        className="w-[2.5px] rounded-full bg-[#A7E0CE] transition-[height] duration-75"
                        style={{ height: `${heightPct}%` }}
                      />
                    );
                  })}
                </span>
              </>
            ) : isThinking ? (
              <>
                <Sparkles className="h-3.5 w-3.5 animate-pulse text-[#F2D59B]" />
                <span>Reflecting...</span>
              </>
            ) : (
              <>
                <span className="h-2 w-2 rounded-full bg-[#A7E0CE]" />
                <span>Listening</span>
              </>
            )}
          </div>

          {useDualLoops && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-[#1A1916]/55 px-2 py-0.5 font-mono text-[9px] uppercase tracking-wider text-white/85 backdrop-blur-sm"
              title="Dual-Loop Video Active (Idle / Speaking)"
            >
              <Film className="h-2.5 w-2.5" />
              {isSpeaking ? "SPEAK LOOP" : "IDLE LOOP"}
            </span>
          )}
        </div>
      </div>

      {/* Twin Bio & Regenerate Control */}
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-serif text-xl font-medium leading-tight text-[#1A1916] truncate">
              {twin.display_name}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-[#4A4740] line-clamp-2">
              {twin.path_title}
            </p>
          </div>
          {onRegenerateAvatar && (
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              onClick={onRegenerateAvatar}
              disabled={isRegenerating}
              title="Regenerate aged portrait & video loops"
              className="shrink-0"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", isRegenerating && "animate-spin")}
              />
            </Button>
          )}
        </div>

        <div className="space-y-1.5 text-xs text-[#6E6A60]">
          {twin.future_role && (
            <div className="flex items-center gap-2">
              <Briefcase className="h-3.5 w-3.5 shrink-0 text-[#8B8579]" />
              <span className="truncate">{twin.future_role}</span>
            </div>
          )}
          {twin.future_location && (
            <div className="flex items-center gap-2">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-[#8B8579]" />
              <span className="truncate">{twin.future_location}</span>
            </div>
          )}
        </div>

        {twin.avatar_error && (
          <div className="flex items-start gap-1.5 rounded-lg border border-[#E6CE9E] bg-[#FBF4E8] px-2.5 py-2 text-[11px] leading-snug text-[#8A5A16]">
            <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            <span>{twin.avatar_error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
