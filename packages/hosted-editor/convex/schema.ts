import {defineSchema, defineTable} from 'convex/server';
import {v} from 'convex/values';
import {vProjectDocument} from './lib/projects';

// Sign-in keeps its sessions, accounts and passkeys in its own components;
// these are the app's tables. Media files are in R2, and `media` records
// who uploaded which. `jobs` tracks long work, such as transcriptions.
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
    // Where it is in R2, `<owner>/<hash>`. Missing on files uploaded before
    // that, which are stored under the hash alone.
    key: v.optional(v.string()),
    // Set once the file is in R2 and its size and type are checked.
    confirmedAt: v.optional(v.number()),
  })
    .index('by_owner_hash', ['owner', 'hash'])
    .index('by_owner', ['owner']),

  // Work that takes longer than a mutation, such as transcribing a video.
  // A job runs in a scheduled action and ends `done`, with its result, or
  // `failed`, with an error a person or agent can act on.
  jobs: defineTable({
    owner: v.id('users'),
    project: v.string(),
    kind: v.literal('transcribe'),
    status: v.union(
      v.literal('running'),
      v.literal('done'),
      v.literal('failed'),
    ),
    // The item the job works from, such as the video to transcribe.
    item: v.string(),
    language: v.optional(v.string()),
    // The captions item the job wrote, once it is done.
    captions: v.optional(v.string()),
    error: v.optional(v.string()),
    // What the AI Gateway charged, in US dollars.
    cost: v.optional(v.number()),
    updatedAt: v.number(),
  }).index('by_owner', ['owner']),
});
