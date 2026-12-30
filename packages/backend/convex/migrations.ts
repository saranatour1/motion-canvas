import { Migrations } from '@convex-dev/migrations';
import { components, internal } from './_generated/api';
import type { DataModel } from './_generated/dataModel';
import { moveToItems } from './lib/projects';
import { inlineValues } from './model/inlineFiles';
import { writeInvites } from './model/orgs';
import { moveVersions } from './model/skills';

export const migrations = new Migrations<DataModel>(components.migrations);

export const orgInvites = migrations.define({
  table: 'organizations',
  migrateOne: async (ctx, org) => {
    if (org.invites) await writeInvites(ctx, org._id, org.invites);
    return { invites: undefined, createdAt: undefined };
  },
});

export const orgMemberTimes = migrations.define({
  table: 'orgMembers',
  migrateOne: () => ({ joinedAt: undefined }),
});

export const memberTimes = migrations.define({
  table: 'members',
  migrateOne: () => ({ joinedAt: undefined }),
});

export const changeTimes = migrations.define({
  table: 'changes',
  migrateOne: () => ({ at: undefined }),
});

export const projectTimes = migrations.define({
  table: 'projects',
  migrateOne: (_ctx, { suggestion, version }) => {
    if (suggestion?.at === undefined && version?.at === undefined) return;
    const { at: _suggested, ...clip } = suggestion ?? {};
    const { at: _versioned, ...kept } = version ?? {};
    return {
      ...(suggestion ? { suggestion: clip as typeof suggestion } : {}),
      ...(version ? { version: kept as typeof version } : {}),
    };
  },
});

export const skillVersions = migrations.define({
  table: 'skills',
  migrateOne: moveVersions,
});

export const oldFrameJobs = migrations.define({
  table: 'jobs',
  migrateOne: async (ctx, job) => {
    if (job.kind === 'frame') await ctx.db.delete('jobs', job._id);
  },
});

export const projectItems = migrations.define({
  table: 'projects',
  migrateOne: async (ctx, project) => {
    await moveToItems(ctx, project);
  },
});

export const inlineFiles = migrations.define({
  table: 'items',
  migrateOne: async (ctx, row) => {
    if (inlineValues(row.item).length === 0) return;
    await ctx.scheduler.runAfter(0, internal.model.inlineFiles.convert, {
      row: row._id,
    });
  },
});

export const run = migrations.runner();

export const runAll = migrations.runner([
  internal.migrations.orgInvites,
  internal.migrations.orgMemberTimes,
  internal.migrations.memberTimes,
  internal.migrations.changeTimes,
  internal.migrations.projectTimes,
  internal.migrations.skillVersions,
  internal.migrations.oldFrameJobs,
  internal.migrations.projectItems,
  internal.migrations.inlineFiles,
]);
