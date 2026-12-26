"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import {
  ArrowUp,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  Clock3,
  Compass,
  Ellipsis,
  Feather,
  Heart,
  History,
  MessageCircle,
  PenLine,
  RefreshCw,
  Settings2,
  Shuffle,
  Sprout,
  Square,
  Trash2,
  UserRound,
} from "lucide-react";
import { DictateButton } from "@/components/DictateButton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { getProfile } from "@/lib/api";
import { horizons, type Horizon } from "@/lib/future-chat";
import { useFutureChat } from "@/lib/useFutureChat";
import { starters } from "@/lib/writing-style";
import { StyleDialog } from "@/components/StyleDialog";
import "./chat.css";

const ProviderSettingsDialog = dynamic(() =>
  import("@/components/ProviderSettingsDialog").then(
    (m) => m.ProviderSettingsDialog,
  ),
);

const icons = [Heart, Sprout, Compass];

function Sunrise() {
  return (
    <svg
      viewBox="0 0 40 34"
      width="40"
      height="34"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
    >
      <path d="M2 23h36M7 27h26M14 31h12M10 23a10 10 0 0 1 20 0" />
      {[-72, -48, -24, 0, 24, 48, 72].map((a, i) => (
        <path
          key={a}
          d={i % 2 ? "M20 9V6" : "M20 9V2"}
          transform={`rotate(${a} 20 23)`}
        />
      ))}
    </svg>
  );
}

function DateLine({ year }: { year: number }) {
  const flourish = (
    <svg width="74" height="14" viewBox="0 0 74 14" aria-hidden="true">
      <path stroke="currentColor" strokeOpacity=".5" d="M0 7h55" />
      <path
        fill="currentColor"
        d="M67 0Q67 7 74 7Q67 7 67 14Q67 7 60 7Q67 7 67 0"
      />
    </svg>
  );
  return (
    <div className="date-line">
      {flourish}You in {year}
      {flourish}
    </div>
  );
}

function Waiting() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 12000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <span className="waiting" role="status">
      <span className={slow ? "text-sm" : "sr-only"}>
        {slow ? "Still thinking" : "Waiting for reply"}
      </span>
      <i />
      <i />
      <i />
    </span>
  );
}

