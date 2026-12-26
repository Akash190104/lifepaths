import { ArrowLeft, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Review, useStory } from "./useStory";

export function StoryReview({
  story,
  review,
}: {
  story: ReturnType<typeof useStory>;
  review: Review;
}) {
  const { profile: p } = review;
  function update(fields: Partial<typeof p>) {
    story.edit({ ...review, profile: { ...p, ...fields } });
  }
  return (
    <form
      className="story-review"
      onSubmit={(e) => {
        e.preventDefault();
        void story.save();
      }}
    >
      <div className="story-bar">
        <button type="button" disabled={!!story.busy} onClick={story.back}>
          <ArrowLeft size={16} />
          Conversation
        </button>
        <span>Draft for review</span>
      </div>
      <fieldset disabled={!!story.busy}>
        <h2>Does this sound like you?</h2>
        <p className="text-sm leading-relaxed">{review.synthesis_summary}</p>
        <label>
          Your story
          <textarea
            rows={14}
            value={p.life_story}
            required
            onChange={(e) => update({ life_story: e.target.value })}
          />
        </label>
        <div className="grid grid-cols-[1fr_80px] gap-4">
          <label>
            Name
            <input
              value={p.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Age
            <input
              type="number"
              required
              min="16"
              max="95"
              value={p.age || ""}
              onChange={(e) => update({ age: Number(e.target.value) })}
            />
          </label>
        </div>
        <label>
          Home
          <input
            value={p.location}
            onChange={(e) => update({ location: e.target.value })}
          />
        </label>
        <label>
          Current role
          <input
            value={p.current_role}
            onChange={(e) => update({ current_role: e.target.value })}
          />
        </label>
        <label>
          Values · one per line
          <textarea
            rows={4}
            value={p.core_values.join("\n")}
            onChange={(e) =>
              update({ core_values: e.target.value.split("\n") })
            }
          />
        </label>
        <label>
          Relationships and commitments
          <textarea
            rows={4}
            value={p.key_relationships}
            onChange={(e) => update({ key_relationships: e.target.value })}
          />
        </label>
        <label>
          Worries and practical limits
          <textarea
            rows={4}
            value={p.fears_and_constraints}
            onChange={(e) => update({ fears_and_constraints: e.target.value })}
          />
        </label>
        <label>
          What you want next
          <textarea
            rows={4}
            value={p.aspirations}
            onChange={(e) => update({ aspirations: e.target.value })}
          />
        </label>
        {review.style_notes !== undefined && (
          <div className="style-notes">
            <label>
              <input
                type="checkbox"
                checked={review.includeStyle}
                onChange={(e) =>
                  story.edit({ ...review, includeStyle: e.target.checked })
                }
              />{" "}
              Add these observations to My style
            </label>
            <textarea
              aria-label="Style observations"
              placeholder="Optional notes about your wording"
              maxLength={400}
              rows={3}
              value={review.style_notes}
              onChange={(e) =>
                story.edit({ ...review, style_notes: e.target.value })
              }
            />
          </div>
        )}
        <p className="text-xs leading-relaxed">
          Saving updates About me and removes the interview draft from this
          browser. Your future self can draw on the saved story when “Use my
          profile” is on.
        </p>
        <button
          type="button"
          className="text-xs underline"
          onClick={() => {
            if (
              window.confirm(
                "Discard your edits and return to the interview? Your answers will stay here.",
              )
            )
              story.newDraft();
          }}
        >
          Discard this draft and keep my answers
        </button>
      </fieldset>
      {story.error && (
        <p role="alert" className="px-6 text-sm text-red-800">
          {story.error}
        </p>
      )}
      <div className="story-bottom">
        <Button
          type="button"
          variant="ghost"
          onClick={story.back}
          disabled={!!story.busy}
        >
          Back
        </Button>
        <Button
          type="submit"
          variant="sage"
          disabled={!!story.busy || !p.life_story.trim()}
        >
          {story.busy ? (
            <Loader2 size={16} className="animate-spin" />
          ) : (
            <Check size={16} />
          )}
          Save my story
        </Button>
      </div>
    </form>
  );
}
