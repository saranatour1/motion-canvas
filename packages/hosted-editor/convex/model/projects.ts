import {v} from 'convex/values';
import {internal} from '../_generated/api';
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import {requireUser} from '../lib/access';
import {MOVE_BATCH} from '../lib/limits';
import {
  applyToProject,
  createProject,
  findProject,
  loadProject,
  moveDocument,
  setProjectSize,
  vItemOperation,
} from '../lib/projects';

// Each function is written once for a given user (`lib/projects.ts`), then
// wrapped twice: for the editor, as the signed-in person, and for agents,
// which come with a verified user id instead of a session.

const vProjectArgs = {name: v.string()};
const vApplyArgs = {name: v.string(), operations: v.array(vItemOperation)};

/** The signed-in person's project and its revision, or `null`. */
const load = query({
  args: vProjectArgs,
  handler: async (ctx, {name}) =>
    loadProject(ctx, await requireUser(ctx), name),
});

/**
 * Applies item operations to the signed-in person's project, making it when
 * it doesn't exist yet, and returns the new revision.
 */
const apply = mutation({
  args: vApplyArgs,
  handler: async (ctx, {name, operations}) =>
    applyToProject(ctx, await requireUser(ctx), name, operations),
});

/**
 * The names of the signed-in person's projects, newest change first, for the
 * editor's project menu. Drafts agents work in, and clips they suggested,
 * which the Clips tab of their project lists, are left out.
 */
const list = query({
  args: {},
  handler: async ctx => {
    const owner = await requireUser(ctx);
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_owner_name', q => q.eq('owner', owner))
      .collect();
    return projects
      .filter(project => !project.draftOf && !project.clipOf)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(project => project.name);
  },
});

/** Starts an empty project for the signed-in person, and returns its name. */
const create = mutation({
  args: {name: v.string()},
  handler: async (ctx, {name}) =>
    createProject(ctx, await requireUser(ctx), name),
});

const vSizeArgs = {name: v.string(), width: v.number(), height: v.number()};

/** Saves the video's size with the signed-in person's project. */
const setSize = mutation({
  args: vSizeArgs,
  handler: async (ctx, {name, width, height}) =>
    setProjectSize(ctx, await requireUser(ctx), name, {width, height}),
});

const head = query({
  args: vProjectArgs,
  handler: async (ctx, {name}) => {
    const project = await findProject(ctx, await requireUser(ctx), name);
    if (!project) return null;
    return {
      rev: project.rev ?? 0,
      ...(project.size ? {size: project.size} : {}),
    };
  },
});

export const projectsApi = {load, head, apply, list, create, setSize};

/** `setSize` for a user that an agent acts for. */
export const setSizeForUser = internalMutation({
  args: {userId: v.id('users'), ...vSizeArgs},
  handler: (ctx, {userId, name, width, height}) =>
    setProjectSize(ctx, userId, name, {width, height}),
});

/** `create` for a user that an agent acts for, optionally copying a project. */
export const createForUser = internalMutation({
  args: {
    userId: v.id('users'),
    name: v.string(),
    from: v.optional(v.string()),
  },
  handler: (ctx, {userId, name, from}) =>
    createProject(ctx, userId, name, from),
});

/** `load` for a user that an agent acts for. */
export const loadForUser = internalQuery({
  args: {userId: v.id('users'), ...vProjectArgs},
  handler: (ctx, {userId, name}) => loadProject(ctx, userId, name),
});

/** The names of a user's projects, newest change first, for agents. */
export const listForUser = internalQuery({
  args: {userId: v.id('users')},
  handler: async (ctx, {userId}) => {
    const projects = await ctx.db
      .query('projects')
      .withIndex('by_owner_name', q => q.eq('owner', userId))
      .collect();
    return projects
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map(project => ({name: project.name, updatedAt: project.updatedAt}));
  },
});

export const moveDocuments = internalMutation({
  args: {cursor: v.union(v.string(), v.null())},
  handler: async (ctx, {cursor}) => {
    const page = await ctx.db
      .query('projects')
      .paginate({cursor, numItems: MOVE_BATCH});
    for (const project of page.page) await moveDocument(ctx, project);
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.model.projects.moveDocuments, {
        cursor: page.continueCursor,
      });
    }
  },
});
