"use client";

import * as React from "react";
import Link from "next/link";
import {
  CheckCircle2,
  AlertTriangle,
  Cpu,
  Volume2,
  Video,
  RefreshCw,
  Sparkles,
  Check,
  Terminal,
  HardDrive,
  Cloud,
  AudioWaveform,
  ArrowUpRight,
} from "lucide-react";
import { getSettings, updateSettings } from "@/lib/api";
import type {
  AvatarModeType,
  LLMProviderType,
  RuntimeConfig,
  SettingsResponse,
  TTSProviderType,
} from "@/lib/types";
import { cn } from "@/lib/utils";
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
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface ProviderSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialSettings?: SettingsResponse | null;
  onSettingsSaved?: (settings: SettingsResponse) => void;
}

const DEFAULT_RUNTIME: RuntimeConfig = {
  llm_provider: "antigravity_cli",
  antigravity_model: "gemini-helium",
  gemini_cli_model: "",
  ollama_base_url: "http://127.0.0.1:11434",
  ollama_model: "gemma3:12b",
  gemini_model: "gemini-2.5-flash",
  anthropic_model: "claude-sonnet-4-5",
  tts_provider: "disabled",
  avatar_mode: "css_waveform",
  elevenlabs_model_id: "eleven_flash_v2_5",
  elevenlabs_stability: 0.4,
  elevenlabs_similarity_boost: 0.85,
  elevenlabs_style: 0.0,
  elevenlabs_use_speaker_boost: true,
  elevenlabs_speed: 1.0,
};

const ANTIGRAVITY_MODELS: Array<{
  id: string;
  label: string;
  tagline?: string;
}> = [
  {
    id: "gemini-helium",
    label: "Gemini Helium",
    tagline: "Recommended · Fast Roundtable",
  },
  {
    id: "gemini-4-neon",
    label: "Gemini 4 Neon",
    tagline: "Flagship Reasoning · Drafts your life story",
  },
  {
    id: "gemini-4-carbon",
    label: "Gemini 4 Carbon",
  },
  {
    id: "gemini-4-hydrogen",
    label: "Gemini 4 Hydrogen",
  },
];

function mergeRuntimeDefaults(raw?: RuntimeConfig | null): RuntimeConfig {
  return {
    ...DEFAULT_RUNTIME,
    ...(raw ?? {}),
    antigravity_model:
      raw?.antigravity_model || DEFAULT_RUNTIME.antigravity_model,
    elevenlabs_model_id:
      raw?.elevenlabs_model_id || DEFAULT_RUNTIME.elevenlabs_model_id,
    elevenlabs_stability:
      typeof raw?.elevenlabs_stability === "number"
        ? raw.elevenlabs_stability
        : DEFAULT_RUNTIME.elevenlabs_stability,
    elevenlabs_similarity_boost:
      typeof raw?.elevenlabs_similarity_boost === "number"
        ? raw.elevenlabs_similarity_boost
        : DEFAULT_RUNTIME.elevenlabs_similarity_boost,
    elevenlabs_style:
      typeof raw?.elevenlabs_style === "number"
        ? raw.elevenlabs_style
        : DEFAULT_RUNTIME.elevenlabs_style,
    elevenlabs_use_speaker_boost:
      typeof raw?.elevenlabs_use_speaker_boost === "boolean"
        ? raw.elevenlabs_use_speaker_boost
        : DEFAULT_RUNTIME.elevenlabs_use_speaker_boost,
    elevenlabs_speed:
      typeof raw?.elevenlabs_speed === "number"
        ? raw.elevenlabs_speed
        : DEFAULT_RUNTIME.elevenlabs_speed,
  };
}

function StatusDot({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium",
        ok
          ? "border-[#BDD9D0] bg-[#EDF5F2] text-[#2F6F5E]"
          : "border-[#E6CE9E] bg-[#FBF4E8] text-[#9A671F]"
      )}
    >
      {ok ? (
        <CheckCircle2 className="h-3 w-3 shrink-0" />
      ) : (
        <AlertTriangle className="h-3 w-3 shrink-0" />
      )}
      {label}
    </span>
  );
}

