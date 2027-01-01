import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import { vPackedSound } from '@motion-canvas/shared/sound';
import { vPackedTranscript } from './lib/transcript';
import { vProjectDocument } from './lib/projects';
import { vBefore, vVia } from './lib/changes';
import { vPoster, vSuggestion, vVersion } from './lib/clips';
import { vLog } from './lib/log';
import { vSkillFields, vSkillVersion } from './lib/skills';
import { vRole } from './lib/access';
import { vInviteRole, vOrgRole } from '@motion-canvas/shared/permissions';

const vJobStatus = v.union(
  v.literal('running'),
  v.literal('done'),
  v.literal('failed'),
);

export default defineSchema({
  users: defineTable({
    name: v.optional(v.string()),
    image: v.optional(v.string()),
    githubId: v.optional(v.string()),
    githubLogin: v.optional(v.string()),
    uploadedBytes: v.optional(v.number()),
    passkeys: v.optional(v.number()),
  }),

  confirmedSessions: defineTable({
    session: v.string(),
    user: v.id('users'),
  })
    .index('by_session', ['session'])
    .index('by_user', ['user']),

  projects: defineTable({
    owner: v.id('users'),
    name: v.string(),
    snapshotRev: v.optional(v.number()),
    rev: v.optional(v.number()),
    updatedAt: v.number(),
    size: v.optional(v.object({ width: v.number(), height: v.number() })),
    draftOf: v.optional(v.id('projects')),
    baseRev: v.optional(v.number()),
    clipOf: v.optional(v.id('projects')),
    suggestion: v.optional(vSuggestion),
    version: v.optional(vVersion),
    poster: v.optional(vPoster),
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

  changes: defineTable({
    project: v.id('projects'),
    rev: v.number(),
    by: v.string(),
    via: v.optional(vVia),
    items: v.optional(v.array(v.string())),
    detailsId: v.optional(v.id('changeDetails')),
    checkpoint: v.optional(v.string()),
    file: v.optional(v.id('_storage')),
    person: v.optional(v.id('users')),
    at: v.optional(v.number()),
  })
    .index('by_project_rev', ['project', 'rev'])
    .index('by_project_checkpoint', ['project', 'checkpoint']),

  changeDetails: defineTable({
    operations: v.array(v.any()),
    before: vBefore,
    document: v.optional(vProjectDocument),
  }),

  media: defineTable({
    owner: v.id('users'),
    hash: v.string(),
    name: v.optional(v.string()),
    type: v.string(),
    size: v.number(),
    key: v.optional(v.string()),
    confirmedAt: v.optional(v.number()),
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
    soundId: v.optional(v.id('sounds')),
    transcriptId: v.optional(v.id('transcripts')),
  })
    .index('by_owner_hash', ['owner', 'hash'])
    .index('by_owner_confirmed', ['owner', 'confirmedAt']),

  items: defineTable({
    project: v.id('projects'),
    key: v.string(),
    order: v.number(),
    item: v.any(),
  }).index('by_project_order', ['project', 'order']),

  snapshots: defineTable({
    project: v.id('projects'),
    rev: v.number(),
    part: v.number(),
    items: v.array(v.any()),
  }).index('by_project_rev_part', ['project', 'rev', 'part']),

  sounds: defineTable({ packed: vPackedSound }),

  transcripts: defineTable({ packed: vPackedTranscript }),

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
    item: v.optional(v.string()),
    actions: v.optional(v.array(v.object({ name: v.string(), args: v.any() }))),
    by: v.optional(v.string()),
    queuedAt: v.optional(v.commitTs()),
    rev: v.optional(v.number()),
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
    inShard: v.optional(v.union(v.id('jobs'), v.id('shards'))),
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
    via: v.optional(vVia),
    expectedRev: v.optional(v.number()),
    language: v.optional(v.string()),
    captions: v.optional(v.string()),
    error: v.optional(v.string()),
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
