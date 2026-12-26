"use client";

import * as React from "react";
import Link from "next/link";
import {
  Mic,
  Square,
  Upload,
  Camera,
  CheckCircle2,
  AlertCircle,
  Plus,
  X,
  Save,
  Volume2,
  Sparkles,
  Loader2,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  MessageCircle,
} from "lucide-react";
import {
  getProfile,
  mediaUrl,
  updateProfile,
  uploadReferenceFace,
  uploadReferenceVoice,
} from "@/lib/api";
import type {
  UserProfilePayload,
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
import { Separator } from "@/components/ui/separator";

const CALIBRATION_SCRIPT =
  "Sometimes the hardest choices aren't between right and wrong—they're between two genuinely good lives that pull in opposite directions. I want my future selves to speak honestly with me: not just about what worked out, but about what felt heavy on quiet Tuesday mornings, and what they quietly miss from the road they didn't take.";

const SUGGESTED_VALUES = [
  "Autonomy",
  "Craft & Mastery",
  "Family Presence",
  "Financial Security",
  "Creative Risk",
  "Intellectual Curiosity",
  "Community",
  "Health & Stillness",
];

const EMPTY_PROFILE: UserProfilePayload = {
  name: "",
  age: 28,
  location: "",
  current_role: "",
  life_story: "",
  core_values: [],
  key_relationships: "",
  fears_and_constraints: "",
  aspirations: "",
  reference_voice_transcript: "",
  elevenlabs_voice_id: "",
};

function formatTimer(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function profileToFormPayload(data: UserProfileResponse): UserProfilePayload {
  return {
    name: data.name ?? "",
    age: data.age ?? 28,
    location: data.location ?? "",
    current_role: data.current_role ?? "",
    life_story: data.life_story ?? "",
    core_values: Array.isArray(data.core_values) ? data.core_values : [],
    key_relationships: data.key_relationships ?? "",
    fears_and_constraints: data.fears_and_constraints ?? "",
    aspirations: data.aspirations ?? "",
    reference_voice_transcript: data.reference_voice_transcript ?? "",
    elevenlabs_voice_id: data.elevenlabs_voice_id ?? "",
  };
}

export default function ProfilePage() {
  const [form, setForm] = React.useState<UserProfilePayload>(EMPTY_PROFILE);
  const [savedProfile, setSavedProfile] =
    React.useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [saveMessage, setSaveMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [valueInput, setValueInput] = React.useState("");

  // Optional Voice & Portrait Media accordion (collapsed by default)
  const [showMediaAccordion, setShowMediaAccordion] = React.useState(false);

  // Voice recording state
  const [isRecording, setIsRecording] = React.useState(false);
  const [recordSeconds, setRecordSeconds] = React.useState(0);
  const [micLevel, setMicLevel] = React.useState(0);
  const [recordedBlob, setRecordedBlob] = React.useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = React.useState<
    string | null
  >(null);
  const [uploadingVoice, setUploadingVoice] = React.useState(false);
  const [voiceMessage, setVoiceMessage] = React.useState<string | null>(null);
  const [voiceError, setVoiceError] = React.useState<string | null>(null);
  const [voiceCacheBust, setVoiceCacheBust] = React.useState<number>(0);

  // Face upload state
  const [uploadingFace, setUploadingFace] = React.useState(false);
  const [faceMessage, setFaceMessage] = React.useState<string | null>(null);
  const [faceError, setFaceError] = React.useState<string | null>(null);
  const [faceCacheBust, setFaceCacheBust] = React.useState<number>(0);
  const [faceDragging, setFaceDragging] = React.useState(false);

  const mediaRecorderRef = React.useRef<MediaRecorder | null>(null);
  const mediaStreamRef = React.useRef<MediaStream | null>(null);
  const chunksRef = React.useRef<BlobPart[]>([]);
  const timerRef = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const meterCtxRef = React.useRef<AudioContext | null>(null);
  const meterRafRef = React.useRef<number | null>(null);

  const voiceFileInputRef = React.useRef<HTMLInputElement | null>(null);
  const faceFileInputRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    let active = true;
    getProfile()
      .then((data) => {
        if (!active) return;
        setSavedProfile(data);
        setForm(profileToFormPayload(data));
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load profile."
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const stopRecordingHardware = React.useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterRafRef.current !== null) {
      cancelAnimationFrame(meterRafRef.current);
      meterRafRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (meterCtxRef.current && meterCtxRef.current.state !== "closed") {
      meterCtxRef.current.close().catch(() => {});
      meterCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  React.useEffect(() => {
    return () => {
      stopRecordingHardware();
      if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    };
  }, [stopRecordingHardware, recordedPreviewUrl]);

  // -------------------------------------------------------------------------
  // Direct Profile & Media Handlers
  // -------------------------------------------------------------------------

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setSaveMessage(null);
    try {
      const updated = await updateProfile({
        ...form,
        age: Math.max(16, Math.min(95, Number(form.age) || 28)),
      });
      setSavedProfile(updated);
      setSaveMessage("Saved locally — future selves will use this context.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not save profile."
      );
    } finally {
      setSaving(false);
    }
  };

  const addCoreValue = (raw: string) => {
    const clean = raw.trim();
    if (!clean) return;
    setForm((prev) => {
      if (
        prev.core_values.some((v) => v.toLowerCase() === clean.toLowerCase())
      ) {
        return prev;
      }
      return { ...prev, core_values: [...prev.core_values, clean] };
    });
    setValueInput("");
  };

  const removeCoreValue = (val: string) => {
    setForm((prev) => ({
      ...prev,
      core_values: prev.core_values.filter((v) => v !== val),
    }));
  };

  const startRecording = async () => {
    setVoiceError(null);
    setVoiceMessage(null);
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl(null);
    }
    setRecordedBlob(null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          channelCount: 1,
        },
      });
      mediaStreamRef.current = stream;
      chunksRef.current = [];

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        meterCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const sampleMeter = () => {
          analyser.getByteTimeDomainData(buf);
          let sumSq = 0;
          for (let i = 0; i < buf.length; i++) {
            const n = (buf[i] - 128) / 128;
            sumSq += n * n;
          }
          setMicLevel(Math.min(1, Math.sqrt(sumSq / buf.length) * 4.5));
          meterRafRef.current = requestAnimationFrame(sampleMeter);
        };
        meterRafRef.current = requestAnimationFrame(sampleMeter);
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
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopRecordingHardware();
        setIsRecording(false);
        const rawBlob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });

        let finalBlob: Blob = rawBlob;
        try {
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext })
              .webkitAudioContext;
          if (AudioCtx) {
            const decodeCtx = new AudioCtx();
            const arrBuf = await rawBlob.arrayBuffer();
            const audioBuf = await decodeCtx.decodeAudioData(arrBuf.slice(0));
            finalBlob = encodeAudioBufferToWav(audioBuf);
            decodeCtx.close().catch(() => {});
          }
        } catch {
          // Fall back to raw blob
        }

        setRecordedBlob(finalBlob);
        setRecordedPreviewUrl(URL.createObjectURL(finalBlob));
        if (!form.reference_voice_transcript.trim()) {
          setForm((prev) => ({
            ...prev,
            reference_voice_transcript: CALIBRATION_SCRIPT,
          }));
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecordSeconds(0);
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        setRecordSeconds((prev) => {
          if (prev >= 34) {
            recorder.stop();
            return prev + 1;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (err) {
      stopRecordingHardware();
      setVoiceError(
        err instanceof Error
          ? err.message
          : "Microphone access was denied. You can upload an audio file instead."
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

  const handleUploadRecordedVoice = async () => {
    if (!recordedBlob) return;
    setUploadingVoice(true);
    setVoiceError(null);
    setVoiceMessage(null);
    try {
      const ext = recordedBlob.type.includes("wav") ? "wav" : "webm";
      const updated = await uploadReferenceVoice(
        recordedBlob,
        form.reference_voice_transcript,
        `reference_voice.${ext}`
      );
      setSavedProfile(updated);
      setVoiceCacheBust(Date.now());
      setVoiceMessage("Reference voice uploaded & normalized.");
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : "Voice upload failed."
      );
    } finally {
      setUploadingVoice(false);
    }
  };

  const handleVoiceFilePicked = async (file: File | null) => {
    if (!file) return;
    setUploadingVoice(true);
    setVoiceError(null);
    setVoiceMessage(null);
    try {
      const updated = await uploadReferenceVoice(
        file,
        form.reference_voice_transcript,
        file.name
      );
      setSavedProfile(updated);
      setVoiceCacheBust(Date.now());
      setVoiceMessage(`Uploaded "${file.name}" as your reference voice.`);
    } catch (err) {
      setVoiceError(
        err instanceof Error ? err.message : "Failed to upload voice file."
      );
    } finally {
      setUploadingVoice(false);
    }
  };

  const handleFaceFilePicked = async (file: File | null) => {
    if (!file) return;
    setUploadingFace(true);
    setFaceError(null);
    setFaceMessage(null);
    try {
      const updated = await uploadReferenceFace(file);
      setSavedProfile(updated);
      setFaceCacheBust(Date.now());
      setFaceMessage("Reference portrait saved.");
    } catch (err) {
      setFaceError(
        err instanceof Error ? err.message : "Failed to upload face image."
      );
    } finally {
      setUploadingFace(false);
    }
  };

  const savedVoiceSrc = mediaUrl(
    savedProfile?.reference_voice_url,
    voiceCacheBust
  );
  const savedFaceSrc = mediaUrl(
    savedProfile?.reference_face_url,
    faceCacheBust
  );
  const wordCount = form.life_story
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  return (
    <AppShell>
      <div className="mx-auto max-w-3xl space-y-6 pb-16">
        {/* Header + Mode Switcher */}
        <section className="flex flex-col justify-between gap-4 border-b border-[#E5E0D5] pb-5 sm:flex-row sm:items-end">
          <div className="space-y-1.5">
            <h1 className="font-serif text-3xl font-medium tracking-[-0.02em] text-[#1A1916]">
              About Me
            </h1>
            <p className="text-sm leading-relaxed text-[#6E6A60]">
              Edit your saved details or talk through the experiences behind them.
            </p>
          </div>
          <Button asChild variant="sage" className="shrink-0">
            <Link href="/story"><MessageCircle className="size-4"/>Life story interview</Link>
          </Button>
        </section>

        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-[#E8C5BC] bg-[#FAF0ED] px-4 py-3 text-xs text-[#B4533C]">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {loading ? (
          <div className="h-[520px] animate-pulse rounded-2xl border border-[#E5E0D5] bg-white/70" />
        ) : (
          <div className="space-y-5">
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <Card>
                <CardHeader>
                  <CardTitle>Present-Day Snapshot</CardTitle>
                  <CardDescription>
                    Your age determines each twin&apos;s exact future age across
                    5, 10, and 30-year roundtables.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className="sm:col-span-2 space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Name
                      </label>
                      <Input
                        value={form.name}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, name: e.target.value }))
                        }
                        placeholder="e.g. Maya"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Current Age
                      </label>
                      <Input
                        type="number"
                        min={16}
                        max={95}
                        value={form.age}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            age: Number(e.target.value) || 16,
                          }))
                        }
                        className="font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Current Role or Chapter
                      </label>
                      <Input
                        value={form.current_role}
                        onChange={(e) =>
                          setForm((p) => ({
                            ...p,
                            current_role: e.target.value,
                          }))
                        }
                        placeholder="e.g. Senior Systems Engineer"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Location
                      </label>
                      <Input
                        value={form.location}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, location: e.target.value }))
                        }
                        placeholder="e.g. San Francisco, CA"
                      />
                    </div>
                  </div>

                  {/* Core Values Tag Input */}
                  <div className="space-y-2 pt-1">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Core Values
                    </label>
                    <div className="flex gap-2">
                      <Input
                        value={valueInput}
                        onChange={(e) => setValueInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addCoreValue(valueInput);
                          }
                        }}
                        placeholder="Add a value and press Enter..."
                      />
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => addCoreValue(valueInput)}
                      >
                        <Plus className="h-4 w-4" />
                        Add
                      </Button>
                    </div>

                    {form.core_values.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {form.core_values.map((val) => (
                          <span
                            key={val}
                            className="inline-flex items-center gap-1 rounded-full border border-[#1A1916]/15 bg-[#1A1916] px-2.5 py-1 text-xs font-medium text-[#F8F6F1]"
                          >
                            {val}
                            <button
                              type="button"
                              onClick={() => removeCoreValue(val)}
                              className="rounded-full p-0.5 hover:bg-white/20 cursor-pointer"
                              aria-label={`Remove ${val}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <span className="text-[11px] text-[#8B8579]">
                        Suggestions:
                      </span>
                      {SUGGESTED_VALUES.filter(
                        (sv) =>
                          !form.core_values.some(
                            (v) => v.toLowerCase() === sv.toLowerCase()
                          )
                      ).map((sv) => (
                        <button
                          key={sv}
                          type="button"
                          onClick={() => addCoreValue(sv)}
                          className="rounded-full border border-[#E5E0D5] bg-[#FAF8F4] px-2 py-0.5 text-[11px] text-[#4A4740] transition-colors hover:border-[#CFC8BA] hover:text-[#1A1916] cursor-pointer"
                        >
                          + {sv}
                        </button>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>Life Story &amp; Tensions</CardTitle>
                    <span className="font-mono text-[11px] text-[#8B8579]">
                      {wordCount} words
                    </span>
                  </div>
                  <CardDescription>
                    Write candidly about turning points, habits, and constraints
                    that actually shaped you—not a resume.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Life Story
                    </label>
                    <Textarea
                      value={form.life_story}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, life_story: e.target.value }))
                      }
                      placeholder="Where did you grow up, what decisions already shaped your trajectory, what energizes or drains you, and what recurring tensions keep surfacing?"
                      rows={6}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Key Relationships
                    </label>
                    <Textarea
                      value={form.key_relationships}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          key_relationships: e.target.value,
                        }))
                      }
                      placeholder="Partner, family, close friends, mentors, community anchors..."
                      rows={2}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center gap-2">
                      <label className="text-xs font-medium text-[#4A4740]">
                        Fears &amp; Constraints
                      </label>
                      <Badge variant="amber" className="text-[9.5px] font-mono">
                        Fuels Honest Trade-offs
                      </Badge>
                    </div>
                    <Textarea
                      value={form.fears_and_constraints}
                      onChange={(e) =>
                        setForm((p) => ({
                          ...p,
                          fears_and_constraints: e.target.value,
                        }))
                      }
                      placeholder="Financial runway, location constraints, burnout history, fear of regret or isolation..."
                      rows={2}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#4A4740]">
                      Aspirations
                    </label>
                    <Textarea
                      value={form.aspirations}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, aspirations: e.target.value }))
                      }
                      placeholder="What kind of person do you hope to become in 10 or 30 years—beyond titles?"
                      rows={2}
                    />
                  </div>
                </CardContent>
              </Card>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E0D5] bg-white px-5 py-3.5">
                <div className="text-xs">
                  {saveMessage ? (
                    <span className="inline-flex items-center gap-1.5 font-medium text-[#2F6F5E]">
                      <CheckCircle2 className="h-4 w-4" />
                      {saveMessage}
                    </span>
                  ) : (
                    <span className="text-[#6E6A60]">
                      Stored privately in your local SQLite database.
                    </span>
                  )}
                </div>
                <Button type="submit" disabled={saving}>
                  <Save className="h-4 w-4" />
                  {saving ? "Saving..." : "Save About Me"}
                </Button>
              </div>
            </form>

            {/* COLLAPSIBLE OPTIONAL VOICE & PORTRAIT MEDIA ACCORDION */}
            <div className="rounded-2xl border border-[#E5E0D5] bg-white overflow-hidden">
              <button
                type="button"
                onClick={() => setShowMediaAccordion((v) => !v)}
                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-[#FAF8F4] cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <Volume2 className="h-4 w-4 text-[#6E6A60]" />
                  <div>
                    <div className="text-sm font-medium text-[#1A1916]">
                      Optional: Voice &amp; Portrait Media
                    </div>
                    <div className="text-xs text-[#6E6A60]">
                      Only needed if you later enable spoken voices or custom
                      portrait avatars.
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {savedVoiceSrc && (
                    <Badge variant="pathC" className="text-[10px]">
                      Voice saved
                    </Badge>
                  )}
                  {savedFaceSrc && (
                    <Badge variant="pathA" className="text-[10px]">
                      Portrait saved
                    </Badge>
                  )}
                  {showMediaAccordion ? (
                    <ChevronUp className="h-4 w-4 text-[#8B8579]" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-[#8B8579]" />
                  )}
                </div>
              </button>

              {showMediaAccordion && (
                <div className="border-t border-[#E5E0D5] p-5 space-y-6 bg-[#FAF8F4]/40">
                  {/* Reference Voice */}
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Volume2 className="h-4 w-4 text-[#B4533C]" />
                        <h3 className="font-serif text-base font-medium text-[#1A1916]">
                          Reference Voice (15–30s WAV)
                        </h3>
                      </div>
                      {savedVoiceSrc && (
                        <Badge variant="pathC" className="text-[10px]">
                          Saved
                        </Badge>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#E5E0D5] bg-white p-3.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E6A60]">
                          Suggested Calibration Script
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((p) => ({
                              ...p,
                              reference_voice_transcript: CALIBRATION_SCRIPT,
                            }))
                          }
                          className="text-[11px] font-medium text-[#2B4C7E] hover:underline cursor-pointer"
                        >
                          Use as transcript
                        </button>
                      </div>
                      <p className="font-serif italic text-[13px] leading-relaxed text-[#2C2A26]">
                        &ldquo;{CALIBRATION_SCRIPT}&rdquo;
                      </p>
                    </div>

                    <div className="rounded-xl border border-[#E5E0D5] bg-white p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            className={cn(
                              "h-2.5 w-2.5 rounded-full",
                              isRecording
                                ? "bg-[#B4533C] animate-pulse"
                                : "bg-[#D5CEC0]"
                            )}
                          />
                          <span className="font-mono text-sm font-semibold text-[#1A1916]">
                            {formatTimer(recordSeconds)}
                          </span>
                          <span className="font-mono text-[11px] text-[#8B8579]">
                            / 00:30
                          </span>
                        </div>
                        <span className="font-mono text-[10px] text-[#6E6A60]">
                          Target: 15–30s
                        </span>
                      </div>

                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#EFEBE2]">
                        <div
                          className="h-full rounded-full bg-[#B4533C] transition-all duration-75"
                          style={{
                            width: `${Math.round(
                              isRecording ? Math.max(6, micLevel * 100) : 0
                            )}%`,
                          }}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {!isRecording ? (
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={startRecording}
                          >
                            <Mic className="h-3.5 w-3.5" />
                            {recordedBlob
                              ? "Record Again"
                              : "Record in Browser"}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={stopRecording}
                          >
                            <Square className="h-3 w-3 fill-current" />
                            Stop Recording
                          </Button>
                        )}

                        <input
                          ref={voiceFileInputRef}
                          type="file"
                          accept="audio/*,.wav,.m4a,.mp3,.ogg,.flac"
                          className="hidden"
                          onChange={(e) =>
                            handleVoiceFilePicked(e.target.files?.[0] ?? null)
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={uploadingVoice || isRecording}
                          onClick={() => voiceFileInputRef.current?.click()}
                        >
                          <Upload className="h-3.5 w-3.5" />
                          Upload WAV / MP3
                        </Button>
                      </div>

                      {recordedPreviewUrl && recordedBlob && (
                        <div className="space-y-2.5 rounded-lg border border-[#BDD9D0] bg-[#EDF5F2]/60 p-3">
                          <div className="flex items-center justify-between text-xs text-[#2F6F5E]">
                            <span className="font-medium">
                              Recording ready ({formatTimer(recordSeconds)} ·
                              WAV)
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                URL.revokeObjectURL(recordedPreviewUrl);
                                setRecordedPreviewUrl(null);
                                setRecordedBlob(null);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] text-[#6E6A60] hover:text-[#1A1916] cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Discard
                            </button>
                          </div>
                          <audio
                            controls
                            src={recordedPreviewUrl}
                            className="h-9 w-full"
                          />
                          <Button
                            type="button"
                            variant="sage"
                            size="sm"
                            className="w-full"
                            disabled={uploadingVoice}
                            onClick={handleUploadRecordedVoice}
                          >
                            {uploadingVoice ? (
                              <>
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                Uploading...
                              </>
                            ) : (
                              <>
                                <Upload className="h-3.5 w-3.5" />
                                Save Recorded Voice
                              </>
                            )}
                          </Button>
                        </div>
                      )}
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[#4A4740]">
                          Voice Clip Transcript
                        </label>
                        <Textarea
                          value={form.reference_voice_transcript}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              reference_voice_transcript: e.target.value,
                            }))
                          }
                          placeholder="Exact words spoken in your clip..."
                          rows={2}
                          className="text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-xs font-medium text-[#4A4740]">
                          ElevenLabs Voice ID (optional)
                        </label>
                        <Input
                          value={form.elevenlabs_voice_id}
                          onChange={(e) =>
                            setForm((p) => ({
                              ...p,
                              elevenlabs_voice_id: e.target.value,
                            }))
                          }
                          placeholder="Leave blank if text-only or F5-TTS"
                          className="font-mono text-xs"
                        />
                      </div>
                    </div>

                    {savedVoiceSrc && (
                      <div className="rounded-xl border border-[#E5E0D5] bg-white p-3 space-y-1.5">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-[#6E6A60]">
                          Active Saved Reference Voice
                        </div>
                        <audio
                          key={savedVoiceSrc}
                          controls
                          src={savedVoiceSrc}
                          className="h-9 w-full"
                        />
                      </div>
                    )}

                    {voiceMessage && (
                      <div className="flex items-center gap-1.5 text-xs text-[#2F6F5E]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{voiceMessage}</span>
                      </div>
                    )}
                    {voiceError && (
                      <div className="flex items-center gap-1.5 text-xs text-[#B4533C]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{voiceError}</span>
                      </div>
                    )}
                  </div>

                  <Separator />

                  {/* Reference Face Photo */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-2">
                      <Camera className="h-4 w-4 text-[#2B4C7E]" />
                      <h3 className="font-serif text-base font-medium text-[#1A1916]">
                        Reference Portrait Photo
                      </h3>
                    </div>

                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        setFaceDragging(true);
                      }}
                      onDragLeave={() => setFaceDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setFaceDragging(false);
                        const file = e.dataTransfer.files?.[0] ?? null;
                        if (file) handleFaceFilePicked(file);
                      }}
                      onClick={() => faceFileInputRef.current?.click()}
                      className={cn(
                        "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-5 text-center transition-colors",
                        faceDragging
                          ? "border-[#2B4C7E] bg-[#EEF3F9]/60"
                          : "border-[#D8D1C4] bg-white hover:border-[#B5AD9E]"
                      )}
                    >
                      <input
                        ref={faceFileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) =>
                          handleFaceFilePicked(e.target.files?.[0] ?? null)
                        }
                      />

                      {savedFaceSrc ? (
                        <div className="flex items-center gap-4 w-full text-left">
                          <img
                            src={savedFaceSrc}
                            alt="Saved reference face"
                            className="h-20 w-20 shrink-0 rounded-xl border border-[#E5E0D5] object-cover"
                          />
                          <div className="space-y-1 min-w-0">
                            <div className="text-xs font-semibold text-[#1A1916]">
                              Reference face loaded
                            </div>
                            <p className="text-xs text-[#6E6A60]">
                              Drop a new photo here or click to replace it.
                            </p>
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#2B4C7E]">
                              <Sparkles className="h-3 w-3" />
                              Normalized locally
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5 py-2">
                          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full border border-[#E5E0D5] bg-[#FAF8F4] text-[#4A4740]">
                            {uploadingFace ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : (
                              <Upload className="h-4 w-4" />
                            )}
                          </div>
                          <div className="text-xs font-medium text-[#1A1916]">
                            Drop a portrait photo here, or click to browse
                          </div>
                          <div className="text-[11px] text-[#8B8579]">
                            JPG, PNG, or WebP
                          </div>
                        </div>
                      )}
                    </div>

                    {faceMessage && (
                      <div className="flex items-center gap-1.5 text-xs text-[#2F6F5E]">
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        <span>{faceMessage}</span>
                      </div>
                    )}
                    {faceError && (
                      <div className="flex items-center gap-1.5 text-xs text-[#B4533C]">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{faceError}</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
