"use client";

import * as React from "react";
import {
  AudioWaveform,
  Mic,
  Square,
  Upload,
  Play,
  Pause,
  Trash2,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Volume2,
  Download,
  RefreshCw,
  SlidersHorizontal,
  Save,
  Loader2,
  ChevronDown,
  ChevronUp,
  Cpu,
  Cloud,
  Check,
  Wand2,
  FileAudio,
} from "lucide-react";
import {
  cloneElevenLabsVoice,
  deleteElevenLabsVoice,
  getElevenLabsVoices,
  getProfile,
  getSettings,
  mediaUrl,
  previewVoiceLabTTS,
  updateProfile,
  updateSettings,
  uploadReferenceVoice,
} from "@/lib/api";
import type {
  ElevenLabsVoice,
  ElevenLabsVoicesResponse,
  SettingsResponse,
  UserProfileResponse,
} from "@/lib/types";
import { cn, encodeAudioBufferToWav } from "@/lib/utils";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

// ---------------------------------------------------------------------------
// Curated Voice Lab Constants
// ---------------------------------------------------------------------------

const UNSCRIPTED_PROMPTS = [
  {
    title: "Real Crossroads",
    prompt:
      "Talk for 45–60 seconds about a decision you've been mulling over this week—speak as if explaining it to a close friend over coffee, without polishing your sentences.",
  },
  {
    title: "Home & Rhythm",
    prompt:
      "Describe the neighborhood or city where you feel most yourself, and walk through what an unhurried Saturday morning looks like there.",
  },
  {
    title: "Changed Your Mind",
    prompt:
      "Tell a brief story about a belief or plan you changed your mind on over the last few years—include a couple of honest hesitations and side thoughts.",
  },
  {
    title: "Explain Your Craft",
    prompt:
      "Explain a project, hobby, or technical topic you care deeply about to someone curious who's hearing about it for the first time.",
  },
];

const READING_SCRIPT_PARTS = [
  {
    part: "Part 1 · Natural Cadence",
    text: "Sometimes the hardest choices aren't between right and wrong—they're between two genuinely good lives that pull in opposite directions.",
  },
  {
    part: "Part 2 · Reflective Contrast",
    text: "I want my future selves to speak honestly with me: not just about what worked out, but about what felt heavy on quiet Tuesday mornings.",
  },
  {
    part: "Part 3 · Emotional Texture",
    text: "There's a subtle difference between staying busy and feeling alive. Looking back, the small daily habits mattered far more than the big announcements.",
  },
  {
    part: "Part 4 · Crisp Consonants & Clarity",
    text: "Whether it's five, ten, or thirty years ahead—in Bengaluru, San Francisco, London, or somewhere unexpected—I want to recognize the voice speaking back as truly mine.",
  },
];

const FULL_READING_SCRIPT = READING_SCRIPT_PARTS.map((p) => p.text).join(" ");

const QUICK_ACCENTS = [
  "Indian English",
  "American",
  "British",
  "Australian",
  "Canadian",
  "Irish",
  "Singaporean",
  "Nigerian",
  "International",
];

const ELEVENLABS_MODELS = [
  {
    id: "eleven_flash_v2_5",
    label: "Flash v2.5 — Fast · 32 languages · 0.5× credits",
    shortLabel: "Flash v2.5",
    multiplier: 0.5,
  },
  {
    id: "eleven_flash_v2",
    label: "Flash v2 — Fast · English only · 0.5× credits",
    shortLabel: "Flash v2",
    multiplier: 0.5,
  },
  {
    id: "eleven_multilingual_v2",
    label: "Multilingual v2 — Richest nuance · 1× credits",
    shortLabel: "Multilingual v2",
    multiplier: 1.0,
  },
  {
    id: "eleven_v3",
    label: "Eleven v3 — Expressive · 1× credits",
    shortLabel: "Eleven v3",
    multiplier: 1.0,
  },
];

const SAMPLE_TEST_PHRASES = [
  {
    label: "Ordinary Tuesday",
    text: "Honestly, an ordinary Tuesday ten years in feels quieter than I expected. I still make coffee at seven, look out over the street, and wonder for a second what the other version of me is rushing toward.",
  },
  {
    label: "Candid Trade-off",
    text: "I won't sugarcoat it—this path gave me real autonomy and deeper craft, but I definitely paid for it in slower financial compounding and a couple of friendships that drifted when I moved.",
  },
  {
    label: "Accent Check",
    text: "Wait—let me be completely straight with you about this. Whether we stay put, relocate across time zones, or build something smaller on our own schedule, the real question is what rhythm actually keeps you grounded.",
  },
];

interface QueuedSample {
  id: string;
  blob: Blob;
  filename: string;
  objectUrl: string;
  durationSec: number | null;
  sizeBytes: number;
  source: "recorded" | "uploaded";
}

interface ComparisonTake {
  id: string;
  audioUrl: string;
  provider: "elevenlabs" | "f5_tts";
  modelId: string;
  voiceId: string;
  voiceName: string;
  text: string;
  stability: number;
  similarityBoost: number;
  style: number;
  speed: number;
  speakerBoost: boolean;
  characters: number;
  estimatedCredits: number;
  createdAt: string;
}

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatResetDate(unix?: number | null): string | null {
  if (!unix) return null;
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
    }).format(new Date(unix * 1000));
  } catch {
    return null;
  }
}

function isClonedVoice(v: ElevenLabsVoice): boolean {
  const cat = (v.category || "").toLowerCase();
  return cat === "cloned" || cat === "generated" || cat === "professional";
}

function estimateCredits(
  provider: "elevenlabs" | "f5_tts",
  modelId: string,
  textLength: number
): number {
  if (provider === "f5_tts" || textLength <= 0) return 0;
  const lower = modelId.toLowerCase();
  const multiplier =
    lower.includes("flash") || lower.includes("turbo") ? 0.5 : 1.0;
  return Math.round(textLength * multiplier * 10) / 10;
}

const LIVE_BAR_WEIGHTS = [
  0.34, 0.58, 0.78, 0.94, 0.68, 1.0, 0.88, 0.64, 0.92, 0.76, 0.54, 0.84, 0.62,
  0.42, 0.74, 0.48,
];

