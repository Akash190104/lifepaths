import { isStarter } from "./writing-style";
import { ApiError, streamSSE } from "./api";

export const horizons = [1, 5, 10, 20, 30] as const;
export type Horizon = (typeof horizons)[number];
export interface Turn {
  role: "user" | "assistant";
  content: string;
}
export interface Conversation {
  id: string;
  years: Horizon;
  updated: number;
  messages: Turn[];
}

const prefix = "lifepaths:chat:";
export const profileKey = "lifepaths:use-profile";
export const activeKey = "lifepaths:active";

export function getChats(): Conversation[] {
  const saved: Conversation[] = [];
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(prefix)) continue;
    try {
      const chat = JSON.parse(localStorage.getItem(key) || "null");
      if (
        chat &&
        prefix + chat.id === key &&
        horizons.includes(chat.years) &&
        Array.isArray(chat.messages) &&
        chat.messages.length &&
        chat.messages.every(
          (m: Turn, i: number) =>
            m.role === (i % 2 ? "assistant" : "user") &&
            typeof m.content === "string",
        )
      )
        saved.push(chat);
    } catch {
      /* Ignore isolated unreadable entries. */
    }
  }
  return saved.sort((a, b) => b.updated - a.updated);
}

export function saveChat(chat: Conversation) {
  localStorage.setItem(prefix + chat.id, JSON.stringify(chat));
}

export function removeChat(id: string) {
  localStorage.removeItem(prefix + id);
}

export async function requestReply(
  chat: Conversation,
  useProfile: boolean,
  rhythm: string,
  rephrase: string,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<string> {
  let reply = "";
  let done = false;
  try {
    await streamSSE(
      "/api/future-chat/stream",
      {
        years: chat.years,
        rhythm,
        rephrase: rephrase.slice(0, 8000),
        starter:
          chat.messages.length <= 31 && isStarter(chat.messages[0].content),
        use_profile: useProfile,
        messages: chat.messages.slice(-31).map(({ role, content }) => ({
          role,
          content: content.slice(0, 8000),
        })),
      },
      (event, data) => {
        const { delta } = data as { delta?: string };
        if (event === "token" && delta) {
          reply += delta;
          onText(reply);
        }
        if (event === "done") done = true;
      },
      signal,
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) {
      throw new Error(
        "Can’t reach the local app. Check that the backend is running and try again.",
      );
    }
    throw new Error("The connection was interrupted. Please try again.");
  }
  if (!done || !reply.trim())
    throw new Error(
      "No reply came through. Try again or check your AI settings.",
    );
  return reply.trim();
}
