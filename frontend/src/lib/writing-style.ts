import type { Conversation } from "./future-chat";

export interface WritingStyle {
  enabled: boolean;
  notes: string;
  examples: string;
}

export const starters = [
  ["Are we happy?", "What did we let go of?", "Did we take the leap?"],
  ["Who’s still close to us?", "What do we do for fun?", "Where do we live?"],
  ["Do we feel at home?", "What finally got easier?", "What surprised us?"],
  ["Did we fall in love?", "What are we proud of?", "How do we spend Sundays?"],
];

const suggestions = new Set(starters.flat());
export function isStarter(text: string) {
  return suggestions.has(text.trim());
}

// Only share aggregate observations between chats. Never return snippets here.
export function writingPatterns(chats: Conversation[]) {
  const words = (s: string) => s.trim().split(/\s+/).length;
  const samples: string[] = [];
  let shorterFollowups = false;
  for (const chat of chats) {
    const start = samples.length;
    for (let i = chat.messages.length - 1; i >= 0 && samples.length < 60; i--) {
      const { role, content } = chat.messages[i];
      const text = content.trim();
      if (
        role !== "user" ||
        isStarter(text) ||
        text.length > 1200 ||
        !/\p{L}/u.test(text) ||
        /(^>|\x60\x60\x60|https?:\/\/)/m.test(text)
      )
        continue;
      samples.push(text);
    }
    const opening = chat.messages[0]?.content.trim();
    if (
      opening &&
      samples.at(-1) === opening &&
      samples.length - start >= 3 &&
      words(opening) >= 16 &&
      samples.slice(-3, -1).every((s) => words(s) <= words(opening) / 2)
    ) {
      shorterFollowups = true;
    }
    if (samples.length >= 60) break;
  }
  const count = samples.length;
  if (count < 3) return { count, summary: "" };

  const parts = samples.map((s) => s.split(/(?<=[.!?。！？])\s+|\n+/u));
  const lengths = samples.map(words).sort((a, b) => a - b);
  const typical = Math.round(
    (lengths[Math.floor((count - 1) / 2)] + lengths[Math.floor(count / 2)]) / 2,
  );
  const observations = [`Typical message length is around ${typical} words.`];
  if (shorterFollowups)
    observations.push(
      "Sometimes opens with context and follows up with much shorter messages.",
    );
  const questions = parts.flat().filter((s) => /[?？]$/.test(s));
  if (parts.some((p) => p.filter((s) => /[?？]$/.test(s)).length >= 2))
    observations.push("Sometimes asks a series of questions in one message.");
  if (questions.filter((s) => /\bor\b/i.test(s)).length >= 2)
    observations.push("Frames choices by spelling out both alternatives.");
  if (questions.length >= 3 && questions.length >= parts.flat().length * 0.75)
    observations.push("Often asks direct questions. Reply just as directly.");
  function common(test: (s: string) => boolean, fraction = 0.4) {
    return samples.filter(test).length >= Math.max(2, count * fraction);
  }
  if (
    parts.filter(
      (p) =>
        p.length > 1 &&
        words(p[0]) <= 5 &&
        p.slice(1).some((s) => words(s) >= 8),
    ).length >= Math.max(2, count * 0.2)
  )
    observations.push("Often opens with a short thought, then expands on it.");
  if (common((s) => /[.。!]\s+.+[?？]$/s.test(s), 0.3))
    observations.push("Often explains the situation before asking a question.");
  if (common((s) => /, (but|and|which|because|so|though|including)\b/i.test(s)))
    observations.push(
      "Often adds qualifications or connects thoughts with commas.",
    );
  if (common((s) => /^(and|but|so|or)\b/im.test(s)))
    observations.push("Often starts a thought with a connecting word.");
  if (common((s) => /\n/.test(s)))
    observations.push("Breaks thoughts onto separate lines.");
  if (common((s) => /^\p{Ll}/u.test(s), 0.7))
    observations.push("Usually starts in lowercase.");
  if (common((s) => /[\p{L}\p{N}]$/u.test(s), 0.7))
    observations.push("Often skips final punctuation.");
  if (common((s) => /…|\.{2,}/.test(s)))
    observations.push("Uses ellipses for pauses.");
  if (common((s) => /\p{Extended_Pictographic}/u.test(s)))
    observations.push("Frequently uses emoji.");
  return { count, summary: observations.join(" ") };
}
