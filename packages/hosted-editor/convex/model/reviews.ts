import { ConvexError, v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import {
  type QueryCtx,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { type Step, actions, runActions } from '../lib/actions';
import { vVia } from '../lib/changes';
import { type Problem, checkItems } from '../lib/check';
import { keyFromSrc } from '../lib/media';
import { PROJECT_SCENES, documentOf, findProject } from '../lib/projects';
import { ownsKey } from './media';
import {
  MAX_HANDBACK_NAME,
  MAX_HANDBACK_NOTE,
  MAX_HANDBACK_NOTES,
  MAX_MEDIA_CHECKED,
} from '../lib/limits';

// Comments and hand-backs. Both are items that are never drawn, so they
// sync, undo and show in the change feed like any other item. The person
// leaves `comment` items on the timeline for an agent to act on; an agent
// hands back `review` items, the few places the person should watch first,
// which the editor plays one after another.

/** The canvas the check measures against, 1920×1080 when left out. */
export const vCanvas = v.object({ width: v.number(), height: v.number() });
const DEFAULT_CANVAS = { width: 1920, height: 1080 };

/** The problems in a project, from its items and the person's media. */
async function checkProject(
  ctx: QueryCtx,
  userId: Id<'users'>,
  project: string,
  canvas = DEFAULT_CANVAS,
): Promise<Problem[]> {
  const stored = await findProject(ctx, userId, project);
  if (!stored) throw new ConvexError(`There is no project named ${project}.`);
  const { items } = await documentOf(ctx, stored);
  const keys = [
    ...new Set(
      items.flatMap(item => {
        const src = item.values?.src;
        const key = typeof src === 'string' ? keyFromSrc(src.trim()) : null;
        return key ? [key] : [];
      }),
    ),
  ];
  const media = new Set(keys.slice(MAX_MEDIA_CHECKED));
  for (const key of keys.slice(0, MAX_MEDIA_CHECKED)) {
    if (await ownsKey(ctx, userId, key)) media.add(key);
  }
  return checkItems(items, media, canvas);
}

/** What the check finds in a project, for agents. */
export const checkForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    canvas: v.optional(vCanvas),
  },
  handler: async (ctx, { userId, project, canvas }) => ({
    problems: await checkProject(ctx, userId, project, canvas),
  }),
});

export const vHandBackNote = v.object({
  /** Where to look, in seconds from the start of the scene. */
  at: v.number(),
  /** Where it ends, in seconds; 5 s after `at` when left out. */
  to: v.optional(v.number()),
  scene: v.optional(v.string()),
  /** What's there, in a few words. */
  name: v.string(),
  /** The trade-off, or what to listen for, in one short line. */
  note: v.optional(v.string()),
  /** Whether you want the person's answer, which they leave as a comment. */
  question: v.optional(v.boolean()),
});

/**
 * Replaces an agent's hand-back: the `review` items already in the project
 * go, and one goes in for each note, as one change.
 */
export const handBackForUser = internalMutation({
  args: {
    userId: v.id('users'),
    project: v.string(),
    notes: v.array(vHandBackNote),
    fps: v.optional(v.number()),
    by: v.optional(v.string()),
    via: v.optional(vVia),
    accept: v.optional(v.array(v.string())),
    canvas: v.optional(vCanvas),
  },
  handler: async (
    ctx,
    { userId, project, notes, fps = 60, by, via, accept, canvas },
  ) => {
    if (notes.length > MAX_HANDBACK_NOTES) {
      throw new ConvexError(
        `Hand back at most ${MAX_HANDBACK_NOTES} places: the ones to watch first. Put the rest in your message.`,
      );
    }
    for (const note of notes) {
      if (note.name.trim() === '' || note.name.length > MAX_HANDBACK_NAME) {
        throw new ConvexError(
          `"${note.name}": a name is 1 to ${MAX_HANDBACK_NAME} characters. The person reads it while the place plays.`,
        );
      }
      if ((note.note?.length ?? 0) > MAX_HANDBACK_NOTE) {
        throw new ConvexError(
          `The note on "${note.name}" is longer than ${MAX_HANDBACK_NOTE} characters. Keep one short line; the detail goes in your message.`,
        );
      }
      if (!(note.at >= 0) || (note.to !== undefined && !(note.to > note.at))) {
        throw new ConvexError(
          `"${note.name}": \`at\` is 0 or more, and \`to\` comes after it.`,
        );
      }
    }
    // Hand back only checked work. Taking a hand-back back needs no check.
    if (notes.length > 0) {
      const accepted = new Set(accept ?? []);
      const open = (await checkProject(ctx, userId, project, canvas)).filter(
        problem => !accepted.has(problem.id),
      );
      if (open.length > 0) {
        throw new ConvexError(
          `The check found ${open.length} problem${open.length === 1 ? '' : 's'} to fix first. If one is fine as it is, pass its id in \`accept\` and say why in your message.\n` +
            open
              .map(p => `- ${p.id} ("${p.name}" in ${p.scene}): ${p.message}`)
              .join('\n'),
        );
      }
    }
    const stored = await findProject(ctx, userId, project);
    const reviews = (await documentOf(ctx, stored)).items.filter(
      (item: { type?: unknown }) => item.type === 'review',
    ) as { id: string }[];
    const step = (name: string, args: Record<string, unknown>): Step => ({
      action: actions.get(name)!,
      args,
    });
    const steps: Step[] = reviews.map(item =>
      step('item.remove', { id: item.id }),
    );
    notes.forEach((note, index) => {
      const id = crypto.randomUUID();
      const start = Math.round(note.at * fps);
      const end = Math.max(
        Math.round((note.to ?? note.at + 5) * fps),
        start + 1,
      );
      steps.push(
        step('item.add', {
          type: 'review',
          scene: note.scene ?? PROJECT_SCENES[0],
          id,
          name: `To look at ${index + 1}`,
          values: {
            name: note.name.trim(),
            note: note.note?.trim() ?? '',
            question: note.question ?? false,
          },
        }),
        step('clip.set', { id, start, end }),
      );
    });
    if (steps.length === 0) return { rev: stored?.rev ?? 0, count: 0 };
    const { rev } = await runActions(
      ctx,
      userId,
      project,
      steps,
      by,
      undefined,
      undefined,
      via,
    );
    return { rev, count: notes.length };
  },
});
