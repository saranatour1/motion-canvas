import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { setup, signIn } from './test.setup';

describe('migrations', () => {
  test('old rows move to the new tables and lose their copied times', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const invites = { admin: 'a1', member: 'm1', viewer: 'v1' };
    const { org, skill } = await t.run(async ctx => {
      const org = await ctx.db.insert('organizations', {
        name: 'Studio',
        invites,
        createdAt: 1,
      });
      await ctx.db.insert('orgMembers', {
        org,
        user: alice.userId,
        role: 'owner',
        joinedAt: 1,
      });
      const skill = await ctx.db.insert('skills', {
        owner: alice.userId,
        name: 'shorts',
        updatedAt: 2,
        versions: [2, 1].map(version => ({
          version,
          description: 'Shorts',
          body: `Take ${version}`,
          change: 'Edit',
          by: 'agent',
          at: version,
        })),
      });
      await ctx.db.insert('jobs', {
        owner: alice.userId,
        project: 'demo',
        kind: 'frame',
        status: 'done',
        updatedAt: 1,
      });
      return { org, skill };
    });

    await t.mutation(internal.migrations.orgInvites, {});
    await t.mutation(internal.migrations.orgMemberTimes, {});
    await t.mutation(internal.migrations.skillVersions, {});
    await t.mutation(internal.migrations.oldFrameJobs, {});

    const after = await t.run(async ctx => ({
      org: await ctx.db.get('organizations', org),
      member: (await ctx.db.query('orgMembers').collect())[0],
      skill: await ctx.db.get('skills', skill),
      versions: await ctx.db.query('skillVersions').collect(),
      jobs: await ctx.db.query('jobs').collect(),
    }));
    expect(after.org).not.toHaveProperty('invites');
    expect(after.org).not.toHaveProperty('createdAt');
    expect(after.member).not.toHaveProperty('joinedAt');
    expect(after.skill).not.toHaveProperty('versions');
    expect(after.versions.map(row => row.body)).toEqual(['Take 1', 'Take 2']);
    expect(after.jobs).toEqual([]);

    const seen = await alice.as.query(api.api.orgs.get, { org });
    expect(seen?.invites).toEqual(invites);
    const bob = await signIn(t, 'Bob');
    expect(await bob.as.mutation(api.api.orgs.join, { code: 'm1' })).toBe(org);
    const [listed] = await alice.as.query(api.api.skills.list, {});
    expect(listed.versions.map(version => version.version)).toEqual([2, 1]);
  });
});

describe('project items migration', () => {
  test('moves a project saved as snapshots to item rows', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const item = (id: string) => ({ id, type: 'rect', scene: 'example' });
    await t.run(async ctx => {
      const project = await ctx.db.insert('projects', {
        owner: alice.userId,
        name: 'old',
        rev: 3,
        snapshotRev: 3,
        updatedAt: 1,
      });
      await ctx.db.insert('snapshots', {
        project,
        rev: 3,
        part: 0,
        items: [item('a'), item('b')],
      });
    });
    await t.mutation(internal.migrations.projectItems, {});
    const rows = await t.run(ctx =>
      ctx.db.query('items').withIndex('by_project_order').collect(),
    );
    expect(rows.map(row => row.key)).toEqual(['a', 'b']);
    const stored = await alice.as.query(api.api.projects.load, { name: 'old' });
    expect(stored?.rev).toBe(3);
    expect(stored?.document.items).toEqual([item('a'), item('b')]);
  });
});
