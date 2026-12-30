import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { vPackedSound } from './lib/sound';
import { vPackedTranscript } from './lib/transcript';
import { vProjectDocument } from './lib/projects';
import { vBefore, vVia } from './lib/changes';
import { vPoster, vSuggestion, vVersion } from './lib/clips';
import { vLog } from './lib/log';
import { vSkillFields, vSkillVersion } from './lib/skills';
import { vRole } from './lib/access';
import { vInviteRole, vOrgRole } from './lib/permissions';

// Sign-in keeps its sessions, accounts and passkeys in its own components;
// these are the app's tables. Media files are in R2, and `media` records
// who uploaded which. `jobs` tracks long work, such as transcriptions and
// queued batches of edits. `changes` is each project's recent history.
const vJobStatus = v.union(
  v.literal('running'),
  v.literal('done'),
  v.literal('failed'),
);

export default defineSchema({
  users: defineTable({
    // Shown in the editor. From GitHub for GitHub accounts.
    name: v.optional(v.string()),
    // The avatar URL.
    image: v.optional(v.string()),
    // GitHub's numeric user id, which stays the same when the login changes.
    githubId: v.optional(v.string()),
    githubLogin: v.optional(v.string()),
    uploadedBytes: v.optional(v.number()),
  }),

  projects: defineTable({
    owner: v.id('users'),
    // The project's name, which the editor keys its saves by.
    name: v.string(),
    // The project's items are its latest snapshot, at `snapshotRev`, with
    // the changes after it applied. Changes arrive as item operations
    // (`model/projects.ts`).
    snapshotRev: v.optional(v.number()),
    // Goes up with every change, so an open editor can tell a change made
    // elsewhere from its own. Missing on projects saved before it existed.
    rev: v.optional(v.number()),
    updatedAt: v.number(),
    // The video's size, in pixels, which the editor and agents both use.
    // Missing until someone picks one, when the project's own size is used.
    size: v.optional(v.object({ width: v.number(), height: v.number() })),
    // A draft: a copy of this project an agent works on, then merges back
    // or discards. `baseRev` is the project's revision when it was copied.
    draftOf: v.optional(v.id('projects')),
    baseRev: v.optional(v.number()),
    // A project kept under this one: a clip an agent suggested, which the
    // person approves, rejects or edits (`suggestion`), or a version the
    // person made (`version`). `baseRev` is the parent's revision when it
    // was copied.
    clipOf: v.optional(v.id('projects')),
    suggestion: v.optional(vSuggestion),
    version: v.optional(vVersion),
    // The first video or picture in it, for its tile in the media library.
    poster: v.optional(vPoster),
    // When the person moved it to Recently deleted. It is removed for good
    // 30 days later, unless they restore it.
    deletedAt: v.optional(v.number()),
    session: v.optional(v.object({ edit: v.string(), view: v.string() })),
    org: v.optional(v.id('organizations')),
  })
    .index('by_org', ['org', 'deletedAt', 'updatedAt'])
    .index('by_owner_name', ['owner', 'name'])
    .index('by_edit_link', ['session.edit'])
    .index('by_view_link', ['session.view'])
    .index('by_owner_listed', [
      'owner',
      'deletedAt',
      'clipOf',
      'draftOf',
      'updatedAt',
    ])
    .index('by_clip_of', ['clipOf'])
    .index('by_deleted', ['deletedAt']),

  // What each change did to a project, so agents can see what changed since a
  // revision, and a project can go back to a checkpoint. A row with no
  // operations marks a checkpoint at `rev`. Only recent changes are kept.
  changes: defineTable({
    project: v.id('projects'),
    rev: v.number(),
    // Who made it: `editor`, or the agent that did.
    by: v.string(),
    // For an agent's change, the AI app it came through and the tool.
    via: v.optional(vVia),
    // The ids of the items it touched, for the activity log and the feed.
    items: v.optional(v.array(v.string())),
    // The item operations, and the items they replaced, in `changeDetails`,
    // so the activity log doesn't read them. Left out when they don't fit in
    // a row, and the change can't be undone.
    detailsId: v.optional(v.id('changeDetails')),
    checkpoint: v.optional(v.string()),
    person: v.optional(v.id('users')),
    at: v.optional(v.number()),
  })
    .index('by_project_rev', ['project', 'rev'])
    .index('by_project_checkpoint', ['project', 'checkpoint']),

  // `item` is missing for an item that didn't exist, so going back removes it.
  changeDetails: defineTable({
    operations: v.array(v.any()),
    before: vBefore,
    document: v.optional(vProjectDocument),
  }),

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
    // A large file being uploaded in parts (`model/uploads.ts`): R2's id for
    // the multipart upload, the workflow that finishes it, and where it is.
    // Kept while it failed, with why, so the editor can say so.
    upload: v.optional(
      v.object({
        id: v.string(),
        workflowId: v.string(),
        state: v.union(
          v.literal('uploading'),
          v.literal('finishing'),
          v.literal('failed'),
        ),
        error: v.optional(v.string()),
      }),
    ),
    // What the editor heard in a video or audio file: its tempo, beats,
    // onsets and loudness, in seconds of the file, in `sounds`. Agents time
    // animations to it. Missing until an editor has listened to the file.
    soundId: v.optional(v.id('sounds')),
    transcriptId: v.optional(v.id('transcripts')),
  })
    .index('by_owner_hash', ['owner', 'hash'])
    .index('by_owner_confirmed', ['owner', 'confirmedAt']),

  snapshots: defineTable({
    project: v.id('projects'),
    rev: v.number(),
    part: v.number(),
    items: v.array(v.any()),
  }).index('by_project_rev_part', ['project', 'rev', 'part']),

  sounds: defineTable({ packed: vPackedSound }),

  transcripts: defineTable({ packed: vPackedTranscript }),

  // Work that takes longer than a mutation: transcribing a video, or a batch
  // of edits waiting for the batch worker. A job ends `done`, with its
  // result, or `failed`, with an error a person or agent can act on.
  jobs: defineTable({
    owner: v.id('users'),
    project: v.string(),
    kind: v.union(
      v.literal('transcribe'),
      v.literal('batch'),
      v.literal('shard'),
      v.literal('frame'),
      v.literal('export'),
    ),
    status: vJobStatus,
    // The item the job works from, such as the video to transcribe.
    item: v.optional(v.string()),
    // A batch's actions, applied together as one change, and who sent it.
    actions: v.optional(v.array(v.object({ name: v.string(), args: v.any() }))),
    by: v.optional(v.string()),
    // When a batch was queued, in commit order, for the batch worker.
    queuedAt: v.optional(v.commitTs()),
    // The project's revision after a batch.
    rev: v.optional(v.number()),
    // A share of a bigger job that a coordinating agent split up for others
    // to claim: its task, the part of the project it may change, who has it,
    // and what they reported. `running` until it's finished.
    shard: v.optional(
      v.object({
        group: v.string(),
        name: v.string(),
        task: v.string(),
        scene: v.optional(v.string()),
        items: v.optional(v.array(v.string())),
        from: v.optional(v.number()),
        to: v.optional(v.number()),
        claimedBy: v.optional(v.string()),
        claimedAt: v.optional(v.number()),
        result: v.optional(v.string()),
      }),
    ),
    // The shard a batch works for, which limits what it may change.
    inShard: v.optional(v.union(v.id('jobs'), v.id('shards'))),
    // A frame an agent asked to see, drawn by an open editor: which one,
    // how wide, and the picture as a data URL until the agent has read it.
    still: v.optional(
      v.object({
        scene: v.optional(v.string()),
        frame: v.number(),
        width: v.number(),
        item: v.optional(v.string()),
        image: v.optional(v.string()),
        note: v.optional(v.string()),
      }),
    ),
    render: v.optional(
      v.object({
        token: v.string(),
        scale: v.number(),
        claimedAt: v.optional(v.number()),
        progress: v.optional(v.number()),
        hash: v.optional(v.string()),
        src: v.optional(v.string()),
        session: v.optional(v.string()),
      }),
    ),
    // Which AI app sent a batch, for the change it makes.
    via: v.optional(vVia),
    // A batch only applies while its project is still at this revision.
    expectedRev: v.optional(v.number()),
    language: v.optional(v.string()),
    // The captions item the job wrote, once it is done.
    captions: v.optional(v.string()),
    error: v.optional(v.string()),
    // What the AI Gateway charged, in US dollars.
    cost: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index('by_queue', ['queuedAt'])
    .index('by_owner_project_kind', ['owner', 'project', 'kind'])
    .index('by_owner_kind_status', ['owner', 'kind', 'status'])
    .index('by_status_updated', ['status', 'updatedAt']),
  exports: defineTable({
    owner: v.id('users'),
    project: v.string(),
    status: vJobStatus,
    token: v.string(),
    scale: v.number(),
    claimedAt: v.optional(v.number()),
    progress: v.optional(v.number()),
    hash: v.optional(v.string()),
    src: v.optional(v.string()),
    session: v.optional(v.string()),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index('by_owner_status', ['owner', 'status'])
    .index('by_status_updated', ['status', 'updatedAt']),

  shards: defineTable({
    owner: v.id('users'),
    project: v.string(),
    group: v.string(),
    name: v.string(),
    task: v.string(),
    scene: v.optional(v.string()),
    items: v.optional(v.array(v.string())),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    status: vJobStatus,
    claimedBy: v.optional(v.string()),
    claimedAt: v.optional(v.number()),
    result: v.optional(v.string()),
    rev: v.optional(v.number()),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index('by_owner_project_group', ['owner', 'project', 'group'])
    .index('by_status_updated', ['status', 'updatedAt']),

  frames: defineTable({
    owner: v.id('users'),
    project: v.string(),
    scene: v.optional(v.string()),
    item: v.optional(v.string()),
    frame: v.number(),
    width: v.number(),
    status: vJobStatus,
    image: v.optional(v.id('_storage')),
    note: v.optional(v.string()),
    error: v.optional(v.string()),
  }).index('by_owner_status', ['owner', 'status']),

  members: defineTable({
    project: v.id('projects'),
    user: v.id('users'),
    role: vRole,
    joinedAt: v.optional(v.number()),
  })
    .index('by_project_user', ['project', 'user'])
    .index('by_user', ['user']),

  presence: defineTable({
    project: v.id('projects'),
    user: v.id('users'),
    at: v.number(),
    view: v.string(),
    scene: v.optional(v.string()),
    item: v.optional(v.string()),
  }).index('by_project_user', ['project', 'user']),

  organizations: defineTable({
    name: v.string(),
    invites: v.optional(
      v.object({
        admin: v.string(),
        member: v.string(),
        viewer: v.string(),
      }),
    ),
    createdAt: v.optional(v.number()),
  })
    .index('by_admin_invite', ['invites.admin'])
    .index('by_member_invite', ['invites.member'])
    .index('by_viewer_invite', ['invites.viewer']),

  orgInvites: defineTable({
    org: v.id('organizations'),
    role: vInviteRole,
    code: v.string(),
  })
    .index('by_code', ['code'])
    .index('by_org', ['org']),

  orgMembers: defineTable({
    org: v.id('organizations'),
    user: v.id('users'),
    role: vOrgRole,
    joinedAt: v.optional(v.number()),
  })
    .index('by_org_user', ['org', 'user'])
    .index('by_user', ['user']),

  cursors: defineTable({
    project: v.id('projects'),
    user: v.id('users'),
    x: v.number(),
    y: v.number(),
    item: v.optional(v.string()),
    at: v.number(),
  }).index('by_project_user', ['project', 'user']),

  logs: defineTable(vLog)
    .index('by_at', ['at'])
    .index('by_user_project_at', ['user', 'project', 'at']),

  // A person's playbooks for kinds of video, which agents read before they
  // start and rewrite as they learn (`lib/skills.ts`). `versions` is newest
  // first; the first is the skill as it is now.
  skills: defineTable({
    owner: v.id('users'),
    name: v.string(),
    versions: v.optional(v.array(vSkillVersion)),
    updatedAt: v.number(),
  }).index('by_owner_name', ['owner', 'name']),

  skillVersions: defineTable({ skill: v.id('skills'), ...vSkillFields }).index(
    'by_skill_version',
    ['skill', 'version'],
  ),
});