export function ProviderSettingsDialog({
  open,
  onOpenChange,
  initialSettings,
  onSettingsSaved,
}: ProviderSettingsDialogProps) {
  const [settingsData, setSettingsData] =
    React.useState<SettingsResponse | null>(initialSettings ?? null);
  const [draft, setDraft] = React.useState<RuntimeConfig>(
    mergeRuntimeDefaults(initialSettings?.runtime)
  );
  const [loading, setLoading] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [savedFlash, setSavedFlash] = React.useState(false);

  const loadSettings = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getSettings();
      setSettingsData(res);
      setDraft(mergeRuntimeDefaults(res.runtime));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load runtime settings."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (open) {
      setSavedFlash(false);
      loadSettings();
    }
  }, [open, loadSettings]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSavedFlash(false);
    try {
      const updated = await updateSettings({
        llm_provider: draft.llm_provider,
        antigravity_model: draft.antigravity_model || "gemini-helium",
        gemini_cli_model: draft.gemini_cli_model,
        ollama_base_url: draft.ollama_base_url,
        ollama_model: draft.ollama_model,
        gemini_model: draft.gemini_model,
        anthropic_model: draft.anthropic_model,
        tts_provider: draft.tts_provider,
        avatar_mode: draft.avatar_mode,
        elevenlabs_model_id: draft.elevenlabs_model_id ?? "eleven_flash_v2_5",
        elevenlabs_stability: draft.elevenlabs_stability ?? 0.4,
        elevenlabs_similarity_boost: draft.elevenlabs_similarity_boost ?? 0.85,
        elevenlabs_style: draft.elevenlabs_style ?? 0.0,
        elevenlabs_use_speaker_boost:
          draft.elevenlabs_use_speaker_boost ?? true,
        elevenlabs_speed: draft.elevenlabs_speed ?? 1.0,
      });
      setSettingsData(updated);
      setDraft(mergeRuntimeDefaults(updated.runtime));
      onSettingsSaved?.(updated);
      setSavedFlash(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save settings."
      );
    } finally {
      setSaving(false);
    }
  };

  const llmDiag = settingsData?.diagnostics?.llm ?? {};
  const ttsDiag = settingsData?.diagnostics?.tts ?? {};
  const avatarDiag = settingsData?.diagnostics?.avatar ?? {};

  const antigravityCliReady = Boolean(llmDiag.antigravity_cli_available);
  const geminiCliReady = Boolean(llmDiag.gemini_cli_available);
  const ollamaReady = Boolean(
    llmDiag.ollama_reachable || llmDiag.ollama_available
  );
  const ollamaModels = Array.isArray(llmDiag.ollama_models)
    ? llmDiag.ollama_models.filter((m): m is string => typeof m === "string")
    : [];
  const geminiApiReady = Boolean(llmDiag.gemini_api_configured);
  const anthropicApiReady = Boolean(llmDiag.anthropic_api_configured);

  const f5Ready = Boolean(
    ttsDiag.local_f5_ready ||
      ttsDiag.f5_tts_mlx_available ||
      ttsDiag.f5_tts_mlx_installed ||
      ttsDiag.f5_tts_cli_available ||
      ttsDiag.f5_tts_cli_installed
  );
  const elevenLabsReady = Boolean(ttsDiag.elevenlabs_configured);
  const ffmpegReady = Boolean(
    avatarDiag.ffmpeg_available || ttsDiag.ffmpeg_available
  );
  const livePortraitReady = Boolean(
    avatarDiag.liveportrait_installed && avatarDiag.liveportrait_weights_ready
  );

  const llmOptions: Array<{
    id: LLMProviderType;
    title: string;
    costTag: string;
    description: string;
    ready: boolean;
    readyText: string;
    icon: React.ReactNode;
    featured?: boolean;
  }> = [
    {
      id: "antigravity_cli",
      title: "Google Antigravity (agy CLI — Your Plan)",
      costTag: "$0 Extra · Neon / Helium",
      description:
        "Runs directly on your signed-in Google Antigravity account with Gemini 4 Neon, Helium, Carbon, or Hydrogen — zero separate API keys.",
      ready: antigravityCliReady,
      readyText: antigravityCliReady ? "agy CLI ready" : "Install agy CLI",
      icon: <Sparkles className="h-4 w-4" />,
      featured: true,
    },
    {
      id: "gemini_cli",
      title: "Gemini CLI",
      costTag: "$0 · Google Login",
      description:
        "Uses your own signed-in Google account via local `gemini` CLI. Zero API keys or token billing.",
      ready: geminiCliReady,
      readyText: geminiCliReady ? "CLI detected" : "CLI not in PATH",
      icon: <Terminal className="h-4 w-4" />,
    },
    {
      id: "gemini",
      title: "Gemini API",
      costTag: "Fast · API Key",
      description:
        "Direct Google Gemini SDK via GEMINI_API_KEY in `.env` (picked up live without restart) for fast parallel synthesis.",
      ready: geminiApiReady,
      readyText: geminiApiReady ? "Key configured" : "No API key set",
      icon: <Cloud className="h-4 w-4" />,
    },
    {
      id: "anthropic",
      title: "Anthropic Claude",
      costTag: "API Key",
      description:
        "Direct Claude API via ANTHROPIC_API_KEY in `.env` for nuanced reflective prose.",
      ready: anthropicApiReady,
      readyText: anthropicApiReady ? "Key configured" : "No API key set",
      icon: <Sparkles className="h-4 w-4" />,
    },
    {
      id: "ollama",
      title: "Local Ollama",
      costTag: "$0 · Offline",
      description:
        "100% private local inference on Apple Silicon. Zero logins and zero network calls.",
      ready: ollamaReady,
      readyText: ollamaReady
        ? `${ollamaModels.length} model${ollamaModels.length === 1 ? "" : "s"} pulled`
        : "Ollama not reachable",
      icon: <HardDrive className="h-4 w-4" />,
    },
  ];

  const ttsOptions: Array<{
    id: TTSProviderType;
    title: string;
    tag: string;
    description: string;
    ready: boolean;
    readyText: string;
  }> = [
    {
      id: "disabled",
      title: "Disabled (Instant Text-Only)",
      tag: "Recommended · Fastest",
      description:
        "Clean text-first seminar mode with instant replies and zero voice synthesis latency.",
      ready: true,
      readyText: "Always ready",
    },
    {
      id: "f5_tts",
      title: "Local F5-TTS MLX",
      tag: "$0 · Apple Silicon",
      description:
        "Clones your voice locally from your reference clip using native MLX acceleration.",
      ready: f5Ready,
      readyText: f5Ready ? "F5-TTS installed" : "Run setup script",
    },
    {
      id: "elevenlabs",
      title: "ElevenLabs",
      tag: "Cloud API",
      description:
        "Low-latency cloud voice synthesis using ELEVENLABS_API_KEY and your Voice ID.",
      ready: elevenLabsReady,
      readyText: elevenLabsReady ? "Key configured" : "No API key set",
    },
  ];

  const avatarOptions: Array<{
    id: AvatarModeType;
    title: string;
    description: string;
    ready: boolean;
    readyText: string;
  }> = [
    {
      id: "liveportrait_loops",
      title: "Dual-Loop Video",
      description:
        "Instant crossfade between idle_listening.mp4 and speaking_loop.mp4 synced to TTS audio.",
      ready: livePortraitReady || ffmpegReady,
      readyText: livePortraitReady
        ? "LivePortrait ready"
        : ffmpegReady
          ? "FFmpeg studio loops"
          : "Portrait fallback",
    },
    {
      id: "portrait_only",
      title: "Portrait + Audio Ring",
      description:
        "Aged editorial portrait in a subtle breathing frame with a Web Audio reactive waveform ring.",
      ready: true,
      readyText: avatarDiag.gemini_image_ready
        ? "Gemini aging ready"
        : "Studio portrait",
    },
    {
      id: "css_waveform",
      title: "Minimal CSS Waveform",
      description:
        "Clean studio portrait frame with live acoustic amplitude bars and zero video overhead.",
      ready: true,
      readyText: "Always ready",
    },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Badge variant="pathC" className="font-mono text-[10px]">
              LOCAL-FIRST STUDIO
            </Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 px-2 text-xs text-[#6E6A60]"
              onClick={loadSettings}
              disabled={loading}
            >
              <RefreshCw
                className={cn("h-3 w-3", loading && "animate-spin")}
              />
              Refresh probes
            </Button>
          </div>
          <DialogTitle>Model, Voice &amp; Avatar Runtime</DialogTitle>
          <DialogDescription>
            Power lifepaths directly with your{" "}
            <span className="font-medium text-[#1A1916]">
              Google Antigravity plan
            </span>{" "}
            (Gemini 4 Neon / Helium via <code className="font-mono text-xs">agy</code>), Gemini CLI, or an API key—no extra setup required for text-first roundtables.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <div className="rounded-lg border border-[#E8C5BC] bg-[#FAF0ED] px-3.5 py-2.5 text-xs text-[#B4533C]">
            {error}
          </div>
        )}

        {/* LLM SECTION */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cpu className="h-4 w-4 text-[#2B4C7E]" />
              <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4740]">
                1. Reasoning Engine (LLM)
              </h4>
            </div>
            <span className="font-mono text-[11px] text-[#6E6A60]">
              Active: {draft.llm_provider}
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2">
            {llmOptions.map((opt) => {
              const selected = draft.llm_provider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, llm_provider: opt.id }))
                  }
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border p-3.5 text-left transition-all cursor-pointer",
                    opt.featured && "sm:col-span-2",
                    selected
                      ? "border-[#1A1916] bg-white shadow-[0_2px_8px_rgba(26,25,22,0.06)] ring-1 ring-[#1A1916]/15"
                      : "border-[#E5E0D5] bg-white/70 hover:border-[#CFC8BA] hover:bg-white"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "flex h-7 w-7 items-center justify-center rounded-lg border",
                          selected
                            ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                            : "border-[#E5E0D5] bg-[#F2EFE8] text-[#4A4740]"
                        )}
                      >
                        {opt.icon}
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-[#1A1916]">
                          {opt.title}
                        </div>
                        <div className="font-mono text-[10px] text-[#2F6F5E]">
                          {opt.costTag}
                        </div>
                      </div>
                    </div>
                    <StatusDot ok={opt.ready} label={opt.readyText} />
                  </div>
                  <p className="text-xs leading-relaxed text-[#6E6A60]">
                    {opt.description}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Provider-specific fields */}
          <div className="rounded-xl border border-[#E5E0D5] bg-white p-3.5">
            {draft.llm_provider === "antigravity_cli" && (
              <div className="space-y-3">
                <div className="space-y-2">
                  <label className="text-xs font-medium text-[#4A4740]">
                    Antigravity Model
                  </label>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {ANTIGRAVITY_MODELS.map((m) => {
                      const active =
                        (draft.antigravity_model || "gemini-helium") === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({ ...p, antigravity_model: m.id }))
                          }
                          className={cn(
                            "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-all cursor-pointer",
                            active
                              ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                              : "border-[#E5E0D5] bg-[#FAF8F4] text-[#1A1916] hover:border-[#CFC8BA]"
                          )}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold">
                              {m.label}
                            </div>
                            {m.tagline && (
                              <div
                                className={cn(
                                  "text-[10.5px]",
                                  active ? "text-[#D8D1C4]" : "text-[#6E6A60]"
                                )}
                              >
                                {m.tagline}
                              </div>
                            )}
                          </div>
                          <span
                            className={cn(
                              "font-mono text-[10px] shrink-0",
                              active ? "text-[#A7E0CE]" : "text-[#8B8579]"
                            )}
                          >
                            {m.id}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {!antigravityCliReady && (
                  <div className="rounded-lg border border-[#E6CE9E] bg-[#FBF4E8] px-3 py-2.5 text-xs text-[#7D5216] space-y-1">
                    <div className="font-medium">
                      Antigravity CLI (<code>agy</code>) not detected yet —
                      install &amp; sign in with one command:
                    </div>
                    <code className="block rounded bg-[#F2E5CC] px-2 py-1 font-mono text-[11px] text-[#5C3D11] select-all">
                      curl -fsSL https://antigravity.google/cli/install.sh |
                      bash &amp;&amp; agy
                    </code>
                  </div>
                )}
              </div>
            )}

            {draft.llm_provider === "gemini_cli" && (
              <div className="space-y-2">
                <label className="text-xs font-medium text-[#4A4740]">
                  Gemini CLI Model Override{" "}
                  <span className="font-normal text-[#6E6A60]">
                    (leave blank to use your signed-in account default)
                  </span>
                </label>
                <Input
                  value={draft.gemini_cli_model}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      gemini_cli_model: e.target.value,
                    }))
                  }
                  placeholder="Default account model (e.g. gemini-2.5-pro or blank)"
                  className="font-mono text-xs"
                />
              </div>
            )}

            {draft.llm_provider === "ollama" && (
              <div className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Ollama Base URL
                    </label>
                    <Input
                      value={draft.ollama_base_url}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          ollama_base_url: e.target.value,
                        }))
                      }
                      placeholder="http://127.0.0.1:11434"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Selected Ollama Model
                    </label>
                    <Input
                      value={draft.ollama_model}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          ollama_model: e.target.value,
                        }))
                      }
                      placeholder="gemma3:12b"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>
                {ollamaModels.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-[#6E6A60]">
                      Detected Local Models (click to select):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {ollamaModels.map((modelName) => {
                        const active = draft.ollama_model === modelName;
                        return (
                          <button
                            key={modelName}
                            type="button"
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                ollama_model: modelName,
                              }))
                            }
                            className={cn(
                              "rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer",
                              active
                                ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                                : "border-[#E5E0D5] bg-[#F8F6F1] text-[#4A4740] hover:border-[#1A1916]/40"
                            )}
                          >
                            {modelName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[#9A671F]">
                    No local Ollama models detected yet. Start Ollama and run{" "}
                    <code className="rounded bg-[#F2EFE8] px-1 py-0.5 font-mono text-[11px]">
                      ollama pull gemma3:12b
                    </code>
                    .
                  </p>
                )}
              </div>
            )}

            {draft.llm_provider === "gemini" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#4A4740]">
                  Gemini API Model
                </label>
                <Input
                  value={draft.gemini_model}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, gemini_model: e.target.value }))
                  }
                  placeholder="gemini-2.5-flash"
                  className="font-mono text-xs"
                />
              </div>
            )}

            {draft.llm_provider === "anthropic" && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-[#4A4740]">
                  Anthropic Model
                </label>
                <Input
                  value={draft.anthropic_model}
                  onChange={(e) =>
                    setDraft((p) => ({
                      ...p,
                      anthropic_model: e.target.value,
                    }))
                  }
                  placeholder="claude-sonnet-4-5"
                  className="font-mono text-xs"
                />
              </div>
            )}
          </div>
        </section>

        <Separator />

        {/* TTS SECTION */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Volume2 className="h-4 w-4 text-[#B4533C]" />
            <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4740]">
              2. Voice Synthesis (TTS)
            </h4>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {ttsOptions.map((opt) => {
              const selected = draft.tts_provider === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({ ...p, tts_provider: opt.id }))
                  }
                  className={cn(
                    "flex flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-all cursor-pointer",
                    selected
                      ? "border-[#1A1916] bg-white ring-1 ring-[#1A1916]/15"
                      : "border-[#E5E0D5] bg-white/70 hover:border-[#CFC8BA]"
                  )}
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-[#1A1916]">
                        {opt.title}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-[#6E6A60]">
                      {opt.tag}
                    </div>
                    <p className="pt-1 text-[11px] leading-relaxed text-[#6E6A60]">
                      {opt.description}
                    </p>
                  </div>
                  <div className="pt-1">
                    <StatusDot ok={opt.ready} label={opt.readyText} />
                  </div>
                </button>
              );
            })}
          </div>

          {draft.tts_provider === "elevenlabs" && (
            <div className="rounded-xl border border-[#E5E0D5] bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="text-xs font-semibold text-[#1A1916]">
                    ElevenLabs Accent &amp; Prosody Tuning
                  </div>
                  <p className="text-[11px] text-[#6E6A60]">
                    High similarity boost + moderate stability preserves regional accent fidelity.
                  </p>
                </div>
                <Link
                  href="/voice-lab"
                  onClick={() => onOpenChange(false)}
                  className="inline-flex items-center gap-1 rounded-full border border-[#BDD9D0] bg-[#EDF5F2] px-2.5 py-1 text-[11px] font-medium text-[#2F6F5E] transition-colors hover:bg-[#DFEFE9]"
                >
                  <AudioWaveform className="h-3 w-3" />
                  Open Voice Lab
                  <ArrowUpRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#4A4740]">
                    ElevenLabs Model
                  </label>
                  <Select
                    value={draft.elevenlabs_model_id || "eleven_flash_v2_5"}
                    onValueChange={(val) =>
                      setDraft((p) => ({ ...p, elevenlabs_model_id: val }))
                    }
                  >
                    <SelectTrigger className="text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="eleven_flash_v2_5">
                        Flash v2.5 · Fast · 32 langs · 0.5×
                      </SelectItem>
                      <SelectItem value="eleven_flash_v2">
                        Flash v2 · Fast · English · 0.5×
                      </SelectItem>
                      <SelectItem value="eleven_multilingual_v2">
                        Multilingual v2 · Richest · 1×
                      </SelectItem>
                      <SelectItem value="eleven_v3">
                        Eleven v3 · Expressive · 1×
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between rounded-lg border border-[#EFEBE2] bg-[#FAF8F4] px-3 py-2">
                  <div>
                    <div className="text-xs font-medium text-[#1A1916]">
                      Speaker Boost
                    </div>
                    <div className="text-[10.5px] text-[#6E6A60]">
                      Enhances similarity to your cloned timbre
                    </div>
                  </div>
                  <Switch
                    checked={draft.elevenlabs_use_speaker_boost ?? true}
                    onCheckedChange={(checked) =>
                      setDraft((p) => ({
                        ...p,
                        elevenlabs_use_speaker_boost: checked,
                      }))
                    }
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#4A4740]">
                      Similarity Boost
                    </span>
                    <span className="font-mono font-semibold text-[#1A1916]">
                      {(draft.elevenlabs_similarity_boost ?? 0.85).toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    value={[
                      Math.round(
                        (draft.elevenlabs_similarity_boost ?? 0.85) * 100
                      ),
                    ]}
                    onValueChange={(v) =>
                      setDraft((p) => ({
                        ...p,
                        elevenlabs_similarity_boost: (v[0] ?? 85) / 100,
                      }))
                    }
                    min={0}
                    max={100}
                    step={5}
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#4A4740]">
                      Stability
                    </span>
                    <span className="font-mono font-semibold text-[#1A1916]">
                      {(draft.elevenlabs_stability ?? 0.4).toFixed(2)}
                    </span>
                  </div>
                  <Slider
                    value={[
                      Math.round((draft.elevenlabs_stability ?? 0.4) * 100),
                    ]}
                    onValueChange={(v) =>
                      setDraft((p) => ({
                        ...p,
                        elevenlabs_stability: (v[0] ?? 40) / 100,
                      }))
                    }
                    min={0}
                    max={100}
                    step={5}
                  />
                </div>
              </div>
            </div>
          )}
        </section>

        <Separator />

        {/* AVATAR SECTION */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Video className="h-4 w-4 text-[#2F6F5E]" />
            <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-[#4A4740]">
              3. Twin Avatar Presentation
            </h4>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-3">
            {avatarOptions.map((opt) => {
              const selected = draft.avatar_mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    setDraft((p) => ({ ...p, avatar_mode: opt.id }))
                  }
                  className={cn(
                    "flex flex-col justify-between gap-2 rounded-xl border p-3 text-left transition-all cursor-pointer",
                    selected
                      ? "border-[#1A1916] bg-white ring-1 ring-[#1A1916]/15"
                      : "border-[#E5E0D5] bg-white/70 hover:border-[#CFC8BA]"
                  )}
                >
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-[#1A1916]">
                      {opt.title}
                    </div>
                    <p className="text-[11px] leading-relaxed text-[#6E6A60]">
                      {opt.description}
                    </p>
                  </div>
                  <div className="pt-1">
                    <StatusDot ok={opt.ready} label={opt.readyText} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <DialogFooter className="items-center justify-between border-t border-[#E5E0D5] pt-4 sm:justify-between">
          <div className="text-xs text-[#6E6A60]">
            {savedFlash ? (
              <span className="inline-flex items-center gap-1.5 font-medium text-[#2F6F5E]">
                <Check className="h-3.5 w-3.5" />
                Runtime configuration saved
              </span>
            ) : (
              <span>Changes apply immediately to new turns and sessions.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Close
            </Button>
            <Button type="button" onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : "Save Configuration"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
