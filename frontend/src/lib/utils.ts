import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type { DimensionKey, PathKey } from "./types";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Mirrors backend/models.py compute_dcs_score exactly:
 * Four 1-5 clarity/readiness ratings (1 = low clarity, 5 = high clarity)
 * mapped to 0-100 Decisional Conflict (0 = no conflict, 100 = extreme conflict).
 */
export function computeDcsScore(
  informed: number,
  values: number,
  support: number,
  uncertainty: number
): number {
  const clamped = [informed, values, support, uncertainty].map((v) =>
    Math.max(1, Math.min(5, Math.round(v)))
  );
  const conflictPoints = clamped.map((v) => 5 - v);
  const total = conflictPoints.reduce((acc, n) => acc + n, 0);
  return Math.round((total / 16.0) * 1000) / 10;
}

export function describeDcsScore(score: number): {
  label: string;
  tone: "sage" | "amber" | "terracotta";
} {
  if (score <= 25) {
    return { label: "High Clarity", tone: "sage" };
  }
  if (score <= 55) {
    return { label: "Moderate Tension", tone: "amber" };
  }
  return { label: "High Conflict", tone: "terracotta" };
}

export function formatDcsDelta(delta: number | null | undefined): string {
  if (delta === null || delta === undefined) return "—";
  const sign = delta > 0 ? "+" : "";
  return `${sign}${delta.toFixed(1)} pts`;
}

export interface PathStyleMeta {
  key: PathKey;
  label: string;
  shortLabel: string;
  subtitle: string;
  hex: string;
  tintHex: string;
  borderHex: string;
  textClass: string;
  bgClass: string;
  tintBgClass: string;
  borderClass: string;
  ringClass: string;
  badgeVariant: "pathA" | "pathB" | "pathC";
}

export const PATH_META: Record<PathKey, PathStyleMeta> = {
  A: {
    key: "A",
    label: "Path A",
    shortLabel: "A",
    subtitle: "First Trajectory",
    hex: "#2B4C7E",
    tintHex: "#EEF3F9",
    borderHex: "#C5D4E8",
    textClass: "text-[#2B4C7E]",
    bgClass: "bg-[#2B4C7E]",
    tintBgClass: "bg-[#EEF3F9]",
    borderClass: "border-[#C5D4E8]",
    ringClass: "ring-[#2B4C7E]/25",
    badgeVariant: "pathA",
  },
  B: {
    key: "B",
    label: "Path B",
    shortLabel: "B",
    subtitle: "Second Trajectory",
    hex: "#B4533C",
    tintHex: "#FAF0ED",
    borderHex: "#E8C5BC",
    textClass: "text-[#B4533C]",
    bgClass: "bg-[#B4533C]",
    tintBgClass: "bg-[#FAF0ED]",
    borderClass: "border-[#E8C5BC]",
    ringClass: "ring-[#B4533C]/25",
    badgeVariant: "pathB",
  },
  C: {
    key: "C",
    label: "Path C · Novel Synthesis",
    shortLabel: "C",
    subtitle: "Reframed Third Path",
    hex: "#2F6F5E",
    tintHex: "#EDF5F2",
    borderHex: "#BDD9D0",
    textClass: "text-[#2F6F5E]",
    bgClass: "bg-[#2F6F5E]",
    tintBgClass: "bg-[#EDF5F2]",
    borderClass: "border-[#BDD9D0]",
    ringClass: "ring-[#2F6F5E]/25",
    badgeVariant: "pathC",
  },
};

export function getPathMeta(key: string | null | undefined): PathStyleMeta {
  if (key === "B") return PATH_META.B;
  if (key === "C") return PATH_META.C;
  return PATH_META.A;
}

export interface DimensionStyleMeta {
  key: DimensionKey;
  label: string;
  shortLabel: string;
  description: string;
  hex: string;
  tintBgClass: string;
  borderClass: string;
  textClass: string;
  pillClass: string;
  isCounterweight?: boolean;
}

export const DIMENSION_ORDER: DimensionKey[] = [
  "evaluative",
  "affective",
  "eudaimonic",
  "tradeoffs_and_regrets",
];

