import {v} from 'convex/values';
import type {Id} from '../_generated/dataModel';
import {
  internalMutation,
  internalQuery,
  mutation,
  type MutationCtx,
  query,
  type QueryCtx,
} from '../_generated/server';
import {requireUser} from '../lib/access';
import {applyToDocument, readDocument, vItemOperation} from '../lib/projects';

// Each function is written once for a given user, then wrapped twice: for the
// editor, as the signed-in person, and for agents, which come with a verified
// user id instead of a session.

function findProject(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  return ctx.db
    .query('projects')
    .withIndex('by_owner_name', q => q.eq('owner', owner).eq('name', name))
    .unique();
}

async function loadFor(ctx: QueryCtx, owner: Id<'users'>, name: string) {
  const project = await findProject(ctx, owner, name);
  if (!project) return null;
  return {document: readDocument(project.document), rev: project.rev ?? 0};
}

async function applyFor(
  ctx: MutationCtx,
  owner: Id<'users'>,
  name: string,
  operations: Parameters<typeof applyToDocument>[1],
) {
  const project = await findProject(ctx, owner, name);
  const document = applyToDocument(readDocument(project?.document), operations);
  const rev = (project?.rev ?? 0) + 1;
  const updatedAt = Date.now();
  if (project) {
    await ctx.db.patch(project._id, {document, rev, updatedAt});
  } else {
    await ctx.db.insert('projects', {owner, name, document, rev, updatedAt});
  }
  return {rev};
}

const vProjectArgs = {name: v.string()};
const vApplyArgs = {name: v.string(), operations: v.array(vItemOperation)};

/** The signed-in person's project and its revision, or `null`. */
const load = query({
  args: vProjectArgs,
  handler: async (ctx, {name}) => loadFor(ctx, await requireUser(ctx), name),
});

/**
 * Applies item operations to the signed-in person's project, making it when
 * it doesn't exist yet, and returns the new revision.
 */
const apply = mutation({
  args: vApplyArgs,
  handler: async (ctx, {name, operations}) =>
    applyFor(ctx, await requireUser(ctx), name, operations),
});

export const projectsApi = {load, apply};

/** `load` for a user that an agent acts for. */
export const loadForUser = internalQuery({
  args: {userId: v.id('users'), ...vProjectArgs},
  handler: (ctx, {userId, name}) => loadFor(ctx, userId, name),
});

/** `apply` for a user that an agent acts for. */
export const applyForUser = internalMutation({
  args: {userId: v.id('users'), ...vApplyArgs},
  handler: (ctx, {userId, name, operations}) =>
    applyFor(ctx, userId, name, operations),
});
