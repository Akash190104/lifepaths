import test from "node:test";
import assert from "node:assert/strict";
import { writingPatterns, starters } from "../src/lib/writing-style.ts";

const user = (content) => ({ role: "user", content });
const chat = (...texts) => ({ messages: texts.map(user) });

test("suggestions, AI replies and pasted code do not contribute", () => {
  const thread = chat(
    ...starters.flat(),
    "https://example.com",
    "> a quote",
    "I wonder",
  );
  thread.messages.push({ role: "assistant", content: "Here is my answer." });
  assert.deepEqual(writingPatterns([thread]), { count: 1, summary: "" });
});

test("summaries describe framing and rhythm without exposing raw messages", () => {
  const conversation = chat(
    "Should I choose the Saturday pottery class or take the train to Testville? Should I just stay home or take a day off?",
    "What worked?",
    "How long did it take?",
  );
  const { summary } = writingPatterns([conversation]);
  assert.match(summary, /shorter messages/);
  assert.match(summary, /series of questions/);
  assert.match(summary, /both alternatives/);
  assert.doesNotMatch(summary, /Testville|Saturday|pottery/);
});

test("recomputes after a deletion and limits the sample window", () => {
  const older = chat(...Array(60).fill("maybe...\ni wonder"));
  const newer = chat("One.", "Two.", "Three.");
  assert.equal(writingPatterns([newer, older]).count, 60);
  assert.match(writingPatterns([newer, older]).summary, /ellipses/);
  assert.doesNotMatch(writingPatterns([newer]).summary, /ellipses/);
});
