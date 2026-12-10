import {ConvexError, v} from 'convex/values';
import {mutation, query} from '../_generated/server';
import {requireUser} from '../lib/access';
import {MAX_PROJECT_LENGTH} from '../lib/limits';

/** The signed-in person's saved project document, as JSON, or `null`. */
const load = query({
  args: {name: v.string()},
  handler: async (ctx, {name}) => {
    const owner = await requireUser(ctx);
    const project = await ctx.db
      .query('projects')
      .withIndex('by_owner_name', q => q.eq('owner', owner).eq('name', name))
      .unique();
    return project?.document ?? null;
  },
});

/** Saves the project document, as JSON, over the one saved before. */
const save = mutation({
  args: {name: v.string(), document: v.string()},
  handler: async (ctx, {name, document}) => {
    const owner = await requireUser(ctx);
    if (document.length > MAX_PROJECT_LENGTH) {
      throw new ConvexError('The project is too large to save.');
    }
    const project = await ctx.db
      .query('projects')
      .withIndex('by_owner_name', q => q.eq('owner', owner).eq('name', name))
      .unique();
    const updatedAt = Date.now();
    if (project) {
      await ctx.db.patch(project._id, {document, updatedAt});
    } else {
      await ctx.db.insert('projects', {owner, name, document, updatedAt});
    }
  },
});

export const projectsApi = {load, save};
