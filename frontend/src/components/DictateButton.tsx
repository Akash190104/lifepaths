"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";

// Web Speech is still prefixed in some browsers and absent from lib.dom.
type Recognition = {
  start(): void;
  abort(): void;
  stop(): void;
  lang: string;
  onresult: (event: {
    results: ArrayLike<ArrayLike<{ transcript: string }>>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export function DictateButton({
  append,
  report,
}: {
  append: (words: string) => void;
  report: (error: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [available, setAvailable] = useState(false);
  const active = useRef<Recognition | null>(null);
  useEffect(() => {
    const w = window as SpeechWindow;
    setAvailable(!!(w.SpeechRecognition || w.webkitSpeechRecognition));
    return () => {
      const recognition = active.current;
      active.current = null;
      recognition?.abort();
    };
  }, []);

  function toggle() {
    if (active.current) return active.current.stop();
    const w = window as SpeechWindow;
    const Speech = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Speech) return;
    report("");
    const recognition = new Speech();
    active.current = recognition;
    recognition.lang = navigator.language;
    recognition.onresult = (e) => {
      if (active.current === recognition) append(e.results[0][0].transcript);
    };
    recognition.onerror = ({ error }) => {
      if (active.current === recognition && error !== "aborted") {
        report(
          error === "not-allowed"
            ? "Allow microphone access to dictate."
            : "Couldn’t hear you. Try again or type your message.",
        );
      }
    };
    recognition.onend = () => {
      if (active.current === recognition) {
        active.current = null;
        setListening(false);
      }
    };
    try {
      recognition.start();
      setListening(true);
    } catch {
      recognition.onend();
      report("Dictation isn’t available. You can still type.");
    }
  }

  if (!available) return null;
  const label = listening ? "Stop listening" : "Dictate with your browser";
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className="dictate"
      aria-pressed={listening}
    >
      {listening ? (
        <>
          <span>Listening…</span>
          <Square size={15} fill="currentColor" />
        </>
      ) : (
        <Mic size={21} />
      )}
    </button>
  );
}
