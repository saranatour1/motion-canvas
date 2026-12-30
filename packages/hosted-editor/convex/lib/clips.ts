import { type Infer, v } from 'convex/values';
import { vVia } from './changes';

export const vClipStatus = v.union(
  v.literal('pending'),
  v.literal('approved'),
  v.literal('rejected'),
);
export type ClipStatus = Infer<typeof vClipStatus>;

export const CLIP_SIZES = [
  { width: 1920, height: 1080 },
  { width: 1080, height: 1080 },
  { width: 1080, height: 1350 },
  { width: 1080, height: 1920 },
] as const;

export const vClipSize = v.object({ width: v.number(), height: v.number() });

export const vSuggestion = v.object({
  title: v.string(),
  pitch: v.string(),
  kind: v.optional(v.string()),
  size: v.optional(vClipSize),
  status: vClipStatus,
  by: v.string(),
  via: v.optional(vVia),
  feedback: v.optional(v.string()),
  at: v.optional(v.number()),
  reviewedAt: v.optional(v.number()),
});
export type Suggestion = Infer<typeof vSuggestion>;

export const vVersion = v.object({
  title: v.string(),
  at: v.optional(v.number()),
});

export const vPoster = v.object({
  src: v.string(),
  kind: v.union(v.literal('video'), v.literal('image')),
});
