import { type Infer, v } from 'convex/values';
import { vVia } from './changes';

// Clips: shorter cuts of a project that agents suggest, each a project of
// its own under the one it was cut from (`projects.clipOf`), with what the
// agent pitched and what the person decided in `projects.suggestion`.

/** Where a suggested clip stands with the person. */
export const vClipStatus = v.union(
  v.literal('pending'),
  v.literal('approved'),
  v.literal('rejected'),
);
export type ClipStatus = Infer<typeof vClipStatus>;

/** The canvas shapes the editor offers, which a clip can ask for. */
export const CLIP_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1080, height: 1080 },
  { width: 1080, height: 1350 },
  { width: 1080, height: 1920 },
] as const;

export const vClipSize = v.object({ width: v.number(), height: v.number() });

/** What an agent pitched for a clip, and what the person decided. */
export const vSuggestion = v.object({
  // A short title, such as "Hook: the 3-second reveal".
  title: v.string(),
  // Why this cut works: who it's for, where it goes, what it leads with.
  pitch: v.string(),
  // A one-word kind, such as hook, highlight, teaser or quote.
  kind: v.optional(v.string()),
  // The canvas the clip is meant for, such as 1080×1920 for a vertical cut.
  size: v.optional(vClipSize),
  status: vClipStatus,
  // Who suggested it, and through which AI app.
  by: v.string(),
  via: v.optional(vVia),
  // What the person said when they decided, for the agent's next round.
  feedback: v.optional(v.string()),
  at: v.number(),
  reviewedAt: v.optional(v.number()),
});
export type Suggestion = Infer<typeof vSuggestion>;
