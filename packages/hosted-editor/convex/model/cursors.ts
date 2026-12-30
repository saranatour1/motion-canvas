import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { mutation, query, type QueryCtx } from '../_generated/server';
import { isLive, requireProject, rootOf } from '../lib/access';
import { MAX_LOOK_LENGTH, MAX_MEMBERS } from '../lib/limits';
import { findProject } from '../lib/projects';
import { personOf } from './sessions';

async function liveRoot(ctx: QueryCtx, ref: string) {
  const access = await requireProject(ctx, ref, 'view').catch(() => null);
  if (!access) return null;
  const project = await findProject(ctx, access.owner, access.name);
  const root = project && (await rootOf(ctx, project));
  return root && isLive(root) ? { access, root } : null;
}

const cursorsOf = (ctx: QueryCtx, project: Id<'projects'>) =>
  ctx.db
    .query('cursors')
    .withIndex('by_project_user', q => q.eq('project', project))
    .take(MAX_MEMBERS + 1);

const clamp = (value: number) => Math.min(Math.max(value, -1), 2);

/**
 * Moves the signed-in person's cursor over the canvas, as a share of the
 * video's width and height, with the item they have selected. Leaving `x`
 * out takes the cursor away.
 */
const move = mutation({
  args: {
    project: v.string(),
    x: v.optional(v.number()),
    y: v.optional(v.number()),
    item: v.optional(v.string()),
  },
  handler: async (ctx, { project: ref, x, y, item }) => {
    const live = await liveRoot(ctx, ref);
    if (!live) return null;
    const row = await ctx.db
      .query('cursors')
      .withIndex('by_project_user', q =>
        q.eq('project', live.root._id).eq('user', live.access.person),
      )
      .unique();
    if (x === undefined || y === undefined) {
      if (row) await ctx.db.delete('cursors', row._id);
      return null;
    }
    const fields = {
      x: clamp(x),
      y: clamp(y),
      item: item?.slice(0, MAX_LOOK_LENGTH),
      at: Date.now(),
    };
    if (row) await ctx.db.replace('cursors', row._id, { ...row, ...fields });
    else {
      await ctx.db.insert('cursors', {
        project: live.root._id,
        user: live.access.person,
        ...fields,
      });
    }
    return null;
  },
});

/** The other people's cursors on a project, with their names. */
const forProject = query({
  args: { project: v.string() },
  handler: async (ctx, { project: ref }) => {
    const live = await liveRoot(ctx, ref);
    if (!live) return [];
    const rows = await cursorsOf(ctx, live.root._id);
    return Promise.all(
      rows
        .filter(row => row.user !== live.access.person)
        .map(async row => ({
          ...(await personOf(ctx, row.user)),
          x: row.x,
          y: row.y,
          at: row.at,
          ...(row.item === undefined ? {} : { item: row.item }),
        })),
    );
  },
});

export const cursorsApi = { move, forProject };
