import { type Infer, v } from 'convex/values';
import { vVia } from './changes';

export const vSkillFields = {
  version: v.number(),
  description: v.string(),
  body: v.string(),
  change: v.string(),
  by: v.string(),
  via: v.optional(vVia),
  project: v.optional(v.string()),
};

export const vSkillVersion = v.object({ ...vSkillFields, at: v.number() });
export type SkillVersion = Infer<typeof vSkillVersion>;

export function skillName(name: string) {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
