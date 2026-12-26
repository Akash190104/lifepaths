import { writingPatterns } from "./writing-style";
import { useEffect, useRef, useState } from "react";
import {
  activeKey,
  Conversation,
  getChats,
  Horizon,
  profileKey,
  removeChat,
  requestReply,
  saveChat,
} from "./future-chat";

export function useFutureChat() {
  const [chats, setChats] = useState<Conversation[]>([]);
  const [selected, setSelected] = useState("");
  const [years, setYears] = useState<Horizon>(10);
  const [useProfile, setUseProfile] = useState(true);
  const [draft, setDraft] = useState("");
  const [partial, setPartial] = useState<string | null>(null);
  const [original, setOriginal] = useState("");
  const [error, setError] = useState("");
  const [storageError, setStorageError] = useState(false);
  const request = useRef<AbortController | null>(null);
  const current = chats.find((c) => c.id === selected);
  const pending = current?.messages.at(-1)?.role === "user";
  const busy = partial !== null;

  useEffect(() => {
    try {
      const saved = getChats();
      setChats(saved);
      setUseProfile(localStorage.getItem(profileKey) !== "off");
      const last = saved.find(
        (c) => c.id === sessionStorage.getItem(activeKey),
      );
      if (last) {
        setSelected(last.id);
        setYears(last.years);
      }
    } catch {
      setStorageError(true);
    }
    return () => request.current?.abort();
  }, []);

  function toggleProfile(enabled: boolean) {
    setUseProfile(enabled);
    try {
      localStorage.setItem(profileKey, enabled ? "on" : "off");
    } catch {
      setStorageError(true);
    }
  }

  function select(id: string) {
    setSelected(id);
    try {
      sessionStorage.setItem(activeKey, id);
    } catch {
      setStorageError(true);
    }
  }

  function store(chat: Conversation) {
    setChats((all) => [chat, ...all.filter((c) => c.id !== chat.id)]);
    try {
      saveChat(chat);
    } catch {
      setStorageError(true);
    }
  }

  function stop() {
    request.current?.abort();
    request.current = null;
    setPartial(null);
  }

  function open(chat?: Conversation) {
    stop();
    setOriginal("");
    select(chat?.id || "");
    if (chat) setYears(chat.years);
    setDraft("");
    setError("");
  }

  function discard(id: string) {
    try {
      removeChat(id);
    } catch {
      setStorageError(true);
    }
    setChats((all) => all.filter((c) => c.id !== id));
    if (id === selected) open();
  }

  async function send(text: string) {
    if (request.current || !text.trim()) return;
    const previous = current?.messages || [];
    // A stopped or failed last turn can be retried or replaced without duplication.
    const chat: Conversation = {
      id: current?.id || crypto.randomUUID(),
      years,
      updated: Date.now(),
      messages: [
        ...(pending ? previous.slice(0, -1) : previous),
        { role: "user", content: text.trim() },
      ],
    };
    setOriginal("");
    select(chat.id);
    store(chat);
    setDraft("");
    await generate(chat);
  }

  function rephrase() {
    if (!current || pending || request.current) return;
    return generate(
      { ...current, messages: current.messages.slice(0, -1) },
      current.messages.at(-1)!.content,
    );
  }

  function undo() {
    if (!current || !original || busy) return;
    store({
      ...current,
      messages: [
        ...current.messages.slice(0, -1),
        { role: "assistant", content: original },
      ],
    });
    setOriginal("");
    setError("");
  }

  async function generate(chat: Conversation, previousReply = "") {
    setError("");
    const controller = new AbortController();
    request.current = controller;
    setPartial("");
    const timeout = setTimeout(() => controller.abort(), 120000);
    try {
      const reply = await requestReply(
        chat,
        useProfile,
        writingPatterns([chat, ...chats.filter((c) => c.id !== chat.id)])
          .summary,
        previousReply,
        controller.signal,
        (value) => {
          if (request.current === controller) setPartial(value);
        },
      );
      if (request.current === controller) {
        setOriginal(previousReply);
        store({
          ...chat,
          updated: Date.now(),
          messages: [...chat.messages, { role: "assistant", content: reply }],
        });
      }
    } catch (err) {
      if (request.current === controller) {
        setError(
          controller.signal.aborted
            ? "The reply took too long."
            : err instanceof Error
              ? err.message
              : "Please try again.",
        );
      }
    } finally {
      clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setPartial(null);
      }
    }
  }

  return {
    chats,
    current,
    years,
    setYears,
    useProfile,
    toggleProfile,
    draft,
    setDraft,
    partial,
    error,
    storageError,
    pending,
    busy,
    stop,
    open,
    discard,
    send,
    rephrase,
    undo,
    original,
  };
}
