import {ConvexError, v} from 'convex/values';
import type {Doc, Id} from '../_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import {requireUser} from '../lib/access';
import {runActions, stepsOf} from '../lib/actions';
import {type Via, changesSince, deleteChange, vVia} from '../lib/changes';
import {
  CLIP_SIZES,
  type ClipStatus,
  vClipSize,
  vClipStatus,
} from '../lib/clips';
import {MAX_CLIPS, MAX_PITCH_LENGTH} from '../lib/limits';
import {
  MAX_PROJECT_NAME,
  findProject,
  newProjectName,
  deleteProject,
  documentOf,
  insertProject,
} from '../lib/projects';

// Clips that agents suggest from a project, such as a hook, a highlight or a
// vertical teaser cut from one long video. Each is a copy of the project,
// cut down by the agent's edits, kept as a project of its own under it. The
// person approves, rejects (with feedback for the next round) or opens and
// edits each one; agents can only suggest, never decide.

/** The longest a clip's title can be. */
const MAX_TITLE = 80;

/** A clip as the editor and agents see it. */
export const vClip = v.object({
  project: v.string(),
  title: v.string(),
  pitch: v.string(),
  kind: v.optional(v.string()),
  size: v.optional(vClipSize),
  status: vClipStatus,
  by: v.string(),
  via: v.optional(vVia),
  feedback: v.optional(v.string()),
  at: v.number(),
  reviewedAt: v.optional(v.number()),
  // The clip's own revision, and the parent's when the clip was cut from it.
  rev: v.number(),
  baseRev: v.number(),
});

function clipView(clip: Doc<'projects'>) {
  const {suggestion} = clip;
  if (!suggestion) throw new Error(`${clip.name} isn't a clip.`);
  return {
    project: clip.name,
    ...suggestion,
    rev: clip.rev ?? 0,
    baseRev: clip.baseRev ?? 0,
  };
}

async function requireProject(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const project = await findProject(ctx, owner, name);
  if (!project) throw new ConvexError(`There is no project named ${name}.`);
  return project;
}

async function requireClip(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const clip = await requireProject(ctx, owner, name);
  if (!clip.clipOf || !clip.suggestion) {
    throw new ConvexError(`${name} isn't a suggested clip.`);
  }
  return clip;
}

/** A project's clips, newest first. */
async function clipsOf(ctx: QueryCtx, parent: Doc<'projects'>) {
  const clips = await ctx.db
    .query('projects')
    .withIndex('by_clip_of', q => q.eq('clipOf', parent._id))
    .collect();
  return clips
    .filter(clip => clip.suggestion)
    .sort((a, b) => b.suggestion!.at - a.suggestion!.at)
    .map(clipView);
}

/**
 * A free name for a clip, from its parent's name and its title, such as
 * `Talk / Hook`, numbered when that is taken.
 */
async function clipName(
  ctx: QueryCtx,
  owner: Id<'users'>,
  parent: string,
  title: string,
) {
  const base = `${parent} / ${title.replaceAll('~', '-')}`;
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : ` (${n})`;
    const name =
      base.slice(0, MAX_PROJECT_NAME - suffix.length).trimEnd() + suffix;
    if (!(await findProject(ctx, owner, name))) return name;
  }
}

/** What an agent sends to suggest a clip. */
export const vSuggestArgs = {
  project: v.string(),
  title: v.string(),
  pitch: v.string(),
  kind: v.optional(v.string()),
  size: v.optional(vClipSize),
  name: v.optional(v.string()),
  actions: v.optional(v.array(v.object({name: v.string(), args: v.any()}))),
};

/**
 * Copies a project into a new clip under it, applies the agent's edits to
 * the copy as its first change, and returns the clip's project name and
 * revision. Nothing is made when an edit fails.
 */
export const suggestForUser = internalMutation({
  args: {
    userId: v.id('users'),
    by: v.optional(v.string()),
    via: v.optional(vVia),
    ...vSuggestArgs,
  },
  handler: async (ctx, {userId, by = 'agent', via, ...args}) =>
    suggestClip(ctx, userId, by, via, args),
});

