"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { getWritingStyle, saveWritingStyle } from "@/lib/api";
import { writingPatterns, type WritingStyle } from "@/lib/writing-style";
import type { Conversation } from "@/lib/future-chat";

export function StyleDialog({
  chats,
  onClose,
  onRephrase,
}: {
  chats: Conversation[];
  onClose: () => void;
  onRephrase?: () => void;
}) {
  const [style, setStyle] = useState<WritingStyle>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const patterns = useMemo(() => writingPatterns(chats), [chats]);

  useEffect(() => {
    getWritingStyle()
      .then(setStyle)
      .catch(() =>
        setError(
          "Couldn’t load your style. Check the local server and reopen this window.",
        ),
      );
  }, []);

  async function save(rewrite: boolean) {
    if (!style || saving) return;
    setSaving(true);
    setError("");
    try {
      await saveWritingStyle(style);
      onClose();
      if (rewrite) onRephrase?.();
    } catch {
      setError("Couldn’t save your changes. Please try again.");
      setSaving(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="chat-options max-w-lg">
        <DialogTitle className="text-3xl">My style</DialogTitle>
        <DialogDescription>
          Just chat as you normally would. Future you picks up how you start a
          thought, connect ideas and ask questions.
        </DialogDescription>
        {!style && !error && <p role="status">Loading…</p>}
        {style && (
          <>
            <label className="option font-medium">
              Match how I write
              <Switch
                checked={style.enabled}
                disabled={saving}
                onCheckedChange={(enabled) => setStyle({ ...style, enabled })}
              />
            </label>
            {style.enabled && (
              <>
                <div className="rounded-xl bg-[#e7efea] px-4 py-3 text-[13px] leading-relaxed text-[#234e4c]">
                  {patterns.summary ? (
                    <>
                      <p className="mb-1 font-semibold">
                        From your last {patterns.count} messages
                      </p>
                      {patterns.summary}
                    </>
                  ) : (
                    "I’ll use your wording in this chat right away. After a few messages, you’ll see patterns here. Suggested questions and AI replies don’t count."
                  )}
                </div>
                <label className="text-sm font-medium">
                  Your own texts{" "}
                  <span className="font-normal text-stone">· Optional</span>
                  <Textarea
                    className="mt-2 font-normal"
                    value={style.examples}
                    maxLength={4000}
                    placeholder="Paste a few messages you wrote, or type how you’d say it."
                    onChange={(e) =>
                      setStyle({ ...style, examples: e.target.value })
                    }
                  />
                </label>
                <label className="text-sm font-medium">
                  What to pay attention to{" "}
                  <span className="font-normal text-stone">· Optional</span>
                  <Textarea
                    className="mt-2 font-normal"
                    value={style.notes}
                    maxLength={1000}
                    placeholder="I tend to think out loud. I’d never end a text with a pep talk."
                    onChange={(e) =>
                      setStyle({ ...style, notes: e.target.value })
                    }
                  />
                </label>
              </>
            )}
            <p className="text-xs leading-relaxed text-stone">
              {style.enabled
                ? "Your AI provider gets these examples, notes and patterns with each reply. Other chats contribute patterns only. Style is saved locally, separately from About me."
                : "Your examples and notes stay saved locally. They won’t be used while style matching is off."}
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant={onRephrase && style.enabled ? "outline" : "sage"}
                onClick={() => save(false)}
                disabled={saving}
              >
                Save
              </Button>
              {onRephrase && style.enabled && (
                <Button
                  variant="sage"
                  onClick={() => save(true)}
                  disabled={saving}
                >
                  Save & rephrase last reply
                </Button>
              )}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-800">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