export const DIMENSION_META: Record<DimensionKey, DimensionStyleMeta> = {
  evaluative: {
    key: "evaluative",
    label: "Evaluative",
    shortLabel: "Evaluative",
    description:
      "Life satisfaction, career & financial arc, and tangible structural outcomes.",
    hex: "#2B4C7E",
    tintBgClass: "bg-[#EEF3F9]/75",
    borderClass: "border-[#C5D4E8]",
    textClass: "text-[#2B4C7E]",
    pillClass: "bg-[#EEF3F9] text-[#2B4C7E] border-[#C5D4E8]",
  },
  affective: {
    key: "affective",
    label: "Affective",
    shortLabel: "Affective",
    description:
      "Day-to-day emotional cadence, energy levels, ordinary Tuesdays, joy, and stress.",
    hex: "#B4533C",
    tintBgClass: "bg-[#FAF0ED]/75",
    borderClass: "border-[#E8C5BC]",
    textClass: "text-[#B4533C]",
    pillClass: "bg-[#FAF0ED] text-[#B4533C] border-[#E8C5BC]",
  },
  eudaimonic: {
    key: "eudaimonic",
    label: "Eudaimonic",
    shortLabel: "Eudaimonic",
    description:
      "Meaning, integrity with core values, identity evolution, and quiet pride.",
    hex: "#2F6F5E",
    tintBgClass: "bg-[#EDF5F2]/75",
    borderClass: "border-[#BDD9D0]",
    textClass: "text-[#2F6F5E]",
    pillClass: "bg-[#EDF5F2] text-[#2F6F5E] border-[#BDD9D0]",
  },
  tradeoffs_and_regrets: {
    key: "tradeoffs_and_regrets",
    label: "Trade-offs & Regrets",
    shortLabel: "Trade-offs & Regrets",
    description:
      "Closed doors, opportunity costs, lingering doubts, and what had to be surrendered.",
    hex: "#9A671F",
    tintBgClass: "bg-[#FBF4E8]",
    borderClass: "border-[#E6CE9E]",
    textClass: "text-[#9A671F]",
    pillClass: "bg-[#FBF4E8] text-[#9A671F] border-[#E6CE9E]",
    isCounterweight: true,
  },
};

export function normalizeDimensionKey(raw: string): DimensionKey | null {
  const lower = raw.toLowerCase().trim();
  if (lower === "evaluative") return "evaluative";
  if (lower === "affective") return "affective";
  if (lower === "eudaimonic") return "eudaimonic";
  if (
    lower === "tradeoffs_and_regrets" ||
    lower === "tradeoffs" ||
    lower === "regrets"
  ) {
    return "tradeoffs_and_regrets";
  }
  return null;
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    const date = new Date(iso);
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }).format(date);
  } catch {
    return iso;
  }
}

export function formatTimeShort(iso: string | null | undefined): string {
  if (!iso) return "";
  try {
    const date = new Date(iso);
    return new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
    }).format(date);
  } catch {
    return "";
  }
}

export function formatLeaning(leaning: string | null | undefined): string {
  if (!leaning) return "—";
  if (leaning === "A") return "Path A";
  if (leaning === "B") return "Path B";
  if (leaning === "C") return "Path C";
  if (leaning === "undecided") return "Undecided";
  return leaning;
}

export function formatDomain(domain: string | null | undefined): string {
  if (!domain) return "Life Decision";
  return domain
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Encodes a Web Audio API AudioBuffer into a standard mono 16-bit PCM WAV Blob
 * so browser-recorded voice clips upload cleanly even without ffmpeg installed.
 */
export function encodeAudioBufferToWav(audioBuffer: AudioBuffer): Blob {
  const targetSampleRate = 24000;
  const numChannels = audioBuffer.numberOfChannels;
  const srcRate = audioBuffer.sampleRate;
  const srcLength = audioBuffer.length;

  // Mix down to mono
  const mono = new Float32Array(srcLength);
  for (let ch = 0; ch < numChannels; ch++) {
    const channelData = audioBuffer.getChannelData(ch);
    for (let i = 0; i < srcLength; i++) {
      mono[i] += channelData[i] / numChannels;
    }
  }

  // Linear resample to 24 kHz for F5-TTS compatibility
  const ratio = srcRate / targetSampleRate;
  const dstLength = Math.max(1, Math.round(srcLength / ratio));
  const resampled = new Float32Array(dstLength);
  for (let i = 0; i < dstLength; i++) {
    const srcIdx = i * ratio;
    const i0 = Math.floor(srcIdx);
    const i1 = Math.min(srcLength - 1, i0 + 1);
    const frac = srcIdx - i0;
    resampled[i] = mono[i0] * (1 - frac) + mono[i1] * frac;
  }

  const bufferLength = 44 + dstLength * 2;
  const arrayBuffer = new ArrayBuffer(bufferLength);
  const view = new DataView(arrayBuffer);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, "RIFF");
  view.setUint32(4, 36 + dstLength * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, targetSampleRate, true);
  view.setUint32(28, targetSampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeString(36, "data");
  view.setUint32(40, dstLength * 2, true);

  let offset = 44;
  for (let i = 0; i < dstLength; i++) {
    const clamped = Math.max(-1, Math.min(1, resampled[i]));
    view.setInt16(
      offset,
      clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff,
      true
    );
    offset += 2;
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}
