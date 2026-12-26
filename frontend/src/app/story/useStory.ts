import { useEffect, useRef, useState } from "react";
import {
  postProfileInterviewAssimilate,
  postProfileInterviewTurn,
  saveReviewedStory,
} from "@/lib/api";
import type {
  InterviewAssimilateResponse,
  InterviewChapter,
  InterviewMessage,
  InterviewTurnResponse,
} from "@/lib/types";

const key = "lifepaths:story-interview:v1";
export type Review = InterviewAssimilateResponse & { includeStyle: boolean };
type Draft = {
  messages: InterviewMessage[];
  input: string;
  review?: Review;
};

function question(turn: InterviewTurnResponse): InterviewMessage {
  return {
    role: "assistant",
    content: turn.assistant_message,
    chapter: turn.chapter,
  };
}

export function useStory() {
  const [initial, setInitial] = useState<InterviewTurnResponse>();
  const [draft, setDraft] = useState<Draft>({ messages: [], input: "" });
  const [busy, setBusy] = useState<"question" | "draft" | "save" | null>(null);
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [saved, setSaved] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const request = useRef<AbortController | null>(null);
  const { messages, input, review } = draft;
  const chapters = initial?.chapters ?? [];
  const last = messages.at(-1);
  const answers = messages.filter((m) => m.role === "user");
  const chapter = chapters.find((c) => c.key === last?.chapter) ?? chapters[0];
  const pending = last?.role === "user";
  const count = (c: InterviewChapter) =>
    answers.filter((a) => a.chapter === c.key).length;
  const ready =
    chapters.length > 0 && chapters.every((c) => count(c) >= c.goal);

  useEffect(() => {
    let active = true;
    postProfileInterviewTurn({ messages: [] })
      .then((turn) => {
        if (!active) return;
        let data: Draft = { messages: [question(turn)], input: "" };
        try {
          const json = localStorage.getItem(key);
          if (json) {
            const existing: Draft = JSON.parse(json);
            if (
              existing.messages.length &&
              existing.messages.every(
                (m) =>
                  turn.chapters.some((c) => c.key === m.chapter) &&
                  typeof m.content === "string",
              )
            ) {
              data = existing;
            }
          }
        } catch {
          setStorageError(true);
        }
        setDraft(data);
        setReviewing(!!data.review);
        setInitial(turn);
      })
      .catch(() => {
        if (active)
          setError(
            "Couldn’t reach the local interview service. Check that it’s running.",
          );
      });
    return () => {
      active = false;
      request.current?.abort();
    };
  }, [attempt]);

  useEffect(() => {
    if (!initial || saved) return;
    try {
      if (
        draft.input ||
        draft.messages.length > 1 ||
        draft.messages[0].content !== initial.assistant_message
      )
        localStorage.setItem(key, JSON.stringify(draft));
      else localStorage.removeItem(key);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [draft, initial, saved]);

  function reset() {
    if (!initial || busy) return;
    setDraft({ messages: [question(initial)], input: "" });
    setReviewing(false);
    setError("");
  }

  function choose(c: InterviewChapter) {
    if (busy) return;
    const choices = c.questions;
    const unused = choices.find((q) => !messages.some((m) => m.content === q));
    const next =
      unused ??
      choices[(choices.indexOf(last?.content ?? "") + 1) % choices.length];
    setDraft({
      ...draft,
      messages: [
        ...messages,
        { role: "assistant", chapter: c.key, content: next },
      ],
    });
    setError("");
  }

  async function follow(history: InterviewMessage[], deeper = false) {
    if (busy) return;
    request.current = new AbortController();
    const { signal } = request.current;
    setError("");
    setBusy("question");
    try {
      const turn = await postProfileInterviewTurn(
        { messages: history, deeper },
        signal,
      );
      if (!signal.aborted)
        setDraft((d) => ({ ...d, messages: [...d.messages, question(turn)] }));
    } catch {
      if (!signal.aborted)
        setError(
          "The follow-up didn’t come through. Try again or choose a different question.",
        );
    } finally {
      if (!signal.aborted) setBusy(null);
    }
  }

  function send() {
    if (!chapter || !input.trim() || pending || busy) return;
    const next: InterviewMessage[] = [
      ...messages,
      { role: "user", content: input.trim(), chapter: chapter.key },
    ];
    setDraft({ messages: next, input: "" });
    void follow(next);
  }

  async function preview() {
    if (!answers.length || busy) return;
    setError("");
    if (review) {
      setReviewing(true);
      return;
    }
    request.current = new AbortController();
    const { signal } = request.current;
    setBusy("draft");
    try {
      const result = await postProfileInterviewAssimilate(
        {
          messages: messages.slice(
            0,
            messages.lastIndexOf(answers.at(-1)!) + 1,
          ),
          save_immediately: false,
        },
        signal,
      );
      if (signal.aborted) return;
      // Voice credentials and calibration data don't belong in a browser draft.
      result.profile.elevenlabs_voice_id = "";
      result.profile.reference_voice_transcript = "";
      result.profile.reference_voice_url = null;
      result.profile.reference_face_url = null;
      setDraft((d) => ({ ...d, review: { ...result, includeStyle: false } }));
      setReviewing(true);
    } catch {
      if (!signal.aborted)
        setError(
          "Couldn’t draft your story. Your answers are still here. Try again.",
        );
    } finally {
      if (!signal.aborted) setBusy(null);
    }
  }

  async function save() {
    if (!review || busy) return;
    setBusy("save");
    setError("");
    try {
      await saveReviewedStory(
        review.profile,
        review.includeStyle ? review.style_notes : "",
      );
      setSaved(true);
      try {
        localStorage.removeItem(key);
      } catch {
        setStorageError(true);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Couldn’t save your story.",
      );
    } finally {
      setBusy(null);
    }
  }

  return {
    chapters,
    chapter,
    messages,
    input,
    review,
    reviewing,
    answers,
    ready,
    pending,
    busy,
    error,
    storageError,
    saved,
    count,
    setInput: (s: string) => setDraft((d) => ({ ...d, input: s })),
    edit: (r: Review) => setDraft((d) => ({ ...d, review: r })),
    back: () => {
      setReviewing(false);
      setError("");
    },
    retryLoad: () => {
      setError("");
      setAttempt((a) => a + 1);
    },
    retry: () => follow(messages, !pending),
    deeper: () => follow(messages, true),
    stop: () => {
      request.current?.abort();
      setBusy(null);
      setError("");
    },
    newDraft: () => {
      setDraft((d) => ({ ...d, review: undefined }));
      setReviewing(false);
      setError("");
    },
    setError,
    send,
    choose,
    reset,
    preview,
    save,
  };
}
