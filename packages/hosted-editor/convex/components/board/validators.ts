import { type Infer, v } from 'convex/values';

export const vMember = v.object({
  kind: v.union(v.literal('person'), v.literal('agent')),
  id: v.optional(v.string()),
  name: v.string(),
});

export const vStatus = v.union(
  v.literal('todo'),
  v.literal('in_progress'),
  v.literal('done'),
  v.literal('cancelled'),
  v.literal('failed'),
);

export const vReview = v.union(
  v.literal('needed'),
  v.literal('reviewing'),
  v.literal('approved'),
  v.literal('changes'),
);

export const vEventKind = v.union(
  v.literal('created'),
  v.literal('title'),
  v.literal('notes'),
  v.literal('status'),
  v.literal('review'),
  v.literal('assignee'),
  v.literal('project'),
  v.literal('parent'),
  v.literal('draft'),
  v.literal('result'),
  v.literal('comment'),
);

export const issueFields = {
  board: v.string(),
  number: v.number(),
  title: v.string(),
  notes: v.optional(v.string()),
  status: vStatus,
  review: v.optional(vReview),
  rounds: v.optional(v.number()),
  reviewer: v.optional(vMember),
  project: v.optional(v.string()),
  draft: v.optional(v.string()),
  parent: v.optional(v.string()),
  assignee: v.optional(vMember),
  result: v.optional(v.string()),
  by: vMember,
  updatedAt: v.number(),
};

export const eventFields = {
  board: v.string(),
  issue: v.string(),
  by: vMember,
  at: v.number(),
  kind: vEventKind,
  from: v.optional(v.string()),
  to: v.optional(v.string()),
  note: v.optional(v.string()),
};

export const vNewIssue = v.object({
  title: v.string(),
  notes: v.optional(v.string()),
  status: v.optional(vStatus),
  review: v.optional(vReview),
  project: v.optional(v.string()),
  draft: v.optional(v.string()),
  parent: v.optional(v.string()),
  assignee: v.optional(vMember),
});

export const vChange = v.object({
  id: v.string(),
  title: v.optional(v.string()),
  notes: v.optional(v.union(v.string(), v.null())),
  status: v.optional(vStatus),
  review: v.optional(v.union(vReview, v.null())),
  project: v.optional(v.union(v.string(), v.null())),
  draft: v.optional(v.union(v.string(), v.null())),
  parent: v.optional(v.union(v.string(), v.null())),
  assignee: v.optional(v.union(vMember, v.null())),
  result: v.optional(v.string()),
  note: v.optional(v.string()),
});

export type Member = Infer<typeof vMember>;
export type Status = Infer<typeof vStatus>;
export type Review = Infer<typeof vReview>;
export type NewIssue = Infer<typeof vNewIssue>;
export type Change = Infer<typeof vChange>;
