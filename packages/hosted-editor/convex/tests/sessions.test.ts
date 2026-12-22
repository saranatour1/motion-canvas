import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { keyFor, setup, signIn, tool, type Test } from './test.setup';

const rect = (id: string) => ({
  op: 'put' as const,
  item: {
    id,
    type: 'rect',
    scene: 'example',
    name: id,
    hidden: false,
    values: {},
  },
  index: 0,
});

async function sharedProject(t: Test) {
  const alice = await signIn(t, 'Alice');
  const bob = await signIn(t, 'Bob');
  await alice.as.mutation(api.api.projects.apply, {
    name: 'Launch',
    operations: [rect('logo')],
  });
  const links = await alice.as.mutation(api.api.sessions.start, {
    project: 'Launch',
  });
  return { alice, bob, links };
}

describe('sessions', () => {
  test('someone joins with the edit link and edits in the editor', async () => {
    const t = setup();
    const { alice, bob, links } = await sharedProject(t);

    await expect(
      bob.as.query(api.api.projects.load, {
        name: `~${alice.userId}/Launch`,
      }),
    ).rejects.toThrow("aren't in a session");

    const shared = await bob.as.mutation(api.api.sessions.join, {
      code: links.edit,
    });
    expect(shared).toBe(`~${alice.userId}/Launch`);
    const loaded = await bob.as.query(api.api.projects.load, { name: shared });
    expect(loaded?.document.items.map(item => item.id)).toEqual(['logo']);

    await bob.as.mutation(api.api.projects.apply, {
      name: shared,
      operations: [rect('title')],
    });
    const own = await alice.as.query(api.api.projects.load, { name: 'Launch' });
    expect(own?.document.items).toHaveLength(2);

    const activity = await alice.as.query(api.api.history.activity, {
      project: 'Launch',
    });
    expect(activity[0]).toMatchObject({ by: 'Bob', person: 'Bob' });
    expect(activity[1].person).toBeUndefined();
    const seenByBob = await bob.as.query(api.api.history.activity, {
      project: shared,
    });
    expect(seenByBob[0].person).toBeUndefined();
    expect(seenByBob[1].person).toBe('Alice');

    const session = await alice.as.query(api.api.sessions.forProject, {
      project: 'Launch',
    });
    expect(session).toMatchObject({
      role: 'owner',
      links,
      people: [{ name: 'Bob', role: 'edit' }],
    });
    expect(
      await bob.as.query(api.api.sessions.forProject, { project: shared }),
    ).not.toHaveProperty('links');
    expect(await bob.as.query(api.api.sessions.joined, {})).toMatchObject([
      { project: shared, name: 'Launch', owner: 'Alice', role: 'edit' },
    ]);
  });

  test('the view link lets people watch but not change', async () => {
    const t = setup();
    const { alice, bob, links } = await sharedProject(t);
    const shared = await bob.as.mutation(api.api.sessions.join, {
      code: links.view,
    });
    await bob.as.query(api.api.projects.load, { name: shared });
    await expect(
      bob.as.mutation(api.api.projects.apply, {
        name: shared,
        operations: [rect('title')],
      }),
    ).rejects.toThrow('to watch');

    const key = await keyFor(t, bob.userId);
    const read = await tool(t, key, 'get_project', { project: shared });
    expect(read.structuredContent.items).toHaveLength(1);
    const edit = await tool(t, key, 'add_item', {
      project: shared,
      type: 'rect',
      scene: 'example',
      name: 'Box',
    });
    expect(edit.isError).toBe(true);

    await alice.as.mutation(api.api.sessions.setRole, {
      project: 'Launch',
      person: bob.userId,
      role: 'edit',
    });
    const allowed = await tool(t, key, 'add_item', {
      project: shared,
      type: 'rect',
      scene: 'example',
      name: 'Box',
    });
    expect(allowed.isError).toBeFalsy();
  });

  test('ending the session or new links take people out', async () => {
    const t = setup();
    const { alice, bob, links } = await sharedProject(t);
    const shared = await bob.as.mutation(api.api.sessions.join, {
      code: links.edit,
    });
    const fresh = await alice.as.mutation(api.api.sessions.newLinks, {
      project: 'Launch',
    });
    expect(fresh.edit).not.toBe(links.edit);
    const carol = await signIn(t, 'Carol');
    await expect(
      carol.as.mutation(api.api.sessions.join, { code: links.edit }),
    ).rejects.toThrow('no longer works');
    await bob.as.query(api.api.projects.load, { name: shared });

    await expect(
      bob.as.mutation(api.api.sessions.end, { project: shared }),
    ).rejects.toThrow('Only the');
    await alice.as.mutation(api.api.sessions.end, { project: 'Launch' });
    await expect(
      bob.as.query(api.api.projects.load, { name: shared }),
    ).rejects.toThrow("aren't in a session");
    const key = await keyFor(t, bob.userId);
    expect(
      (await tool(t, key, 'get_project', { project: shared })).isError,
    ).toBe(true);
    expect(
      (await tool(t, key, 'list_projects', {})).structuredContent.shared,
    ).toEqual([]);
  });

  test("someone's agents and subagents work with the owner's agents", async () => {
    const t = setup();
    const { alice, bob, links } = await sharedProject(t);
    const shared = await bob.as.mutation(api.api.sessions.join, {
      code: links.edit,
    });
    const aliceKey = await keyFor(t, alice.userId);
    const bobKey = await keyFor(t, bob.userId);

    const listed = await tool(t, bobKey, 'list_projects', {});
    expect(listed.structuredContent.shared).toMatchObject([
      { project: shared, owner: 'Alice', role: 'edit' },
    ]);

    const made = await tool(t, aliceKey, 'create_shards', {
      project: 'Launch',
      group: 'intro',
      shards: [{ name: 'logo', task: 'Bounce the logo', scene: 'example' }],
    });
    expect(made.isError).toBeFalsy();

    const claimed = await tool(t, bobKey, 'claim_shard', {
      project: shared,
      group: 'intro',
      agent: 'bob sub 1',
    });
    const shard = claimed.structuredContent.shard;
    expect(shard.name).toBe('logo');
    const animated = await tool(t, bobKey, 'animate', {
      project: shared,
      shard: shard.id,
      ids: ['logo'],
      preset: 'bounce',
      agent: 'bob sub 1',
    });
    expect(animated.isError).toBeFalsy();
    const finished = await tool(t, bobKey, 'finish_shard', {
      shard: shard.id,
      result: 'The logo bounces',
    });
    expect(finished.isError).toBeFalsy();
    const reports = await tool(t, aliceKey, 'list_shards', {
      project: 'Launch',
      group: 'intro',
    });
    expect(reports.structuredContent.shards[0]).toMatchObject({
      status: 'done',
      result: 'The logo bounces',
    });

    const draft = await tool(t, bobKey, 'create_draft', {
      project: shared,
      draft: 'idea',
    });
    expect(draft.structuredContent.project).toBe(`${shared}~idea`);
    const merged = await tool(t, bobKey, 'merge_draft', {
      draft: draft.structuredContent.project,
    });
    expect(merged.structuredContent.project).toBe(shared);

    const activity = await alice.as.query(api.api.history.activity, {
      project: 'Launch',
    });
    expect(activity.find(entry => entry.by === 'bob sub 1 (Bob)')?.person).toBe(
      'Bob',
    );
    const steps = await bob.as.query(api.api.steps.forProject, {
      project: shared,
    });
    expect(
      steps.some(step => step.tool === 'animate' && step.agent === 'bob sub 1'),
    ).toBe(true);
    const seenByAlice = await alice.as.query(api.api.steps.forProject, {
      project: 'Launch',
    });
    expect(seenByAlice).toHaveLength(steps.length);
    expect(seenByAlice.map(step => step.agent)).toContain('bob sub 1 (Bob)');
  });

  test('a project name that looks shared reaches nobody else', async () => {
    const t = setup();
    const { alice, bob } = await sharedProject(t);
    const key = await keyFor(t, bob.userId);
    for (const project of [
      `~${alice.userId}/Launch`,
      `~${alice.userId}/Nothing`,
      '~nobody/Launch',
      '~',
    ]) {
      expect((await tool(t, key, 'get_project', { project })).isError).toBe(
        true,
      );
      await expect(
        bob.as.mutation(api.api.projects.apply, {
          name: project,
          operations: [rect('x')],
        }),
      ).rejects.toThrow();
    }
    await expect(
      bob.as.mutation(api.api.sessions.start, {
        project: `~${alice.userId}/Launch`,
      }),
    ).rejects.toThrow();
  });
});

