"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  Clock3,
  CornerDownRight,
  Feather,
  Loader2,
  RefreshCw,
  RotateCcw,
  Shuffle,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { DictateButton } from "@/components/DictateButton";
import { StoryReview } from "./StoryReview";
import { useStory } from "./useStory";
import "./story.css";

export default function LifeStory() {
  const story = useStory();
  const {
    chapter,
    chapters,
    answers,
    review,
    reviewing,
    messages,
    error,
    busy,
    pending,
    ready,
    input,
  } = story;
  const scroll = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const index = chapters.indexOf(chapter);
  const first = !answers.length;
  const question = messages.at(-1);
  const canReview = !first && !busy && !input.trim();
  const countText =
    answers.length + (answers.length === 1 ? " answer" : " answers");

  useEffect(() => {
    const el = scroll.current;
    if (el) el.scrollTop = first ? 0 : el.scrollHeight;
  }, [first, messages, busy, error, reviewing]);

  function send() {
    if (
      review &&
      !window.confirm(
        "Adding an answer replaces the current draft and any edits. Continue?",
      )
    )
      return;
    story.send();
  }

  return (
    <main className="story-page">
      <header className="story-top">
        <Link href="/">
          <ArrowLeft size={17} />
          {!first && !story.saved ? "Pause & return to chat" : "Back to chat"}
        </Link>
        <Link href="/profile">
          About me <ArrowRight size={15} />
        </Link>
      </header>
      {!chapter ? (
        <div className="story-message" role="status">
          {error ? (
            <>
              {error}
              <Button variant="sage" onClick={story.retryLoad}>
                Retry
              </Button>
            </>
          ) : (
            <>
              <Loader2 className="animate-spin" />
              Opening your story…
            </>
          )}
        </div>
      ) : story.saved ? (
        <section className="story-message">
          <BookOpen size={32} />
          <h1>Your story is saved.</h1>
          <p>
            It’s in About me. You can change it whenever something feels off.
          </p>
          <Button asChild variant="sage">
            <Link href="/">
              Talk to your future self <ArrowRight size={16} />
            </Link>
          </Button>
        </section>
      ) : (
        <div className="story-layout">
          <aside>
            <div className="story-meta">
              <Clock3 size={14} />
              20–30 min · 7 chapters
            </div>
            <h1>
              Your life <em>story</em>
            </h1>
            <p>
              Take your time. Stay with a memory or jump to another chapter
              whenever you like.
            </p>
            <nav aria-label="Interview chapters">
              {chapters.map((c, i) => (
                <button
                  key={c.key}
                  aria-current={chapter === c ? "step" : undefined}
                  disabled={!!busy || reviewing || !!input.trim()}
                  onClick={() => story.choose(c)}
                >
                  <span>
                    {story.count(c) >= c.goal ? <Check size={15} /> : i + 1}
                  </span>
                  {c.title}
                  {story.count(c) > 0 && (
                    <small>
                      {story.count(c)}{" "}
                      {story.count(c) === 1 ? "answer" : "answers"}
                    </small>
                  )}
                </button>
              ))}
            </nav>
            <div className="story-info">
              <p>
                {story.storageError
                  ? "Browser storage unavailable. Keep this tab open."
                  : "Your draft stays in this browser. You can pause and come back."}
              </p>
              <p>
                Your AI provider receives your answers and saved profile for
                follow-ups and drafting.
              </p>
            </div>
          </aside>
          <section className="story-panel" aria-label="Life story interview">
            {reviewing && review ? (
              <StoryReview story={story} review={review} />
            ) : (
              <>
                <div className="story-bar">
                  <label className="chapter-picker">
                    <span className="chapter-count">
                      {String(index + 1).padStart(2, "0")} /{" "}
                      {String(chapters.length).padStart(2, "0")}
                    </span>
                    {chapter.title}
                    <ChevronDown size={15} />
                    <select
                      aria-label="Choose chapter"
                      disabled={!!busy || !!input.trim()}
                      value={chapter.key}
                      onChange={(e) =>
                        story.choose(
                          chapters.find((c) => c.key === e.target.value)!,
                        )
                      }
                    >
                      {chapters.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    disabled={!canReview}
                    className="review-link"
                    title={
                      input.trim()
                        ? "Send your answer first"
                        : "Review your story at any time"
                    }
                    onClick={story.preview}
                  >
                    <BookOpen size={16} />
                    Review<span> story</span>
                  </button>
                </div>
                <div
                  className="story-scroll"
                  ref={scroll}
                  role="log"
                  aria-label="Interview messages"
                >
                  {first && question ? (
                    <div className="story-opening">
                      <Feather size={30} strokeWidth={1.4} />
                      <h2>{question.content}</h2>
                      <p>
                        A single moment is enough to start. Tell it the way
                        you’d tell a friend.
                      </p>
                    </div>
                  ) : (
                    messages.map((m, i) => (
                      <div key={i} className={`story-turn ${m.role}`}>
                        <span className="sr-only">
                          {m.role === "assistant" ? "Interviewer" : "You"}
                        </span>
                        {m.content}
                      </div>
                    ))
                  )}
                  {ready && !busy && (
                    <div className="story-ready">
                      You’ve visited every chapter. You can keep talking or
                      review your story now.
                    </div>
                  )}
                </div>
                <div className="story-controls">
                  {error && (
                    <p className="mb-3 text-sm text-red-800" role="alert">
                      {error}
                    </p>
                  )}
                  {busy ? (
                    <div className="story-actions" role="status">
                      <Loader2 size={17} className="animate-spin" />
                      {busy === "draft"
                        ? "Writing your story…"
                        : "Reading your answer…"}
                      <button className="ml-auto" onClick={story.stop}>
                        <X size={15} />
                        Stop
                      </button>
                    </div>
                  ) : (
                    <div className="story-actions">
                      {pending ? (
                        <button onClick={story.retry}>
                          <RefreshCw size={15} />
                          Get follow-up
                        </button>
                      ) : (
                        !first && (
                          <button
                            disabled={!!input.trim()}
                            onClick={story.deeper}
                            title="Explore your previous answer"
                          >
                            <CornerDownRight size={15} />
                            Go deeper
                          </button>
                        )
                      )}
                      <button
                        disabled={!!input.trim()}
                        onClick={() => story.choose(chapter)}
                      >
                        <Shuffle size={15} />
                        Different question
                      </button>
                      {ready && (
                        <button
                          className="ml-auto"
                          onClick={story.preview}
                          disabled={!canReview}
                        >
                          Review my story
                        </button>
                      )}
                    </div>
                  )}
                  <form
                    className="story-composer"
                    onSubmit={(e) => {
                      e.preventDefault();
                      send();
                    }}
                  >
                    <textarea
                      aria-label="Your answer"
                      rows={3}
                      ref={field}
                      maxLength={12000}
                      disabled={pending || !!busy}
                      value={input}
                      onChange={(e) => story.setInput(e.target.value)}
                      placeholder={
                        busy
                          ? ""
                          : pending
                            ? "Your answer is here. Choose a follow-up above."
                            : "Write as much or as little as you like…"
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing
                        ) {
                          e.preventDefault();
                          if (input.trim()) send();
                        }
                      }}
                    />
                    <div className="story-tools">
                      <span>
                        {first ? "Shift + Enter for a new line" : countText}
                      </span>
                      {!pending && !busy && (
                        <DictateButton
                          report={story.setError}
                          append={(text) => {
                            story.setInput(
                              (input.trimEnd() + " " + text)
                                .trim()
                                .slice(0, 12000),
                            );
                            field.current?.focus();
                          }}
                        />
                      )}
                      <button
                        type="submit"
                        className="story-send"
                        disabled={!input.trim() || !!busy || pending}
                        aria-label="Send answer"
                      >
                        <ArrowUp size={21} />
                      </button>
                    </div>
                  </form>
                  <div className="story-caption">
                    <span>
                      {story.storageError
                        ? "Couldn’t save draft"
                        : first && !input
                          ? "Review before saving to About me"
                          : "Draft saved in this browser"}
                    </span>
                    {(!first || input || messages.length > 1) && (
                      <button
                        disabled={!!busy}
                        onClick={() => {
                          if (
                            window.confirm(
                              "Clear this interview and start over? Your saved profile will stay the same.",
                            )
                          )
                            story.reset();
                        }}
                      >
                        <RotateCcw size={12} />
                        Start over
                      </button>
                    )}
                  </div>
                  <p className="mobile-privacy">
                    Your AI provider receives the interview and saved profile.
                    Pause and resume in this browser.
                  </p>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </main>
  );
}
