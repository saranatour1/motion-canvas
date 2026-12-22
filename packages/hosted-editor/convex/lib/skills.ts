import { type Infer, v } from 'convex/values';
import { vVia } from './changes';

// Skills: a person's playbooks for kinds of video, such as a product demo or
// a podcast short, that agents read before they start and rewrite after,
// with what worked and what the person changed, so the next one starts
// better. Each keeps its recent versions so a bad rewrite can be undone.

/** One version of a skill, and who wrote it and why. */
export const vSkillVersion = v.object({
  version: v.number(),
  // When to use it, in a line, such as "Vertical shorts from a podcast".
  description: v.string(),
  // The playbook itself, in Markdown.
  body: v.string(),
  // What this version changed, and what taught it, in a line or two.
  change: v.string(),
  by: v.string(),
  via: v.optional(vVia),
  // The project it learned from.
  project: v.optional(v.string()),
  at: v.number(),
});
export type SkillVersion = Infer<typeof vSkillVersion>;

/** A skill's name as it is stored and looked up: lowercase words joined by dashes. */
export function skillName(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
