import {ConvexError, v} from 'convex/values';
import {mutationGeneric, queryGeneric} from 'convex/server';

// The functions are declared with the generic builders, so the repository
// builds without the code `convex dev` generates for a deployment.

// Convex documents hold at most 1 MiB; this leaves room for the other fields.
const MAX_DOCUMENT_LENGTH = 900_000;

/** The saved project document, as JSON, or `null` if there is none. */
export const load = queryGeneric({
  args: {name: v.string()},
  handler: async (ctx, {name}) => {
    const project = await ctx.db
      .query('projects')
      .withIndex('by_name', q => q.eq('name', name))
      .unique();
    return (project?.document as string | undefined) ?? null;
  },
});

/** Saves the project document, as JSON, over the one saved before. */
export const save = mutationGeneric({
  args: {name: v.string(), document: v.string()},
  handler: async (ctx, {name, document}) => {
    if (document.length > MAX_DOCUMENT_LENGTH) {
      throw new ConvexError('The project is too large to save.');
    }
    const project = await ctx.db
      .query('projects')
      .withIndex('by_name', q => q.eq('name', name))
      .unique();
    const updatedAt = Date.now();
    if (project) {
      await ctx.db.patch(project._id, {document, updatedAt});
    } else {
      await ctx.db.insert('projects', {name, document, updatedAt});
    }
  },
});