async function suggestClip(
  ctx: MutationCtx,
  owner: Id<'users'>,
  by: string,
  via: Via | undefined,
  {
    project,
    title: rawTitle,
    pitch,
    kind,
    size,
    name,
    actions,
  }: {
    project: string;
    title: string;
    pitch: string;
    kind?: string;
    size?: {width: number; height: number};
    name?: string;
    actions?: {name: string; args: unknown}[];
  },
) {
  const parent = await requireProject(ctx, owner, project);
  if (parent.draftOf) {
    throw new ConvexError(
      `${project} is a draft. Suggest clips on the project itself.`,
    );
  }
  if (parent.clipOf) {
    const root = await ctx.db.get('projects', parent.clipOf);
    throw new ConvexError(
      `${project} is already a clip. Suggest clips on ${root?.name ?? 'its project'} instead.`,
    );
  }
  const title = rawTitle.trim();
  if (!title) throw new ConvexError('Give the clip a title.');
  if (title.length > MAX_TITLE) {
    throw new ConvexError(
      `Clip titles can be at most ${MAX_TITLE} characters.`,
    );
  }
  if (!pitch.trim()) {
    throw new ConvexError('Say in `pitch` why this clip is worth making.');
  }
  if (pitch.length > MAX_PITCH_LENGTH) {
    throw new ConvexError(
      `A pitch can be at most ${MAX_PITCH_LENGTH} characters.`,
    );
  }
  if (
    size &&
    !CLIP_SIZES.some(
      shape => shape.width === size.width && shape.height === size.height,
    )
  ) {
    throw new ConvexError(
      `The canvas can be ${CLIP_SIZES.map(s => `${s.width}×${s.height}`).join(', ')}.`,
    );
  }
  const existing = await ctx.db
    .query('projects')
    .withIndex('by_clip_of', q => q.eq('clipOf', parent._id))
    .take(MAX_CLIPS);
  if (existing.length >= MAX_CLIPS) {
    throw new ConvexError(
      `${project} has ${MAX_CLIPS} clips, the most it can have. Ask the person to delete the ones they rejected.`,
    );
  }
  const clip =
    name === undefined
      ? await clipName(ctx, owner, parent.name, title)
      : await newProjectName(ctx, owner, name);
  const steps = actions?.length ? stepsOf(actions) : [];
  const trimmedKind = kind?.trim();
  await insertProject(
    ctx,
    {
      owner,
      name: clip,
      rev: 0,
      updatedAt: Date.now(),
      clipOf: parent._id,
      baseRev: parent.rev ?? 0,
      suggestion: {
        title,
        pitch: pitch.trim(),
        ...(trimmedKind ? {kind: trimmedKind.slice(0, 40)} : {}),
        ...(size ? {size} : {}),
        status: 'pending',
        by,
        ...(via ? {via} : {}),
        at: Date.now(),
      },
    },
    await documentOf(ctx, parent),
  );
  if (steps.length === 0) return {project: clip, rev: 0, changed: []};
  const {rev, changed} = await runActions(
    ctx,
    owner,
    clip,
    steps,
    by,
    undefined,
    undefined,
    via,
  );
  return {project: clip, rev, changed};
}

/** A project's clips, for agents. */
export const listForUser = internalQuery({
  args: {userId: v.id('users'), project: v.string()},
  handler: async (ctx, {userId, project}) => {
    const parent = await requireProject(ctx, userId, project);
    return {rev: parent.rev ?? 0, clips: await clipsOf(ctx, parent)};
  },
});

/**
 * What the editor shows in the Clips tab: for a project, the clips agents
 * suggested from it; for a clip, its own suggestion and the project it was
 * cut from. `null` for a project that doesn't exist yet.
 */
const forProject = query({
  args: {project: v.string()},
  handler: async (ctx, {project: name}) => {
    const owner = await requireUser(ctx);
    const project = await findProject(ctx, owner, name);
    if (!project) return null;
    if (project.clipOf && project.suggestion) {
      const parent = await ctx.db.get('projects', project.clipOf);
      return {
        clip: clipView(project),
        parent: parent && {name: parent.name, rev: parent.rev ?? 0},
        clips: [],
      };
    }
    return {clip: null, parent: null, clips: await clipsOf(ctx, project)};
  },
});

/**
 * Approves or rejects a clip, or takes it back to waiting, with what the
 * person said about it for the agent's next round.
 */
const review = mutation({
  args: {
    project: v.string(),
    status: vClipStatus,
    feedback: v.optional(v.string()),
  },
  handler: async (ctx, {project, status, feedback}) => {
    const owner = await requireUser(ctx);
    const clip = await requireClip(ctx, owner, project);
    const said = feedback?.trim();
    if (said && said.length > MAX_PITCH_LENGTH) {
      throw new ConvexError(
        `Feedback can be at most ${MAX_PITCH_LENGTH} characters.`,
      );
    }
    const {feedback: _old, reviewedAt: _at, ...rest} = clip.suggestion!;
    await ctx.db.patch('projects', clip._id, {
      suggestion: {
        ...rest,
        status: status satisfies ClipStatus,
        ...(said ? {feedback: said} : {}),
        ...(status === 'pending' ? {} : {reviewedAt: Date.now()}),
      },
    });
    return null;
  },
});

/** Deletes a clip and its history. Its project is left as it is. */
const remove = mutation({
  args: {project: v.string()},
  handler: async (ctx, {project}) => {
    const owner = await requireUser(ctx);
    const clip = await requireClip(ctx, owner, project);
    for (const row of await changesSince(ctx, clip._id, -1).collect()) {
      await deleteChange(ctx, row);
    }
    await deleteProject(ctx, clip);
    return null;
  },
});

export const clipsApi = {forProject, review, remove};
