import {defineSchema, defineTable} from 'convex/server';
import {v} from 'convex/values';

// The editor's saved projects. Media files live in R2, not here.
export default defineSchema({
  projects: defineTable({
    // The project's name, which the editor keys its saves by.
    name: v.string(),
    // The project document as JSON, read by the editor's
    // `parseProjectDocument`. Kept as text so the editor alone decides its
    // shape, and old versions keep loading.
    document: v.string(),
    updatedAt: v.number(),
  }).index('by_name', ['name']),
});