describe('sessions: versions, clips and who is here', () => {
  test('people in a session open its versions and clips', async () => {
    const t = setup();
    const { alice, bob, links } = await sharedProject(t);
    const version = await alice.as.mutation(api.api.versions.create, {
      project: 'Launch',
    });
    const shared = await bob.as.mutation(api.api.sessions.join, {
      code: links.edit,
    });

    const versions = await bob.as.query(api.api.versions.forProject, {
      project: shared,
    });
    expect(versions?.original.project).toBe(shared);
    expect(versions?.versions.map(entry => entry.project)).toEqual([
      `~${alice.userId}/${version}`,
    ]);
    const opened = await bob.as.query(api.api.projects.load, {
      name: `~${alice.userId}/${version}`,
    });
    expect(opened?.document.items).toHaveLength(1);
    const made = await bob.as.mutation(api.api.versions.create, {
      project: shared,
    });
    expect(made.startsWith(`~${alice.userId}/Launch / `)).toBe(true);

    const key = await keyFor(t, alice.userId);
    const clip = await tool(t, key, 'suggest_clip', {
      project: 'Launch',
      title: 'Teaser',
      pitch: 'The logo on its own.',
      kind: 'teaser',
      actions: [],
    });
    expect(clip.isError).toBeFalsy();
    const clips = await bob.as.query(api.api.clips.forProject, {
      project: shared,
    });
    const teaser = clips?.clips[0].project;
    expect(teaser).toBe(`~${alice.userId}/Launch / Teaser`);
    await bob.as.mutation(api.api.clips.review, {
      project: teaser!,
      status: 'approved',
    });
    const inside = await bob.as.query(api.api.clips.forProject, {
      project: teaser!,
    });
    expect(inside?.parent?.name).toBe(shared);
    expect(inside?.clip?.status).toBe('approved');
  });

  test('watchers see versions but can not make them', async () => {
    const t = setup();
    const { bob, links } = await sharedProject(t);
    const shared = await bob.as.mutation(api.api.sessions.join, {
      code: links.view,
    });
    expect(
      await bob.as.query(api.api.versions.forProject, { project: shared }),
    ).not.toBeNull();
    await expect(
      bob.as.mutation(api.api.versions.create, { project: shared }),
    ).rejects.toThrow('to watch');
  });

  test('the Share panel shows who is here and what they look at', async () => {
    const t = setup();
    const { alice, bob, links } = await sharedProject(t);
    await bob.as.mutation(api.api.sessions.join, { code: links.edit });
    const version = await alice.as.mutation(api.api.versions.create, {
      project: 'Launch',
    });
    await bob.as.mutation(api.api.sessions.here, {
      project: `~${alice.userId}/${version}`,
      scene: 'intro',
      item: 'Logo',
    });
    await alice.as.mutation(api.api.sessions.here, { project: 'Launch' });

    const seen = await alice.as.query(api.api.sessions.forProject, {
      project: 'Launch',
    });
    expect(seen?.owner.here).toMatchObject({ at: expect.any(Number) });
    expect(seen?.people[0].here).toMatchObject({
      view: 'Version 2',
      scene: 'intro',
      item: 'Logo',
    });

    await alice.as.mutation(api.api.sessions.remove, {
      project: 'Launch',
      person: bob.userId,
    });
    expect(await t.run(ctx => ctx.db.query('presence').collect())).toHaveLength(
      1,
    );
    await alice.as.mutation(api.api.sessions.end, { project: 'Launch' });
    expect(await t.run(ctx => ctx.db.query('presence').collect())).toEqual([]);
    await alice.as.mutation(api.api.sessions.here, { project: 'Launch' });
    expect(await t.run(ctx => ctx.db.query('presence').collect())).toEqual([]);
  });
});
