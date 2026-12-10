import {defineSchema, defineTable} from 'convex/server';
import {v} from 'convex/values';
import {vProjectDocument} from './lib/projects';

// Sign-in keeps its sessions, accounts and passkeys in its own components;
// these are the app's tables. Media files are in R2, and `media` records
// who uploaded which.
export default defineSchema({
  users: defineTable({
    // Shown in the editor. From GitHub for GitHub accounts.
    name: v.optional(v.string()),
    // The avatar URL.
    image: v.optional(v.string()),
    // GitHub's numeric user id, which stays the same when the login changes.
    githubId: v.optional(v.string()),
    githubLogin: v.optional(v.string()),
  }),

  projects: defineTable({
    owner: v.id('users'),
    // The project's name, which the editor keys its saves by.
    name: v.string(),
    // The project document, read by the editor's `parseProjectDocument`.
    // Changes arrive as item operations (`model/projects.ts`), so the
    // browser, Convex functions and agents can all edit it. Projects saved
    // before operations hold it as JSON text until their next change.
    document: v.union(v.string(), vProjectDocument),
    // Goes up with every change, so an open editor can tell a change made
    // elsewhere from its own. Missing on projects saved before it existed.
    rev: v.optional(v.number()),
    updatedAt: v.number(),
  }).index('by_owner_name', ['owner', 'name']),

  media: defineTable({
    owner: v.id('users'),
    // The SHA-256 hash of the file, which is its name in R2.
    hash: v.string(),
    // The file's name when it was uploaded, shown in the media library.
    name: v.optional(v.string()),
    type: v.string(),
    size: v.number(),
    // Set once the Worker has stored the file and checked its hash.
    confirmedAt: v.optional(v.number()),
  })
    .index('by_owner_hash', ['owner', 'hash'])
    .index('by_owner', ['owner']),
});
