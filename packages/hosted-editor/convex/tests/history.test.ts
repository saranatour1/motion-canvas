import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { documentOf } from '../lib/projects';
import { takeSnapshot } from '../lib/snapshots';
import { setup, signIn } from './test.setup';

const put = (id: string, values: Record<string, unknown> = {}) => ({
  op: 'put' as const,
  item: { id, type: 'rect', name: id, scene: 'example', values },
  index: 0,
});

async function itemsOf(
  t: ReturnType<typeof setup>,
  userId: string,
  name: string,
) {
  const stored = await t.query(internal.model.projects.loadForUser, {
    userId: userId as never,
    name,
  });
  return (stored?.document.items ?? []) as { id: string; values: object }[];
}

async function dropDetails(t: ReturnType<typeof setup>, rev: number) {
  await t.run(async ctx => {
    for (const row of await ctx.db.query('changes').collect()) {
      if (row.rev !== rev || !row.detailsId || row.checkpoint) continue;
      const project = await ctx.db.get('projects', row.project);
      const { items } = await documentOf(ctx, project);
      await ctx.db.delete('changeDetails', row.detailsId);
      await ctx.db.patch('changes', row._id, { detailsId: undefined });
      if (project) await takeSnapshot(ctx, project, rev, items);
    }
  });
}

describe('history', () => {
  test('goes back to a checkpoint from its snapshot, past a change not kept', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('a')],
    });
    await t.mutation(internal.model.history.checkpointForUser, {
      userId: alice.userId,
      project: 'demo',
      name: 'start',
    });
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('b'), put('a', { width: 5 })],
    });
    await dropDetails(t, 2);
    await expect(
      alice.as.mutation(api.api.history.restore, { project: 'demo', rev: 1 }),
    ).resolves.toEqual({ rev: 3 });
    const items = await itemsOf(t, alice.userId, 'demo');
    expect(items.map(item => item.id)).toEqual(['a']);
    expect(items[0].values).toEqual({});

    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('c')],
    });
    await expect(
      t.mutation(internal.model.history.restoreForUser, {
        userId: alice.userId,
        project: 'demo',
        checkpoint: 'start',
      }),
    ).resolves.toEqual({ rev: 5 });
    expect(
      (await itemsOf(t, alice.userId, 'demo')).map(item => item.id),
    ).toEqual(['a']);
  });

  test('refuses to read too much history at once, with what to do', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const text = 'x'.repeat(380_000);
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('a')],
    });
    for (let n = 0; n < 18; n++) {
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [put('a', { text: `${n}${text}` })],
      });
    }
    await expect(
      alice.as.mutation(api.api.history.restore, { project: 'demo', rev: 1 }),
    ).rejects.toThrow('too large to go back over at once');
  });

  test('merges a draft whose change was too large to keep', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('a'), put('b')],
    });
    const { project: draft } = await t.mutation(
      internal.model.history.draftForUser,
      { userId: alice.userId, project: 'demo', draft: 'try' },
    );
    await alice.as.mutation(api.api.projects.apply, {
      name: draft,
      operations: [put('a', { width: 9 }), { op: 'remove', id: 'b' }],
    });
    await dropDetails(t, 1);
    await alice.as.mutation(api.api.projects.apply, {
      name: 'demo',
      operations: [put('c')],
    });
    const merged = await t.mutation(internal.model.history.mergeDraftForUser, {
      userId: alice.userId,
      draft,
    });
    expect(merged).toMatchObject({ project: 'demo', conflicts: [] });
    const items = await itemsOf(t, alice.userId, 'demo');
    expect(items.map(item => item.id)).toEqual(['a', 'c']);
    expect(items[0].values).toEqual({ width: 9 });
  });
});