export default function VoiceLabPage() {
  // Core server data
  const [voicesData, setVoicesData] =
    React.useState<ElevenLabsVoicesResponse | null>(null);
  const [profile, setProfile] = React.useState<UserProfileResponse | null>(
    null
  );
  const [settings, setSettings] = React.useState<SettingsResponse | null>(null);
  const [loadingInit, setLoadingInit] = React.useState(true);
  const [refreshingVoices, setRefreshingVoices] = React.useState(false);

  // Mobile tab state
  const [mobileTab, setMobileTab] = React.useState<"clone" | "playground">(
    "clone"
  );

  // Panel A — Prompt switcher, Recorder, Samples Queue, Clone Form
  const [promptMode, setPromptMode] = React.useState<"unscripted" | "script">(
    "unscripted"
  );
  const [promptIndex, setPromptIndex] = React.useState(0);
  const [scriptExpanded, setScriptExpanded] = React.useState(true);

  const [isRecording, setIsRecording] = React.useState(false);
  const [recordSeconds, setRecordSeconds] = React.useState(0);
  const [recorderError, setRecorderError] = React.useState<string | null>(null);
  const [samples, setSamples] = React.useState<QueuedSample[]>([]);
  const [isDraggingAudio, setIsDraggingAudio] = React.useState(false);
  const [playingSampleId, setPlayingSampleId] = React.useState<string | null>(
    null
  );

  const [cloneName, setCloneName] = React.useState("My Natural Voice");
  const [cloneAccent, setCloneAccent] = React.useState("");
  const [cloneDescription, setCloneDescription] = React.useState(
    "Warm, grounded conversational tone"
  );
  const [removeBgNoise, setRemoveBgNoise] = React.useState(false);
  const [setAsActiveVoice, setSetAsActiveVoice] = React.useState(true);
  const [f5Transcript, setF5Transcript] = React.useState("");
  const [showF5TranscriptBox, setShowF5TranscriptBox] = React.useState(false);

  const [cloning, setCloning] = React.useState(false);
  const [savingF5Clip, setSavingF5Clip] = React.useState(false);
  const [cloneNotice, setCloneNotice] = React.useState<string | null>(null);
  const [cloneError, setCloneError] = React.useState<string | null>(null);

  // Voice list management
  const [voiceFilter, setVoiceFilter] = React.useState<"all" | "cloned">("all");
  const [previewingVoiceId, setPreviewingVoiceId] = React.useState<
    string | null
  >(null);
  const [confirmDeleteVoiceId, setConfirmDeleteVoiceId] = React.useState<
    string | null
  >(null);
  const [deletingVoiceId, setDeletingVoiceId] = React.useState<string | null>(
    null
  );
  const [activatingVoiceId, setActivatingVoiceId] = React.useState<
    string | null
  >(null);

  // Panel B — TTS Playground & Accent A/B Studio
  const [engine, setEngine] = React.useState<"elevenlabs" | "f5_tts">(
    "elevenlabs"
  );
  const [selectedVoiceId, setSelectedVoiceId] = React.useState("");
  const [manualVoiceIdMode, setManualVoiceIdMode] = React.useState(false);
  const [modelId, setModelId] = React.useState("eleven_flash_v2_5");
  const [testText, setTestText] = React.useState(SAMPLE_TEST_PHRASES[0].text);
  const [refTextOverride, setRefTextOverride] = React.useState("");

  const [stability, setStability] = React.useState(0.4);
  const [similarityBoost, setSimilarityBoost] = React.useState(0.85);
  const [styleExaggeration, setStyleExaggeration] = React.useState(0.0);
  const [speed, setSpeed] = React.useState(1.0);
  const [useSpeakerBoost, setUseSpeakerBoost] = React.useState(true);

  const [generatingSpeech, setGeneratingSpeech] = React.useState(false);
  const [savingDefaults, setSavingDefaults] = React.useState(false);
  const [playgroundNotice, setPlaygroundNotice] = React.useState<string | null>(
    null
  );
  const [playgroundError, setPlaygroundError] = React.useState<string | null>(
    null
  );

  // Comparison Take History + Web Audio Playback
  const [takes, setTakes] = React.useState<ComparisonTake[]>([]);
  const [playingTakeId, setPlayingTakeId] = React.useState<string | null>(null);
  const [playbackLevel, setPlaybackLevel] = React.useState(0);

  // Refs for canvas mic waveform, recorder, inline previews, and Web Audio playback
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const recChunksRef = React.useRef<BlobPart[]>([]);
  const recTimerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const recAudioCtxRef = React.useRef<AudioContext | null>(null);
  const recRafRef = React.useRef<number | null>(null);
  const recSecondsRef = React.useRef<number>(0);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const previewAudioElRef = React.useRef<HTMLAudioElement | null>(null);

  const playCtxRef = React.useRef<AudioContext | null>(null);
  const playSourceRef = React.useRef<AudioBufferSourceNode | null>(null);
  const playAnalyserRef = React.useRef<AnalyserNode | null>(null);
  const playRafRef = React.useRef<number | null>(null);
  const smoothPlayLevelRef = React.useRef<number>(0);

  const samplesRef = React.useRef<QueuedSample[]>([]);
  samplesRef.current = samples;

  // Draw calm resting canvas waveform baseline
  const drawIdleCanvas = React.useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = "#FAF8F4";
    ctx.fillRect(0, 0, width, height);

    const barCount = 44;
    const gap = 4;
    const barWidth = (width - gap * (barCount - 1) - 16) / barCount;
    const midY = height / 2;

    for (let i = 0; i < barCount; i++) {
      const h = 4 + Math.sin(i * 0.55) * 2.5;
      const x = 8 + i * (barWidth + gap);
      ctx.fillStyle = "#D8D1C4";
      ctx.beginPath();
      ctx.roundRect(x, midY - h / 2, barWidth, h, 2);
      ctx.fill();
    }
  }, []);

  React.useEffect(() => {
    drawIdleCanvas();
  }, [drawIdleCanvas]);

  const stopRecordingHardware = React.useCallback(() => {
    if (recTimerRef.current) {
      clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recRafRef.current !== null) {
      cancelAnimationFrame(recRafRef.current);
      recRafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (recAudioCtxRef.current && recAudioCtxRef.current.state !== "closed") {
      recAudioCtxRef.current.close().catch(() => {});
      recAudioCtxRef.current = null;
    }
    drawIdleCanvas();
  }, [drawIdleCanvas]);

  const stopInlinePreview = React.useCallback(() => {
    if (previewAudioElRef.current) {
      previewAudioElRef.current.pause();
      previewAudioElRef.current.currentTime = 0;
      previewAudioElRef.current = null;
    }
    setPlayingSampleId(null);
    setPreviewingVoiceId(null);
  }, []);

  const stopTakePlayback = React.useCallback(() => {
    if (playRafRef.current !== null) {
      cancelAnimationFrame(playRafRef.current);
      playRafRef.current = null;
    }
    if (playSourceRef.current) {
      try {
        playSourceRef.current.onended = null;
        playSourceRef.current.stop();
        playSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      playSourceRef.current = null;
    }
    smoothPlayLevelRef.current = 0;
    setPlaybackLevel(0);
    setPlayingTakeId(null);
  }, []);

  // Cleanup everything on unmount
  React.useEffect(() => {
    return () => {
      stopRecordingHardware();
      stopInlinePreview();
      stopTakePlayback();
      for (const s of samplesRef.current) {
        URL.revokeObjectURL(s.objectUrl);
      }
      if (playCtxRef.current && playCtxRef.current.state !== "closed") {
        playCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopRecordingHardware, stopInlinePreview, stopTakePlayback]);

  // Load initial voices, profile, and settings
  const refreshAll = React.useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshingVoices(true);
    else setLoadingInit(true);
    try {
      const [vRes, pRes, sRes] = await Promise.all([
        getElevenLabsVoices().catch(
          (): ElevenLabsVoicesResponse => ({
            configured: false,
            voices: [],
            subscription: null,
            error: "Could not reach Voice Lab backend.",
          })
        ),
        getProfile().catch(() => null),
        getSettings().catch(() => null),
      ]);

      setVoicesData(vRes);
      if (pRes) {
        setProfile(pRes);
        setF5Transcript((prev) => prev || pRes.reference_voice_transcript || "");
        setRefTextOverride(
          (prev) => prev || pRes.reference_voice_transcript || ""
        );
      }
      if (sRes) {
        setSettings(sRes);
        const rt = sRes.runtime;
        if (!isRefresh) {
          setModelId(rt.elevenlabs_model_id || "eleven_flash_v2_5");
          setStability(
            typeof rt.elevenlabs_stability === "number"
              ? rt.elevenlabs_stability
              : 0.4
          );
          setSimilarityBoost(
            typeof rt.elevenlabs_similarity_boost === "number"
              ? rt.elevenlabs_similarity_boost
              : 0.85
          );
          setStyleExaggeration(
            typeof rt.elevenlabs_style === "number" ? rt.elevenlabs_style : 0.0
          );
          setUseSpeakerBoost(
            typeof rt.elevenlabs_use_speaker_boost === "boolean"
              ? rt.elevenlabs_use_speaker_boost
              : true
          );
          setSpeed(
            typeof rt.elevenlabs_speed === "number" ? rt.elevenlabs_speed : 1.0
          );
          if (!vRes.configured && rt.tts_provider === "f5_tts") {
            setEngine("f5_tts");
          } else if (vRes.configured) {
            setEngine("elevenlabs");
          }
        }
      }

      setSelectedVoiceId((current) => {
        if (current) return current;
        if (pRes?.elevenlabs_voice_id) return pRes.elevenlabs_voice_id;
        const firstVoice = vRes.voices?.[0];
        return firstVoice ? firstVoice.voice_id : "";
      });
    } finally {
      setLoadingInit(false);
      setRefreshingVoices(false);
    }
  }, []);

  React.useEffect(() => {
    refreshAll(false);
  }, [refreshAll]);

  // Measure duration of an uploaded/recorded audio blob cleanly
  const probeAudioDuration = (objectUrl: string): Promise<number | null> => {
    return new Promise((resolve) => {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.onloadedmetadata = () => {
        const d = audio.duration;
        resolve(Number.isFinite(d) ? d : null);
      };
      audio.onerror = () => resolve(null);
      audio.src = objectUrl;
    });
  };

  // Start live browser microphone recording with real-time HTML5 Canvas visualizer
  const startRecording = async () => {
    stopInlinePreview();
    stopTakePlayback();
    setRecorderError(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: false, // Preserve natural accent harmonics!
          autoGainControl: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;
      recChunksRef.current = [];
      recSecondsRef.current = 0;

      // Setup live Web Audio -> HTML5 Canvas waveform bar visualizer
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        recAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);

        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const drawFrame = () => {
          const canvas = canvasRef.current;
          if (!canvas) return;
          const g = canvas.getContext("2d");
          if (!g) return;
          analyser.getByteFrequencyData(freqData);

          const width = canvas.width;
          const height = canvas.height;
          g.clearRect(0, 0, width, height);
          g.fillStyle = "#FAF8F4";
          g.fillRect(0, 0, width, height);

          const barCount = 44;
          const gap = 4;
          const barWidth = (width - gap * (barCount - 1) - 16) / barCount;
          const midY = height / 2;
          const binSpan = Math.max(1, Math.floor((freqData.length * 0.65) / barCount));

          for (let i = 0; i < barCount; i++) {
            let sum = 0;
            for (let j = 0; j < binSpan; j++) {
              sum += freqData[i * binSpan + j] || 0;
            }
            const avg = sum / binSpan / 255;
            const barH = Math.max(5, Math.min(height - 12, avg * (height - 10) * 1.35));
            const x = 8 + i * (barWidth + gap);
            g.fillStyle = avg > 0.14 ? "#B4533C" : "#C9A59B";
            g.beginPath();
            g.roundRect(x, midY - barH / 2, barWidth, barH, 2.5);
            g.fill();
          }

          recRafRef.current = requestAnimationFrame(drawFrame);
        };
        recRafRef.current = requestAnimationFrame(drawFrame);
      }

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
          ? "audio/mp4"
          : "";
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        const elapsed = recSecondsRef.current;
        stopRecordingHardware();
        setIsRecording(false);

        const rawBlob = new Blob(recChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        if (rawBlob.size === 0) return;

        let finalBlob: Blob = rawBlob;
        let ext = "webm";
        let durationSec: number | null = elapsed > 0 ? elapsed : null;

        try {
          const AudioCtxDecode =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtxDecode) {
            const decodeCtx = new AudioCtxDecode();
            const arrBuf = await rawBlob.arrayBuffer();
            const audioBuf = await decodeCtx.decodeAudioData(arrBuf.slice(0));
            durationSec = audioBuf.duration;
            finalBlob = encodeAudioBufferToWav(audioBuf);
            ext = "wav";
            decodeCtx.close().catch(() => {});
          }
        } catch {
          // Keep raw blob if decode fails
        }

        const objectUrl = URL.createObjectURL(finalBlob);
        setSamples((prev) => [
          ...prev,
          {
            id: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            blob: finalBlob,
            filename: `take_${prev.length + 1}.${ext}`,
            objectUrl,
            durationSec,
            sizeBytes: finalBlob.size,
            source: "recorded",
          },
        ]);
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordSeconds(0);
      setIsRecording(true);

      recTimerRef.current = setInterval(() => {
        recSecondsRef.current += 1;
        setRecordSeconds(recSecondsRef.current);
      }, 1000);
    } catch (err) {
      stopRecordingHardware();
      setRecorderError(
        err instanceof Error
          ? err.message
          : "Microphone access denied. You can drag and drop audio clips below instead."
      );
    }
  };

  const stopRecording = () => {
    if (
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state !== "inactive"
    ) {
      mediaRecorderRef.current.stop();
    } else {
      stopRecordingHardware();
      setIsRecording(false);
    }
  };

  const addUploadedFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter(
      (f) => f.size > 0 && (f.type.startsWith("audio/") || /\.(wav|mp3|m4a|webm|ogg|flac)$/i.test(f.name))
    );
    if (incoming.length === 0) return;

    const prepared = await Promise.all(
      incoming.map(async (file) => {
        const objectUrl = URL.createObjectURL(file);
        const durationSec = await probeAudioDuration(objectUrl);
        return {
          id: `up-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          blob: file,
          filename: file.name,
          objectUrl,
          durationSec,
          sizeBytes: file.size,
          source: "uploaded" as const,
        };
      })
    );
    setSamples((prev) => [...prev, ...prepared]);
  };

  const removeSample = (id: string) => {
    if (playingSampleId === id) stopInlinePreview();
    setSamples((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target) URL.revokeObjectURL(target.objectUrl);
      return prev.filter((s) => s.id !== id);
    });
  };

  const togglePlaySample = (sample: QueuedSample) => {
    if (playingSampleId === sample.id) {
      stopInlinePreview();
      return;
    }
    stopTakePlayback();
    stopInlinePreview();
    const audio = new Audio(sample.objectUrl);
    previewAudioElRef.current = audio;
    setPlayingSampleId(sample.id);
    audio.onended = () => setPlayingSampleId(null);
    audio.onerror = () => setPlayingSampleId(null);
    audio.play().catch(() => setPlayingSampleId(null));
  };

  const togglePreviewElevenLabsVoice = (voice: ElevenLabsVoice) => {
    if (!voice.preview_url) return;
    if (previewingVoiceId === voice.voice_id) {
      stopInlinePreview();
      return;
    }
    stopTakePlayback();
    stopInlinePreview();
    const audio = new Audio(voice.preview_url);
    previewAudioElRef.current = audio;
    setPreviewingVoiceId(voice.voice_id);
    audio.onended = () => setPreviewingVoiceId(null);
    audio.onerror = () => setPreviewingVoiceId(null);
    audio.play().catch(() => setPreviewingVoiceId(null));
  };

  // Clone queued samples directly to ElevenLabs
  const handleCloneToElevenLabs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (samples.length === 0 || !cloneName.trim() || cloning) return;

    setCloning(true);
    setCloneError(null);
    setCloneNotice(null);
    try {
      const res = await cloneElevenLabsVoice({
        files: samples.map((s) => ({ blob: s.blob, filename: s.filename })),
        name: cloneName.trim(),
        description: cloneDescription.trim(),
        accent: cloneAccent.trim(),
        remove_background_noise: removeBgNoise,
        set_as_active: setAsActiveVoice,
      });

      setSelectedVoiceId(res.voice_id);
      setEngine("elevenlabs");
      setManualVoiceIdMode(false);
      setCloneNotice(
        `Cloned "${res.name}" (${res.voice_id})${res.set_as_active ? " and set as active Future-Self voice" : ""}. Ready to audition in the TTS Playground!`
      );
      await refreshAll(true);
      setMobileTab("playground");
    } catch (err) {
      setCloneError(
        err instanceof Error ? err.message : "ElevenLabs voice cloning failed."
      );
    } finally {
      setCloning(false);
    }
  };

  // Save first queued sample for Local F5-TTS MLX
  const handleSaveFirstForF5 = async () => {
    const first = samples[0];
    if (!first || savingF5Clip) return;
    setSavingF5Clip(true);
    setCloneError(null);
    setCloneNotice(null);
    try {
      const updated = await uploadReferenceVoice(
        first.blob,
        f5Transcript.trim() || undefined,
        first.filename
      );
      setProfile(updated);
      if (f5Transcript.trim()) {
        setRefTextOverride(f5Transcript.trim());
      }
      setCloneNotice(
        `Saved "${first.filename}" as your local F5-TTS (MLX) reference clip. Switch engine to Local F5-TTS to A/B compare!`
      );
    } catch (err) {
      setCloneError(
        err instanceof Error ? err.message : "Failed to save reference voice."
      );
    } finally {
      setSavingF5Clip(false);
    }
  };

  // Set an existing ElevenLabs voice as active on UserProfile
  const handleSetActiveVoice = async (voice: ElevenLabsVoice) => {
    if (!profile) return;
    setActivatingVoiceId(voice.voice_id);
    setCloneError(null);
    try {
      const updated = await updateProfile({
        name: profile.name,
        age: profile.age,
        location: profile.location,
        current_role: profile.current_role,
        life_story: profile.life_story,
        core_values: profile.core_values,
        key_relationships: profile.key_relationships,
        fears_and_constraints: profile.fears_and_constraints,
        aspirations: profile.aspirations,
        reference_voice_transcript: profile.reference_voice_transcript,
        elevenlabs_voice_id: voice.voice_id,
      });
      setProfile(updated);
      setCloneNotice(`Active Future-Self voice updated to "${voice.name}".`);
    } catch (err) {
      setCloneError(
        err instanceof Error ? err.message : "Could not update active voice."
      );
    } finally {
      setActivatingVoiceId(null);
    }
  };

  const handleDeleteElevenLabsVoice = async (voiceId: string) => {
    setDeletingVoiceId(voiceId);
    setCloneError(null);
    try {
      await deleteElevenLabsVoice(voiceId);
      setConfirmDeleteVoiceId(null);
      if (selectedVoiceId === voiceId) {
        setSelectedVoiceId("");
      }
      await refreshAll(true);
    } catch (err) {
      setCloneError(
        err instanceof Error ? err.message : "Failed to delete voice."
      );
    } finally {
      setDeletingVoiceId(null);
    }
  };

  // Web Audio API playback with live amplitude meter for TTS Playground & Take History
  const ensurePlayAudioCtx = React.useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return null;
    if (!playCtxRef.current || playCtxRef.current.state === "closed") {
      playCtxRef.current = new AudioCtx();
    }
    if (playCtxRef.current.state === "suspended") {
      playCtxRef.current.resume().catch(() => {});
    }
    return playCtxRef.current;
  }, []);

  const playTakeAudio = React.useCallback(
    async (takeId: string, rawAudioPath: string) => {
      const fullUrl = mediaUrl(rawAudioPath);
      if (!fullUrl) return;
      stopInlinePreview();
      stopTakePlayback();

      try {
        const ctx = ensurePlayAudioCtx();
        if (!ctx) throw new Error("Web Audio API unavailable.");
        if (ctx.state === "suspended") await ctx.resume();

        const res = await fetch(fullUrl);
        if (!res.ok) throw new Error(`Audio fetch failed (${res.status}).`);
        const arrBuf = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(arrBuf.slice(0));

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        playAnalyserRef.current = analyser;

        const source = ctx.createBufferSource();
        source.buffer = decoded;
        source.connect(analyser);
        analyser.connect(ctx.destination);
        playSourceRef.current = source;

        const data = new Uint8Array(analyser.frequencyBinCount);
        setPlayingTakeId(takeId);
        setPlaybackLevel(0.18);

        const tick = () => {
          if (!playAnalyserRef.current || !playSourceRef.current) return;
          playAnalyserRef.current.getByteTimeDomainData(data);
          let sumSq = 0;
          for (let i = 0; i < data.length; i++) {
            const norm = (data[i] - 128) / 128;
            sumSq += norm * norm;
          }
          const rms = Math.sqrt(sumSq / data.length);
          const target = Math.min(1, rms * 4.2);
          smoothPlayLevelRef.current =
            smoothPlayLevelRef.current * 0.62 + target * 0.38;
          setPlaybackLevel(smoothPlayLevelRef.current);
          playRafRef.current = requestAnimationFrame(tick);
        };

        source.onended = () => stopTakePlayback();
        source.start(0);
        playRafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        stopTakePlayback();
        setPlaygroundError(
          err instanceof Error ? err.message : "Audio playback failed."
        );
      }
    },
    [ensurePlayAudioCtx, stopInlinePreview, stopTakePlayback]
  );

  // Generate Speech in Playground
  const handleGenerateSpeech = async () => {
    const cleanText = testText.trim();
    if (!cleanText || generatingSpeech) return;

    if (engine === "elevenlabs" && !selectedVoiceId.trim()) {
      setPlaygroundError(
        "Select an ElevenLabs voice (or clone your voice on the left) first."
      );
      return;
    }

    // Unlock AudioContext on click gesture so auto-play works seamlessly
    ensurePlayAudioCtx();
    setGeneratingSpeech(true);
    setPlaygroundError(null);
    setPlaygroundNotice(null);

    try {
      const res = await previewVoiceLabTTS({
        text: cleanText,
        provider: engine,
        voice_id: engine === "elevenlabs" ? selectedVoiceId.trim() : "",
        model_id: engine === "elevenlabs" ? modelId : "f5_tts_mlx",
        stability,
        similarity_boost: similarityBoost,
        style: styleExaggeration,
        use_speaker_boost: useSpeakerBoost,
        speed,
        ref_text:
          engine === "f5_tts" && refTextOverride.trim()
            ? refTextOverride.trim()
            : null,
      });

      const matchedVoice = voicesData?.voices.find(
        (v) => v.voice_id === res.voice_id
      );
      const take: ComparisonTake = {
        id: res.preview_id,
        audioUrl: res.audio_url,
        provider: engine,
        modelId: res.model_id || modelId,
        voiceId: res.voice_id,
        voiceName:
          engine === "f5_tts"
            ? "Local F5-TTS Reference"
            : matchedVoice?.name || res.voice_id || "ElevenLabs Voice",
        text: cleanText,
        stability,
        similarityBoost,
        style: styleExaggeration,
        speed,
        speakerBoost: useSpeakerBoost,
        characters: res.characters,
        estimatedCredits: res.estimated_credits,
        createdAt: new Date().toISOString(),
      };

      setTakes((prev) => [take, ...prev]);
      await playTakeAudio(take.id, take.audioUrl);

      // Gently refresh subscription balance after ElevenLabs generation
      if (engine === "elevenlabs") {
        getElevenLabsVoices()
          .then((v) => setVoicesData(v))
          .catch(() => {});
      }
    } catch (err) {
      setPlaygroundError(
        err instanceof Error ? err.message : "Speech generation failed."
      );
    } finally {
      setGeneratingSpeech(false);
    }
  };

  // Persist selected voice & sliders to RuntimeConfig + UserProfile
  const handleSaveForAllTwins = async () => {
    setSavingDefaults(true);
    setPlaygroundError(null);
    setPlaygroundNotice(null);
    try {
      const updatedSettings = await updateSettings({
        tts_provider: engine,
        elevenlabs_model_id: modelId,
        elevenlabs_stability: stability,
        elevenlabs_similarity_boost: similarityBoost,
        elevenlabs_style: styleExaggeration,
        elevenlabs_use_speaker_boost: useSpeakerBoost,
        elevenlabs_speed: speed,
      });
      setSettings(updatedSettings);

      if (profile) {
        const updatedProfile = await updateProfile({
          name: profile.name,
          age: profile.age,
          location: profile.location,
          current_role: profile.current_role,
          life_story: profile.life_story,
          core_values: profile.core_values,
          key_relationships: profile.key_relationships,
          fears_and_constraints: profile.fears_and_constraints,
          aspirations: profile.aspirations,
          reference_voice_transcript:
            refTextOverride.trim() || profile.reference_voice_transcript,
          elevenlabs_voice_id:
            engine === "elevenlabs" && selectedVoiceId.trim()
              ? selectedVoiceId.trim()
              : profile.elevenlabs_voice_id,
        });
        setProfile(updatedProfile);
      }

      setPlaygroundNotice(
        engine === "elevenlabs"
          ? "Saved ElevenLabs voice, model & accent sliders for all future-self twins."
          : "Saved Local F5-TTS (MLX) as active voice engine for all future-self twins."
      );
    } catch (err) {
      setPlaygroundError(
        err instanceof Error ? err.message : "Could not save voice defaults."
      );
    } finally {
      setSavingDefaults(false);
    }
  };

  const applyAccentLockPreset = () => {
    setStability(0.4);
    setSimilarityBoost(0.85);
    setStyleExaggeration(0.0);
    setSpeed(1.0);
    setUseSpeakerBoost(true);
    setPlaygroundNotice(
      "Applied Accent-Lock Preset (Stability 0.40 · Similarity 0.85 · Style 0.00 · Speaker Boost ON)."
    );
  };

  // Derived UI values
  const sub = voicesData?.subscription ?? null;
  const remainingPct =
    sub && sub.character_limit > 0
      ? Math.max(
          0,
          Math.min(100, Math.round((sub.remaining_characters / sub.character_limit) * 100))
        )
      : 0;
  const resetDateLabel = formatResetDate(sub?.next_character_count_reset_unix);

  const allVoices = voicesData?.voices ?? [];
  const clonedVoices = allVoices.filter(isClonedVoice);
  const displayedVoices =
    voiceFilter === "cloned" ? clonedVoices : allVoices;

  const activeProfileVoice = allVoices.find(
    (v) => v.voice_id === profile?.elevenlabs_voice_id
  );
  const totalSampleDuration = samples.reduce(
    (acc, s) => acc + (s.durationSec ?? 0),
    0
  );
  const estCredits = estimateCredits(engine, modelId, testText.trim().length);
  const currentPrompt = UNSCRIPTED_PROMPTS[promptIndex % UNSCRIPTED_PROMPTS.length];

  return (
    <AppShell fullWidth onSettingsUpdated={(updated) => setSettings(updated)}>
      <div className="space-y-6 pb-14">
        {/* TOP STUDIO HEADER */}
        <section className="rounded-2xl border border-[#E5E0D5] bg-white p-5 sm:p-6 shadow-[0_1px_4px_rgba(26,25,22,0.03)]">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="space-y-2 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="pathC" className="font-mono text-[10px]">
                  <AudioWaveform className="h-3 w-3" />
                  VOICE LAB · INSTANT CLONING &amp; ACCENT STUDIO
                </Badge>
                {settings?.runtime?.tts_provider && (
                  <Badge variant="outline" className="font-mono text-[10px]">
                    Active Engine:{" "}
                    {settings.runtime.tts_provider === "elevenlabs"
                      ? "ElevenLabs"
                      : settings.runtime.tts_provider === "f5_tts"
                        ? "Local F5-TTS MLX ($0)"
                        : "Disabled"}
                  </Badge>
                )}
              </div>
              <h1 className="font-serif text-3xl font-medium tracking-[-0.02em] text-[#1A1916]">
                Voice Lab &amp; Accent Tuning
              </h1>
              <p className="text-sm leading-relaxed text-[#6E6A60]">
                Record natural unscripted speech, clone your voice directly to
                ElevenLabs or local Apple Silicon F5-TTS, and A/B test accent
                fidelity before your future selves speak.
              </p>
            </div>

            {/* Connection + Credit Meter + Active Voice Card */}
            <div className="flex flex-col gap-2.5 sm:flex-row lg:flex-col xl:flex-row lg:items-end xl:items-stretch shrink-0">
              {/* ElevenLabs Credit Meter / Setup Callout */}
              <div className="min-w-[280px] rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-3.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-2 w-2 rounded-full",
                        voicesData?.configured
                          ? "bg-[#2F6F5E]"
                          : "bg-[#9A671F]"
                      )}
                    />
                    <span className="text-xs font-semibold text-[#1A1916]">
                      ElevenLabs{" "}
                      {voicesData?.configured ? "Connected" : "Not Connected"}
                    </span>
                    {sub?.tier && (
                      <Badge variant="secondary" className="px-1.5 py-0 font-mono text-[9.5px] uppercase">
                        {sub.tier}
                      </Badge>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => refreshAll(true)}
                    disabled={refreshingVoices}
                    title="Refresh voices & credit balance"
                  >
                    <RefreshCw
                      className={cn(
                        "h-3.5 w-3.5",
                        refreshingVoices && "animate-spin"
                      )}
                    />
                  </Button>
                </div>

                {loadingInit ? (
                  <div className="h-6 animate-pulse rounded bg-[#EAE5DA]" />
                ) : voicesData?.configured && sub ? (
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 font-mono text-[11px]">
                      <span className="font-semibold text-[#2F6F5E]">
                        {sub.remaining_characters.toLocaleString()}
                        <span className="font-normal text-[#6E6A60]">
                          {" "}
                          / {sub.character_limit.toLocaleString()} credits left
                        </span>
                      </span>
                      {resetDateLabel && (
                        <span className="text-[10px] text-[#8B8579]">
                          Resets {resetDateLabel}
                        </span>
                      )}
                    </div>
                    <Progress
                      value={remainingPct}
                      indicatorClassName="bg-[#2F6F5E]"
                      className="h-1.5"
                    />
                  </div>
                ) : voicesData?.configured ? (
                  <p className="text-[11px] text-[#6E6A60]">
                    API key active · {allVoices.length} voice
                    {allVoices.length === 1 ? "" : "s"} loaded
                    {voicesData.error ? ` (${voicesData.error})` : "."}
                  </p>
                ) : (
                  <p className="text-[11px] leading-relaxed text-[#7D5216]">
                    Run{" "}
                    <code className="rounded bg-[#EFE6D2] px-1 py-0.5 font-mono text-[10px]">
                      npx @elevenlabs/cli@latest onboard init
                    </code>{" "}
                    to link your account via{" "}
                    <code className="font-mono text-[10px]">.env</code>, or use{" "}
                    <strong>Local F5-TTS ($0)</strong> right away.
                  </p>
                )}
              </div>

              {/* Active Future-Self Voice Pill Card */}
              <div className="min-w-[215px] rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-3.5 flex flex-col justify-between gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                  Active Future-Self Voice
                </span>
                <div className="flex items-center gap-2">
                  <Volume2 className="h-4 w-4 shrink-0 text-[#2B4C7E]" />
                  <span className="font-serif text-base font-medium text-[#1A1916] truncate">
                    {activeProfileVoice?.name ||
                      (profile?.elevenlabs_voice_id
                        ? profile.elevenlabs_voice_id
                        : profile?.reference_voice_url
                          ? "Local Reference Clip"
                          : "Not assigned yet")}
                  </span>
                </div>
                <span className="font-mono text-[10px] text-[#8B8579] truncate">
                  {profile?.elevenlabs_voice_id
                    ? `ID · ${profile.elevenlabs_voice_id.slice(0, 14)}…`
                    : profile?.reference_voice_url
                      ? "24kHz WAV ready for MLX"
                      : "Record or pick a voice below"}
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* MOBILE TAB SWITCHER */}
        <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#E5E0D5] bg-[#F2EFE8] p-1 lg:hidden">
          <button
            type="button"
            onClick={() => setMobileTab("clone")}
            className={cn(
              "rounded-lg py-2 text-xs font-medium transition-all cursor-pointer",
              mobileTab === "clone"
                ? "bg-white text-[#1A1916] shadow-xs"
                : "text-[#6E6A60]"
            )}
          >
            1. Record &amp; Clone
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("playground")}
            className={cn(
              "rounded-lg py-2 text-xs font-medium transition-all cursor-pointer",
              mobileTab === "playground"
                ? "bg-white text-[#1A1916] shadow-xs"
                : "text-[#6E6A60]"
            )}
          >
            2. TTS Playground &amp; A/B
          </button>
        </div>

        {/* TWO-COLUMN STUDIO WORKSPACE */}
        <div className="grid gap-6 lg:grid-cols-12 items-start">
          {/* ============================================================== */}
          {/* PANEL A: VOICE RECORDER & INSTANT VOICE CLONER                 */}
          {/* ============================================================== */}
          <div
            className={cn(
              "lg:col-span-6 space-y-5",
              mobileTab !== "clone" && "hidden lg:block"
            )}
          >
            {/* Recorder + Speaking Prompt Switcher */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Mic className="h-4 w-4 text-[#B4533C]" />
                    <CardTitle>Record &amp; Queue Voice Samples</CardTitle>
                  </div>
                  <Badge variant="amber" className="font-mono text-[10px]">
                    24kHz PCM WAV
                  </Badge>
                </div>
                <CardDescription>
                  Speak naturally in a quiet room. Unscripted talking captures
                  real intonation and regional accent better than stiff reading.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* Speaking Prompt Switcher */}
                <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex rounded-lg border border-[#E5E0D5] bg-[#F2EFE8] p-0.5">
                      <button
                        type="button"
                        onClick={() => setPromptMode("unscripted")}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer",
                          promptMode === "unscripted"
                            ? "bg-white text-[#1A1916] shadow-xs"
                            : "text-[#6E6A60] hover:text-[#1A1916]"
                        )}
                      >
                        Unscripted (Best for Accent)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPromptMode("script")}
                        className={cn(
                          "rounded-md px-2.5 py-1 text-[11px] font-medium transition-all cursor-pointer",
                          promptMode === "script"
                            ? "bg-white text-[#1A1916] shadow-xs"
                            : "text-[#6E6A60] hover:text-[#1A1916]"
                        )}
                      >
                        Reading Script
                      </button>
                    </div>

                    {promptMode === "unscripted" ? (
                      <div className="flex items-center gap-1">
                        {UNSCRIPTED_PROMPTS.map((p, idx) => (
                          <button
                            key={p.title}
                            type="button"
                            onClick={() => setPromptIndex(idx)}
                            className={cn(
                              "h-6 w-6 rounded-full font-mono text-[10px] font-semibold transition-colors cursor-pointer",
                              promptIndex === idx
                                ? "bg-[#1A1916] text-[#F8F6F1]"
                                : "border border-[#E5E0D5] bg-white text-[#6E6A60] hover:text-[#1A1916]"
                            )}
                            title={p.title}
                          >
                            {idx + 1}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setScriptExpanded((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4A4740] hover:text-[#1A1916] cursor-pointer"
                      >
                        {scriptExpanded ? "Collapse" : "Expand"}
                        {scriptExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>
                    )}
                  </div>

                  {promptMode === "unscripted" ? (
                    <div className="space-y-1">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#2F6F5E]">
                        Prompt {promptIndex + 1} · {currentPrompt.title}
                      </div>
                      <p className="font-serif italic text-[14.5px] leading-relaxed text-[#1A1916]">
                        &ldquo;{currentPrompt.prompt}&rdquo;
                      </p>
                    </div>
                  ) : (
                    scriptExpanded && (
                      <div className="space-y-2.5">
                        {READING_SCRIPT_PARTS.map((part) => (
                          <div key={part.part} className="space-y-0.5">
                            <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#8B8579]">
                              {part.part}
                            </div>
                            <p className="font-serif italic text-[13.5px] leading-relaxed text-[#2C2A26]">
                              &ldquo;{part.text}&rdquo;
                            </p>
                          </div>
                        ))}
                      </div>
                    )
                  )}
                </div>

                {/* Live Canvas Mic Waveform + Controls */}
                <div className="rounded-xl border border-[#E5E0D5] bg-white p-3.5 space-y-3">
                  <div className="overflow-hidden rounded-lg border border-[#EFEBE2] bg-[#FAF8F4]">
                    <canvas
                      ref={canvasRef}
                      width={560}
                      height={74}
                      className="h-[74px] w-full block"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {!isRecording ? (
                        <Button
                          type="button"
                          onClick={startRecording}
                          size="sm"
                        >
                          <Mic className="h-3.5 w-3.5" />
                          Start Recording
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          variant="destructive"
                          onClick={stopRecording}
                          size="sm"
                        >
                          <Square className="h-3 w-3 fill-current" />
                          Stop &amp; Add Take
                        </Button>
                      )}

                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            "h-2 w-2 rounded-full",
                            isRecording
                              ? "bg-[#B4533C] animate-pulse"
                              : "bg-[#D5CEC0]"
                          )}
                        />
                        <span className="font-mono text-sm font-semibold text-[#1A1916]">
                          {formatTimer(recordSeconds)}
                        </span>
                      </div>
                    </div>

                    <span className="font-mono text-[10.5px] text-[#6E6A60]">
                      Ideal: 30–90s clean speech
                    </span>
                  </div>

                  {recorderError && (
                    <div className="flex items-start gap-1.5 rounded-lg border border-[#E8C5BC] bg-[#FAF0ED] px-3 py-2 text-xs text-[#B4533C]">
                      <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                      <span>{recorderError}</span>
                    </div>
                  )}
                </div>

                {/* Drag-and-Drop Multi-File Audio Uploader */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingAudio(true);
                  }}
                  onDragLeave={() => setIsDraggingAudio(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingAudio(false);
                    if (e.dataTransfer.files?.length) {
                      addUploadedFiles(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={cn(
                    "flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 border-dashed px-4 py-3 transition-colors",
                    isDraggingAudio
                      ? "border-[#2F6F5E] bg-[#EDF5F2]/60"
                      : "border-[#D8D1C4] bg-[#FAF8F4]/70 hover:border-[#B5AD9E]"
                  )}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="audio/*,.wav,.mp3,.m4a,.webm,.ogg,.flac"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        addUploadedFiles(e.target.files);
                        e.target.value = "";
                      }
                    }}
                  />
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E5E0D5] bg-white text-[#4A4740]">
                      <Upload className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1A1916]">
                        Drop audio clips here or click to browse
                      </div>
                      <div className="text-[11px] text-[#8B8579]">
                        Supports multiple .wav, .mp3, .m4a, or .webm samples
                      </div>
                    </div>
                  </div>
                  <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                    + Add Files
                  </Badge>
                </div>

                {/* Samples Queue */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#6E6A60]">
                      Samples Queue ({samples.length})
                    </span>
                    {samples.length > 0 && (
                      <span className="font-mono text-[11px] text-[#2F6F5E]">
                        Total{" "}
                        {totalSampleDuration > 0
                          ? formatTimer(totalSampleDuration)
                          : `${samples.length} clip${samples.length === 1 ? "" : "s"}`}
                      </span>
                    )}
                  </div>

                  {samples.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-[#E5E0D5] bg-[#FAF8F4]/50 px-4 py-5 text-center text-xs text-[#8B8579]">
                      Record a take above or drop audio files to build your
                      cloning sample set.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {samples.map((sample, idx) => {
                        const playing = playingSampleId === sample.id;
                        return (
                          <div
                            key={sample.id}
                            className="flex items-center justify-between gap-2.5 rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] px-3 py-2"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() => togglePlaySample(sample)}
                                className={cn(
                                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors cursor-pointer",
                                  playing
                                    ? "border-[#2F6F5E] bg-[#2F6F5E] text-white"
                                    : "border-[#D8D1C4] bg-white text-[#1A1916] hover:border-[#1A1916]"
                                )}
                                aria-label={playing ? "Pause sample" : "Play sample"}
                              >
                                {playing ? (
                                  <Pause className="h-3 w-3 fill-current" />
                                ) : (
                                  <Play className="h-3 w-3 fill-current ml-0.5" />
                                )}
                              </button>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-[#1A1916]">
                                    {sample.filename}
                                  </span>
                                  {idx === 0 && (
                                    <Badge
                                      variant="secondary"
                                      className="px-1.5 py-0 font-mono text-[9px]"
                                    >
                                      Primary
                                    </Badge>
                                  )}
                                </div>
                                <div className="flex items-center gap-2 font-mono text-[10px] text-[#8B8579]">
                                  <span>
                                    {sample.durationSec !== null
                                      ? formatTimer(sample.durationSec)
                                      : "Audio"}
                                  </span>
                                  <span>·</span>
                                  <span>{formatBytes(sample.sizeBytes)}</span>
                                  <span>·</span>
                                  <span className="capitalize">
                                    {sample.source}
                                  </span>
                                </div>
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => removeSample(sample.id)}
                              className="text-[#8B8579] hover:text-[#B4533C]"
                              aria-label="Remove sample"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <Separator />

                {/* Instant Voice Clone Form */}
                <form onSubmit={handleCloneToElevenLabs} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Voice Name
                      </label>
                      <Input
                        value={cloneName}
                        onChange={(e) => setCloneName(e.target.value)}
                        placeholder="My Natural Voice"
                        required
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Regional Accent Label
                      </label>
                      <Input
                        value={cloneAccent}
                        onChange={(e) => setCloneAccent(e.target.value)}
                        placeholder="e.g. Indian English, British..."
                      />
                    </div>
                  </div>

                  {/* Quick Accent Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[10px] text-[#8B8579]">
                      Accents:
                    </span>
                    {QUICK_ACCENTS.map((acc) => {
                      const active =
                        cloneAccent.trim().toLowerCase() === acc.toLowerCase();
                      return (
                        <button
                          key={acc}
                          type="button"
                          onClick={() => setCloneAccent(active ? "" : acc)}
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[11px] transition-colors cursor-pointer",
                            active
                              ? "border-[#1A1916] bg-[#1A1916] text-[#F8F6F1]"
                              : "border-[#E5E0D5] bg-[#FAF8F4] text-[#4A4740] hover:border-[#CFC8BA]"
                          )}
                        >
                          {acc}
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Voice Description{" "}
                      <span className="font-normal text-[#8B8579]">
                        (optional)
                      </span>
                    </label>
                    <Input
                      value={cloneDescription}
                      onChange={(e) => setCloneDescription(e.target.value)}
                      placeholder="Warm, grounded conversational tone"
                    />
                  </div>

                  {/* Switches */}
                  <div className="space-y-2.5 rounded-xl border border-[#EFEBE2] bg-[#FAF8F4] p-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-medium text-[#1A1916]">
                          Remove background noise
                        </div>
                        <p className="text-[11px] leading-snug text-[#9A671F]">
                          Keep off in quiet rooms to preserve natural accent
                          &amp; consonant clarity.
                        </p>
                      </div>
                      <Switch
                        checked={removeBgNoise}
                        onCheckedChange={setRemoveBgNoise}
                      />
                    </div>

                    <Separator />

                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium text-[#1A1916]">
                          Set as active Future-Self voice
                        </div>
                        <p className="text-[11px] text-[#6E6A60]">
                          Saves cloned voice ID directly to your profile.
                        </p>
                      </div>
                      <Switch
                        checked={setAsActiveVoice}
                        onCheckedChange={setSetAsActiveVoice}
                      />
                    </div>
                  </div>

                  {/* Optional transcript drawer for local F5-TTS save */}
                  {samples.length > 0 && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => setShowF5TranscriptBox((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6E6A60] hover:text-[#1A1916] cursor-pointer"
                      >
                        <FileAudio className="h-3.5 w-3.5" />
                        Optional transcript for Local F5-TTS (MLX)
                        {showF5TranscriptBox ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                      </button>
                      {showF5TranscriptBox && (
                        <div className="space-y-1.5">
                          <Textarea
                            value={f5Transcript}
                            onChange={(e) => setF5Transcript(e.target.value)}
                            placeholder="Exact words spoken in your first clip (optional — improves local F5-TTS MLX fidelity)..."
                            rows={2}
                            className="text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setF5Transcript(FULL_READING_SCRIPT)
                            }
                            className="text-[11px] font-medium text-[#2B4C7E] hover:underline cursor-pointer"
                          >
                            Fill with reading script
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {cloneNotice && (
                    <div className="flex items-start gap-2 rounded-xl border border-[#BDD9D0] bg-[#EDF5F2] px-3.5 py-2.5 text-xs text-[#2F6F5E]">
                      <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>{cloneNotice}</span>
                    </div>
                  )}

                  {cloneError && (
                    <div className="flex items-start gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-3.5 py-2.5 text-xs text-[#B4533C]">
                      <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                      <span>{cloneError}</span>
                    </div>
                  )}

                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button
                      type="submit"
                      className="flex-1"
                      disabled={
                        samples.length === 0 ||
                        !cloneName.trim() ||
                        cloning ||
                        !voicesData?.configured
                      }
                    >
                      {cloning ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Cloning to ElevenLabs...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          Clone Voice to ElevenLabs
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      disabled={samples.length === 0 || savingF5Clip}
                      onClick={handleSaveFirstForF5}
                    >
                      {savingF5Clip ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          Saving...
                        </>
                      ) : (
                        <>
                          <Cpu className="h-3.5 w-3.5" />
                          Save First Clip for Local F5-TTS (MLX)
                        </>
                      )}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            {/* Your ElevenLabs Voices List */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <CardTitle>Your ElevenLabs Voices</CardTitle>
                    <CardDescription>
                      Cloned voices appear first. Audition samples, load into the
                      playground, or assign as your active twin voice.
                    </CardDescription>
                  </div>
                  <div className="inline-flex rounded-lg border border-[#E5E0D5] bg-[#F2EFE8] p-0.5">
                    <button
                      type="button"
                      onClick={() => setVoiceFilter("all")}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer",
                        voiceFilter === "all"
                          ? "bg-white text-[#1A1916] shadow-xs"
                          : "text-[#6E6A60]"
                      )}
                    >
                      All ({allVoices.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setVoiceFilter("cloned")}
                      className={cn(
                        "rounded-md px-2.5 py-1 text-[11px] font-medium cursor-pointer",
                        voiceFilter === "cloned"
                          ? "bg-white text-[#1A1916] shadow-xs"
                          : "text-[#6E6A60]"
                      )}
                    >
                      Cloned ({clonedVoices.length})
                    </button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {!voicesData?.configured ? (
                  <div className="rounded-xl border border-dashed border-[#D8D1C4] bg-[#FAF8F4] p-5 text-center text-xs text-[#6E6A60]">
                    Connect ElevenLabs via{" "}
                    <code className="font-mono text-[11px]">
                      npx @elevenlabs/cli@latest onboard init
                    </code>{" "}
                    to browse and manage your cloud voices.
                  </div>
                ) : displayedVoices.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D8D1C4] bg-[#FAF8F4] p-5 text-center text-xs text-[#6E6A60]">
                    {voiceFilter === "cloned"
                      ? "No cloned voices yet—record a take above and clone your first voice!"
                      : "No voices returned by ElevenLabs."}
                  </div>
                ) : (
                  <div className="max-h-[380px] space-y-2 overflow-y-auto pr-1">
                    {displayedVoices.map((voice) => {
                      const cloned = isClonedVoice(voice);
                      const isActiveForTwins =
                        profile?.elevenlabs_voice_id === voice.voice_id;
                      const isSelectedInPlayground =
                        selectedVoiceId === voice.voice_id;
                      const isPreviewing = previewingVoiceId === voice.voice_id;
                      const accentLabel =
                        voice.labels?.accent || voice.labels?.language;
                      const confirmingDelete =
                        confirmDeleteVoiceId === voice.voice_id;

                      return (
                        <div
                          key={voice.voice_id}
                          className={cn(
                            "rounded-xl border p-3 transition-colors",
                            isSelectedInPlayground
                              ? "border-[#2B4C7E] bg-[#EEF3F9]/45"
                              : "border-[#E5E0D5] bg-[#FAF8F4]/70 hover:bg-[#FAF8F4]"
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  togglePreviewElevenLabsVoice(voice)
                                }
                                disabled={!voice.preview_url}
                                className={cn(
                                  "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border transition-colors",
                                  !voice.preview_url
                                    ? "border-[#E5E0D5] bg-[#F2EFE8] text-[#B5AD9E] cursor-not-allowed"
                                    : isPreviewing
                                      ? "border-[#2F6F5E] bg-[#2F6F5E] text-white cursor-pointer"
                                      : "border-[#D8D1C4] bg-white text-[#1A1916] hover:border-[#1A1916] cursor-pointer"
                                )}
                                title={
                                  voice.preview_url
                                    ? "Play voice sample"
                                    : "No preview sample available"
                                }
                              >
                                {isPreviewing ? (
                                  <Pause className="h-3 w-3 fill-current" />
                                ) : (
                                  <Play className="h-3 w-3 fill-current ml-0.5" />
                                )}
                              </button>

                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-serif text-sm font-medium text-[#1A1916]">
                                    {voice.name}
                                  </span>
                                  {cloned && (
                                    <Badge
                                      variant="pathC"
                                      className="px-1.5 py-0 text-[9.5px]"
                                    >
                                      Cloned
                                    </Badge>
                                  )}
                                  {accentLabel && (
                                    <Badge
                                      variant="amber"
                                      className="px-1.5 py-0 text-[9.5px] capitalize"
                                    >
                                      {accentLabel}
                                    </Badge>
                                  )}
                                  {isActiveForTwins && (
                                    <Badge
                                      variant="pathA"
                                      className="px-1.5 py-0 text-[9.5px]"
                                    >
                                      <Check className="h-2.5 w-2.5" />
                                      Active Twin Voice
                                    </Badge>
                                  )}
                                </div>
                                {voice.description && (
                                  <p className="mt-0.5 line-clamp-1 text-[11px] text-[#6E6A60]">
                                    {voice.description}
                                  </p>
                                )}
                              </div>
                            </div>

                            {cloned && (
                              <div className="shrink-0">
                                {confirmingDelete ? (
                                  <div className="flex items-center gap-1">
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      size="sm"
                                      className="h-6 px-2 text-[10px]"
                                      disabled={
                                        deletingVoiceId === voice.voice_id
                                      }
                                      onClick={() =>
                                        handleDeleteElevenLabsVoice(
                                          voice.voice_id
                                        )
                                      }
                                    >
                                      {deletingVoiceId === voice.voice_id
                                        ? "..."
                                        : "Delete"}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      className="h-6 px-1.5 text-[10px]"
                                      onClick={() =>
                                        setConfirmDeleteVoiceId(null)
                                      }
                                    >
                                      No
                                    </Button>
                                  </div>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    onClick={() =>
                                      setConfirmDeleteVoiceId(voice.voice_id)
                                    }
                                    className="text-[#8B8579] hover:text-[#B4533C]"
                                    title="Delete cloned voice"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-2 pl-9">
                            <Button
                              type="button"
                              variant={
                                isSelectedInPlayground ? "default" : "outline"
                              }
                              size="sm"
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => {
                                setSelectedVoiceId(voice.voice_id);
                                setEngine("elevenlabs");
                                setManualVoiceIdMode(false);
                                setMobileTab("playground");
                              }}
                            >
                              {isSelectedInPlayground
                                ? "In Playground"
                                : "Use in Playground"}
                            </Button>

                            {!isActiveForTwins && (
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                className="h-7 px-2.5 text-[11px]"
                                disabled={activatingVoiceId === voice.voice_id}
                                onClick={() => handleSetActiveVoice(voice)}
                              >
                                {activatingVoiceId === voice.voice_id
                                  ? "Saving..."
                                  : "Set Active for Twins"}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* ============================================================== */}
          {/* PANEL B: TTS PLAYGROUND & ACCENT A/B STUDIO                    */}
          {/* ============================================================== */}
          <div
            className={cn(
              "lg:col-span-6 space-y-5",
              mobileTab !== "playground" && "hidden lg:block"
            )}
          >
            <Card>
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <SlidersHorizontal className="h-4 w-4 text-[#2F6F5E]" />
                    <CardTitle>TTS Playground &amp; Accent A/B Studio</CardTitle>
                  </div>
                  <Badge
                    variant={engine === "f5_tts" ? "pathC" : "pathA"}
                    className="font-mono text-[10px]"
                  >
                    {engine === "f5_tts"
                      ? "$0 · LOCAL MLX"
                      : `~${estCredits} CREDITS`}
                  </Badge>
                </div>
                <CardDescription>
                  Audition phrases side by side across ElevenLabs models and
                  Local F5-TTS MLX, then save your winning voice &amp; sliders
                  for all twin conversations.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Engine Switch */}
                <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#E5E0D5] bg-[#F2EFE8] p-1">
                  <button
                    type="button"
                    onClick={() => setEngine("elevenlabs")}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-medium transition-all cursor-pointer",
                      engine === "elevenlabs"
                        ? "bg-white text-[#1A1916] shadow-xs"
                        : "text-[#6E6A60] hover:text-[#1A1916]"
                    )}
                  >
                    <Cloud className="h-3.5 w-3.5 text-[#2B4C7E]" />
                    ElevenLabs Cloud
                  </button>
                  <button
                    type="button"
                    onClick={() => setEngine("f5_tts")}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-lg py-2 px-3 text-xs font-medium transition-all cursor-pointer",
                      engine === "f5_tts"
                        ? "bg-white text-[#1A1916] shadow-xs"
                        : "text-[#6E6A60] hover:text-[#1A1916]"
                    )}
                  >
                    <Cpu className="h-3.5 w-3.5 text-[#2F6F5E]" />
                    Local F5-TTS (MLX — $0)
                  </button>
                </div>

                {/* Engine-specific voice & model selectors */}
                {engine === "elevenlabs" ? (
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-medium text-[#4A4740]">
                          Voice
                        </label>
                        <button
                          type="button"
                          onClick={() => setManualVoiceIdMode((v) => !v)}
                          className="text-[10.5px] font-medium text-[#2B4C7E] hover:underline cursor-pointer"
                        >
                          {manualVoiceIdMode ? "Pick from list" : "Manual ID"}
                        </button>
                      </div>

                      {manualVoiceIdMode || allVoices.length === 0 ? (
                        <Input
                          value={selectedVoiceId}
                          onChange={(e) => setSelectedVoiceId(e.target.value)}
                          placeholder="Paste ElevenLabs voice_id..."
                          className="font-mono text-xs"
                        />
                      ) : (
                        <Select
                          value={selectedVoiceId}
                          onValueChange={setSelectedVoiceId}
                        >
                          <SelectTrigger className="text-xs">
                            <SelectValue placeholder="Choose an ElevenLabs voice..." />
                          </SelectTrigger>
                          <SelectContent>
                            {allVoices
                              .filter((v) => Boolean(v.voice_id))
                              .map((v) => {
                                const tag = isClonedVoice(v)
                                  ? "Cloned"
                                  : v.labels?.accent || v.category;
                                return (
                                  <SelectItem
                                    key={v.voice_id}
                                    value={v.voice_id}
                                  >
                                    {v.name}
                                    {tag ? ` · ${tag}` : ""}
                                  </SelectItem>
                                );
                              })}
                          </SelectContent>
                        </Select>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Model
                      </label>
                      <Select value={modelId} onValueChange={setModelId}>
                        <SelectTrigger className="text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ELEVENLABS_MODELS.map((m) => (
                            <SelectItem key={m.id} value={m.id}>
                              {m.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[#BDD9D0] bg-[#EDF5F2]/55 p-3.5 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#2F6F5E]">
                        Apple Silicon Local Voice Clone ($0)
                      </span>
                      <Badge
                        variant={
                          profile?.reference_voice_url ? "pathC" : "amber"
                        }
                        className="text-[10px]"
                      >
                        {profile?.reference_voice_url
                          ? "Reference WAV ready"
                          : "Save clip in Panel A"}
                      </Badge>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[#38574E]">
                        Reference Clip Transcript (optional override)
                      </label>
                      <Input
                        value={refTextOverride}
                        onChange={(e) => setRefTextOverride(e.target.value)}
                        placeholder="Exact words spoken in your saved reference WAV..."
                        className="bg-white text-xs"
                      />
                    </div>
                  </div>
                )}

                {/* Sample Test Phrases + Text Box */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-[#8B8579]">
                        Test phrases:
                      </span>
                      {SAMPLE_TEST_PHRASES.map((phrase) => (
                        <button
                          key={phrase.label}
                          type="button"
                          onClick={() => setTestText(phrase.text)}
                          className="rounded-full border border-[#E5E0D5] bg-[#FAF8F4] px-2.5 py-0.5 text-[11px] font-medium text-[#4A4740] transition-colors hover:border-[#CFC8BA] hover:text-[#1A1916] cursor-pointer"
                        >
                          {phrase.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <Textarea
                    value={testText}
                    onChange={(e) => setTestText(e.target.value)}
                    placeholder="Type a line your future self might say to test pronunciation, cadence, and accent fidelity..."
                    rows={4}
                    maxLength={2500}
                    className="bg-[#FAF8F4] text-sm leading-relaxed"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-[#6E6A60]">
                    <span>{testText.trim().length} / 2,500 chars</span>
                    <span
                      className={cn(
                        "rounded-full border px-2.5 py-0.5 text-[10.5px] font-medium",
                        engine === "f5_tts"
                          ? "border-[#BDD9D0] bg-[#EDF5F2] text-[#2F6F5E]"
                          : "border-[#E6CE9E] bg-[#FBF4E8] text-[#9A671F]"
                      )}
                    >
                      {engine === "f5_tts"
                        ? "Est. cost: 0 credits ($0 local)"
                        : `Est. cost: ~${estCredits} credits`}
                    </span>
                  </div>
                </div>

                {/* Accent & Prosody Sliders (ElevenLabs) */}
                {engine === "elevenlabs" && (
                  <div className="rounded-xl border border-[#E5E0D5] bg-[#FAF8F4] p-4 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-[#1A1916]">
                          Accent &amp; Prosody Sliders
                        </div>
                        <p className="text-[11px] text-[#6E6A60]">
                          Recommended for preserving natural accent: Stability
                          0.40, Similarity 0.85, Style 0.00.
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 px-2.5 text-[11px]"
                        onClick={applyAccentLockPreset}
                      >
                        <Wand2 className="h-3 w-3 text-[#2F6F5E]" />
                        Accent-Lock Preset
                      </Button>
                    </div>

                    <div className="grid gap-4 sm:grid-cols-2">
                      {/* Stability */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#4A4740]">
                            Stability
                          </span>
                          <span className="font-mono font-semibold text-[#1A1916]">
                            {stability.toFixed(2)}
                          </span>
                        </div>
                        <Slider
                          value={[Math.round(stability * 100)]}
                          onValueChange={(v) => setStability((v[0] ?? 40) / 100)}
                          min={0}
                          max={100}
                          step={5}
                        />
                        <div className="flex justify-between font-mono text-[9.5px] text-[#8B8579]">
                          <span>More expressive</span>
                          <span>More uniform</span>
                        </div>
                      </div>

                      {/* Similarity Boost */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#4A4740]">
                            Similarity Boost
                          </span>
                          <span className="font-mono font-semibold text-[#1A1916]">
                            {similarityBoost.toFixed(2)}
                          </span>
                        </div>
                        <Slider
                          value={[Math.round(similarityBoost * 100)]}
                          onValueChange={(v) =>
                            setSimilarityBoost((v[0] ?? 85) / 100)
                          }
                          min={0}
                          max={100}
                          step={5}
                        />
                        <div className="flex justify-between font-mono text-[9.5px] text-[#8B8579]">
                          <span>Looser</span>
                          <span>Locks accent</span>
                        </div>
                      </div>

                      {/* Style Exaggeration */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#4A4740]">
                            Style Exaggeration
                          </span>
                          <span className="font-mono font-semibold text-[#1A1916]">
                            {styleExaggeration.toFixed(2)}
                          </span>
                        </div>
                        <Slider
                          value={[Math.round(styleExaggeration * 100)]}
                          onValueChange={(v) =>
                            setStyleExaggeration((v[0] ?? 0) / 100)
                          }
                          min={0}
                          max={100}
                          step={5}
                        />
                        <div className="flex justify-between font-mono text-[9.5px] text-[#8B8579]">
                          <span>0.00 natural</span>
                          <span>Theatrical</span>
                        </div>
                      </div>

                      {/* Speed */}
                      <div className="space-y-2">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[#4A4740]">
                            Speaking Speed
                          </span>
                          <span className="font-mono font-semibold text-[#1A1916]">
                            {speed.toFixed(2)}×
                          </span>
                        </div>
                        <Slider
                          value={[Math.round(speed * 100)]}
                          onValueChange={(v) => setSpeed((v[0] ?? 100) / 100)}
                          min={70}
                          max={120}
                          step={5}
                        />
                        <div className="flex justify-between font-mono text-[9.5px] text-[#8B8579]">
                          <span>0.70× slower</span>
                          <span>1.20× brisk</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#E5E0D5] pt-3">
                      <div>
                        <div className="text-xs font-medium text-[#1A1916]">
                          Speaker Boost
                        </div>
                        <div className="text-[11px] text-[#6E6A60]">
                          Boosts vocal presence and similarity to your original
                          voice.
                        </div>
                      </div>
                      <Switch
                        checked={useSpeakerBoost}
                        onCheckedChange={setUseSpeakerBoost}
                      />
                    </div>
                  </div>
                )}

                {/* Live Web Audio Playback Waveform Bar */}
                {playingTakeId && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-[#BDD9D0] bg-[#EDF5F2] px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Volume2 className="h-4 w-4 text-[#2F6F5E] shrink-0" />
                      <span className="text-xs font-medium text-[#2F6F5E]">
                        Auditioning take…
                      </span>
                      <div className="flex items-end gap-[3px] h-5">
                        {LIVE_BAR_WEIGHTS.map((w, idx) => {
                          const pct = Math.max(
                            18,
                            Math.min(
                              100,
                              Math.round((0.16 + playbackLevel * w) * 100)
                            )
                          );
                          return (
                            <span
                              key={idx}
                              className="w-[3px] rounded-full bg-[#2F6F5E] transition-[height] duration-75"
                              style={{ height: `${pct}%` }}
                            />
                          );
                        })}
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 border-[#BDD9D0] bg-white text-xs text-[#2F6F5E]"
                      onClick={stopTakePlayback}
                    >
                      <Square className="h-2.5 w-2.5 fill-current" />
                      Stop
                    </Button>
                  </div>
                )}

                {playgroundNotice && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#BDD9D0] bg-[#EDF5F2] px-3.5 py-2.5 text-xs text-[#2F6F5E]">
                    <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>{playgroundNotice}</span>
                  </div>
                )}

                {playgroundError && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-3.5 py-2.5 text-xs text-[#B4533C]">
                    <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                    <span>{playgroundError}</span>
                  </div>
                )}

                {/* Generate + Save Defaults CTA Row */}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Button
                    type="button"
                    variant="sage"
                    className="flex-1"
                    disabled={
                      generatingSpeech ||
                      !testText.trim() ||
                      (engine === "elevenlabs" && !voicesData?.configured)
                    }
                    onClick={handleGenerateSpeech}
                  >
                    {generatingSpeech ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Generating Speech...
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-4 w-4" />
                        Generate Speech
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="default"
                    disabled={savingDefaults}
                    onClick={handleSaveForAllTwins}
                  >
                    {savingDefaults ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="h-3.5 w-3.5" />
                        Save Voice &amp; Sliders for All Twins
                      </>
                    )}
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* Comparison Take History */}
            <Card>
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle>Comparison Take History</CardTitle>
                    <CardDescription>
                      Click Play on consecutive takes to compare accent warmth,
                      pacing, and ElevenLabs vs. local F5-TTS MLX.
                    </CardDescription>
                  </div>
                  {takes.length > 0 && (
                    <span className="font-mono text-xs text-[#6E6A60]">
                      {takes.length} take{takes.length === 1 ? "" : "s"}
                    </span>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                {takes.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#D8D1C4] bg-[#FAF8F4]/60 px-4 py-8 text-center space-y-1.5">
                    <AudioWaveform className="mx-auto h-6 w-6 text-[#9C9689]" />
                    <p className="text-xs font-medium text-[#4A4740]">
                      No audition takes generated yet
                    </p>
                    <p className="text-[11px] text-[#8B8579]">
                      Generate a line above with two different settings or
                      engines to compare them side by side here.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                    {takes.map((take, idx) => {
                      const isPlaying = playingTakeId === take.id;
                      const downloadHref = mediaUrl(take.audioUrl) || "#";
                      const modelLabel =
                        ELEVENLABS_MODELS.find((m) => m.id === take.modelId)
                          ?.shortLabel || take.modelId;

                      return (
                        <div
                          key={take.id}
                          className={cn(
                            "rounded-xl border p-3.5 space-y-2 transition-colors",
                            isPlaying
                              ? "border-[#2F6F5E] bg-[#EDF5F2]/55"
                              : "border-[#E5E0D5] bg-[#FAF8F4]"
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-[10px] font-semibold text-[#8B8579]">
                                #{takes.length - idx}
                              </span>
                              <Badge
                                variant={
                                  take.provider === "f5_tts" ? "pathC" : "pathA"
                                }
                                className="text-[10px]"
                              >
                                {take.provider === "f5_tts"
                                  ? "F5-TTS MLX"
                                  : "ElevenLabs"}
                              </Badge>
                              <span className="text-xs font-semibold text-[#1A1916]">
                                {take.voiceName}
                              </span>
                              <span className="font-mono text-[10px] text-[#6E6A60]">
                                · {modelLabel}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                variant={isPlaying ? "sage" : "outline"}
                                size="sm"
                                className="h-7 px-2.5 text-[11px]"
                                onClick={() =>
                                  isPlaying
                                    ? stopTakePlayback()
                                    : playTakeAudio(take.id, take.audioUrl)
                                }
                              >
                                {isPlaying ? (
                                  <>
                                    <Pause className="h-3 w-3 fill-current" />
                                    Stop
                                  </>
                                ) : (
                                  <>
                                    <Play className="h-3 w-3 fill-current" />
                                    Play
                                  </>
                                )}
                              </Button>

                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                asChild
                                title="Download audio take"
                              >
                                <a
                                  href={downloadHref}
                                  download={`lifepaths_take_${takes.length - idx}.${
                                    take.provider === "f5_tts" ? "wav" : "mp3"
                                  }`}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </a>
                              </Button>
                            </div>
                          </div>

                          <p className="line-clamp-2 text-xs leading-relaxed text-[#4A4740]">
                            &ldquo;{take.text}&rdquo;
                          </p>

                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#6E6A60]">
                            {take.provider === "elevenlabs" ? (
                              <>
                                <span className="rounded border border-[#E5E0D5] bg-white px-1.5 py-0.5">
                                  stab {take.stability.toFixed(2)}
                                </span>
                                <span className="rounded border border-[#E5E0D5] bg-white px-1.5 py-0.5">
                                  sim {take.similarityBoost.toFixed(2)}
                                </span>
                                <span className="rounded border border-[#E5E0D5] bg-white px-1.5 py-0.5">
                                  style {take.style.toFixed(2)}
                                </span>
                                <span className="rounded border border-[#E5E0D5] bg-white px-1.5 py-0.5">
                                  {take.speed.toFixed(2)}×
                                </span>
                              </>
                            ) : (
                              <span className="rounded border border-[#BDD9D0] bg-white px-1.5 py-0.5 text-[#2F6F5E]">
                                24kHz Local MLX
                              </span>
                            )}
                            <span className="ml-auto text-[#8B8579]">
                              {take.provider === "f5_tts"
                                ? "0 credits ($0)"
                                : `${take.estimatedCredits} credits`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