export default function FutureChat() {
  const chat = useFutureChat();
  const { current, years, draft, busy, partial, pending } = chat;
  const [name, setName] = useState("");
  const [setIndex, changeStarters] = useState(0);
  const [dialog, setDialog] = useState<
    "history" | "more" | "settings" | "style" | null
  >(null);
  const [deleting, setDeleting] = useState("");
  const [notice, setNotice] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const year = new Date().getFullYear() + years;
  const firstName = chat.useProfile ? name : "";
  const when = years === 1 ? "a year" : years + " years";

  useEffect(() => {
    getProfile()
      .then((p) => {
        const first = p.name.trim().split(/\s+/)[0];
        if (first.length <= 18) setName(first);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!field.current) return;
    field.current.style.height = "auto";
    field.current.style.height = field.current.scrollHeight + "px";
  }, [draft]);

  useEffect(() => {
    const el = thread.current;
    if (el && follow.current) el.scrollTop = el.scrollHeight;
  }, [current, partial, chat.error]);

  function send(text: string) {
    setNotice("");
    follow.current = true;
    void chat.send(text);
  }

  function openConversation(saved?: typeof current) {
    setNotice("");
    follow.current = true;
    chat.open(saved);
    setDialog(null);
    if (!saved) field.current?.focus();
  }

  return (
    <main className={`future ${current ? "in-chat" : "welcome"}`}>
      <header className="sky-header">
        <button
          className="wordmark"
          onClick={() => openConversation()}
          aria-label="lifepaths home"
        >
          <Sunrise />
          lifepaths
        </button>
        <nav aria-label="Chats">
          <Link className="sky-action" href="/story" aria-label="Life story interview" title="Life story interview">
            <BookOpen />
            <span>Life story</span>
          </Link>
          <button
            className="sky-action"
            onClick={() => {
              setDialog("history");
              setDeleting("");
            }}
            aria-label="History"
          >
            <History />
            <span>History</span>
          </button>
          <button
            className="sky-action"
            onClick={() => openConversation()}
            aria-label="New chat"
          >
            <PenLine />
            <span>New chat</span>
          </button>
          <button
            className="sky-action round"
            onClick={() => setDialog("more")}
            aria-label="More options"
          >
            <Ellipsis />
          </button>
        </nav>
      </header>

      {!current ? (
        <section className="greeting">
          <DateLine year={year} />
          <h1 className={firstName.length > 9 ? "long-name" : ""}>
            Hey{firstName && " " + firstName}, <em>it’s me.</em>
          </h1>
          <p>
            I’m you, {when} from now. <span>What’s on your mind?</span>
          </p>
        </section>
      ) : (
        <section className="conversation" aria-label="Conversation">
          <DateLine year={year} />
          <div
            ref={thread}
            className="thread"
            role="log"
            aria-label="Messages"
            onScroll={(e) => {
              const el = e.currentTarget;
              follow.current =
                el.scrollHeight - el.scrollTop - el.clientHeight < 70;
            }}
          >
            {current.messages.map((m, i) => (
              <div className={`bubble ${m.role}`} key={i}>
                <span className="sr-only">
                  {m.role === "user" ? "You" : "Future you"}
                </span>
                {m.content}
                {m.role === "assistant" &&
                  i === current.messages.length - 1 &&
                  !busy && (
                    <div className="reply-options">
                      <button
                        title="Doesn’t sound like me"
                        onClick={() => setDialog("style")}
                      >
                        <Feather size={14} />
                        Rephrase in my style
                      </button>
                      {chat.original && (
                        <button onClick={chat.undo}>Undo rephrase</button>
                      )}
                    </div>
                  )}
              </div>
            ))}
            {busy && (
              <div className="bubble assistant">{partial || <Waiting />}</div>
            )}
            {!pending && chat.error && !busy && (
              <div role="alert" className="retry">
                {chat.error} Your original reply is still here.
                <button className="ml-2" onClick={chat.rephrase}>
                  Retry
                </button>
              </div>
            )}
            {pending && !busy && (
              <div role="status" className="retry">
                {chat.error ||
                  "Reply interrupted. Retry or replace your last message."}
                <div className="flex gap-4 mt-2">
                  <button
                    onClick={() => send(current.messages.at(-1)!.content)}
                  >
                    <RefreshCw size={14} />
                    Retry
                  </button>
                  <button
                    onClick={() => {
                      chat.setDraft(current.messages.at(-1)!.content);
                      field.current?.focus();
                    }}
                  >
                    Edit
                  </button>
                  {chat.error && (
                    <button onClick={() => setDialog("settings")}>
                      AI settings
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      <div className="dock">
        {!current && !draft && (
          <div className="starters">
            {starters[setIndex].map((question, i) => {
              const Icon = icons[i];
              return (
                <button key={question} onClick={() => send(question)}>
                  <Icon />
                  {question}
                </button>
              );
            })}
            <button
              aria-label="Other questions"
              title="Other questions"
              onClick={() => changeStarters((i) => (i + 1) % starters.length)}
            >
              <Shuffle />
            </button>
          </div>
        )}
        {(notice || chat.storageError) && (
          <p role="status" className="notice">
            {notice ||
              "Browser storage unavailable. Your changes may not be saved."}
          </p>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <textarea
            ref={field}
            aria-label="Message your future self"
            rows={1}
            maxLength={8000}
            placeholder="Message your future self…"
            value={draft}
            onChange={(e) => {
              chat.setDraft(e.target.value);
              setNotice("");
            }}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                if (!busy) send(draft);
              }
            }}
          />
          <div className="composer-actions">
            <div className="flex items-center gap-1">
              {!current ? (
                <Select
                  value={String(years)}
                  onValueChange={(v) => chat.setYears(Number(v) as Horizon)}
                >
                  <SelectTrigger
                    aria-label="How far ahead"
                    className="time-select"
                  >
                    <Clock3 size={16} />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent side="top" sideOffset={10}>
                    {horizons.map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n} {n === 1 ? "year" : "years"} ahead
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <span className="time-label">
                  <Clock3 size={16} />
                  {years} {years === 1 ? "year" : "years"} ahead
                </span>
              )}
              <button
                type="button"
                className="style-button"
                aria-label="My style"
                title="My style"
                onClick={() => setDialog("style")}
              >
                <Feather size={16} />
                <span>My style</span>
              </button>
            </div>
            <div className="flex items-center gap-2">
              {busy ? (
                <button
                  className="send-button"
                  type="button"
                  aria-label="Stop reply"
                  title="Stop reply"
                  onClick={chat.stop}
                >
                  <Square size={16} fill="currentColor" />
                </button>
              ) : (
                <>
                  <DictateButton
                    key={current?.id || "new"}
                    report={setNotice}
                    append={(text) => {
                      chat.setDraft((old) =>
                        (old.trimEnd() + " " + text).trim().slice(0, 8000),
                      );
                      field.current?.focus();
                    }}
                  />
                  <button
                    className="send-button"
                    type="submit"
                    disabled={!draft.trim()}
                    aria-label="Send message"
                  >
                    <ArrowUp size={24} />
                  </button>
                </>
              )}
            </div>
          </div>
        </form>
        <button className="about-chat" onClick={() => setDialog("more")}>
          An imagined future, shaped by what you share
        </button>
      </div>

      <Dialog
        open={dialog === "history" || dialog === "more"}
        onOpenChange={(v) => {
          if (!v) setDialog(null);
        }}
      >
        <DialogContent className="chat-options max-w-md">
          {dialog === "history" ? (
            <>
              <DialogTitle className="text-3xl">Chat history</DialogTitle>
              <DialogDescription>Saved in this browser.</DialogDescription>
              {!chat.chats.length && (
                <p className="py-5 text-sm">
                  Your conversations will appear here once you send a message.
                </p>
              )}
              {chat.chats.map((c) => (
                <div className="history-row" key={c.id}>
                  <button
                    onClick={() => openConversation(c)}
                    className="flex-1 min-w-0 text-left"
                  >
                    <span className="block truncate">
                      {c.messages[0].content}
                    </span>
                    <small>
                      {c.years} {c.years === 1 ? "year" : "years"} ahead ·{" "}
                      {new Date(c.updated).toLocaleDateString()}
                    </small>
                  </button>
                  {deleting === c.id ? (
                    <>
                      <button
                        className="text-red-800"
                        onClick={() => chat.discard(c.id)}
                      >
                        Delete
                      </button>
                      <button onClick={() => setDeleting("")}>Cancel</button>
                    </>
                  ) : (
                    <button
                      aria-label="Delete chat"
                      className="p-2"
                      onClick={() => setDeleting(c.id)}
                    >
                      <Trash2 size={16} />
                    </button>
                  )}
                </div>
              ))}
            </>
          ) : (
            <>
              <DialogTitle className="text-3xl">About this chat</DialogTitle>
              <DialogDescription>
                Your AI imagines one possible future. Your chosen AI provider
                receives recent messages and any enabled details from About me
                and My style. Chat history stays in this browser.
              </DialogDescription>
              <label className="option">
                Use my profile
                <Switch
                  checked={chat.useProfile}
                  onCheckedChange={chat.toggleProfile}
                />
              </label>
              <button className="option" onClick={() => setDialog("style")}>
                <Feather />
                My style
                <ChevronRight />
              </button>
              <Link className="option" href="/profile">
                <UserRound />
                About me
                <ChevronRight />
              </Link>
              <button className="option" onClick={() => setDialog("settings")}>
                <Settings2 />
                AI settings
                <ChevronRight />
              </button>
              <Link className="option" href="/roundtables">
                <BookOpen />
                Decision roundtables
                <ArrowUpRight />
              </Link>
              <Link className="option" href="/voice-lab">
                <MessageCircle />
                Voice lab
                <ArrowUpRight />
              </Link>
            </>
          )}
        </DialogContent>
      </Dialog>
      {dialog === "style" && (
        <StyleDialog
          chats={chat.chats}
          onClose={() => setDialog(null)}
          onRephrase={
            current && !busy && !pending
              ? () => {
                  follow.current = true;
                  void chat.rephrase();
                }
              : undefined
          }
        />
      )}
      {dialog === "settings" && (
        <ProviderSettingsDialog
          open
          onOpenChange={(v) => {
            if (!v) setDialog(null);
          }}
        />
      )}
    </main>
  );
}
