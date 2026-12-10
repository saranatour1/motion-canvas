import {describe, expect, test} from 'vite-plus/test';
import {api, internal} from '../_generated/api';
import {setup, signIn} from './test.setup';

const item = (id: string, name = id) => ({
  id,
  type: 'rect',
  scene: 'example',
  name,
  values: {},
});

describe('projects', () => {
  test('applies operations to a project for its owner only', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');

    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      null,
    );
    expect(
      await alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [
          {op: 'put', item: item('a'), index: 0},
          {op: 'put', item: item('b'), index: 1},
        ],
      }),
    ).toEqual({rev: 1});
    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toEqual(
      {
        document: {schemaVersion: 1, items: [item('a'), item('b')]},
        rev: 1,
      },
    );
    // Bob has his own project of the same name.
    expect(await bob.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      null,
    );
  });

  test('changes, moves and removes items by id, keeping other changes', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const apply = (operations: any[]) =>
      alice.as.mutation(api.api.projects.apply, {name: 'demo', operations});
    await apply([
      {op: 'put', item: item('a'), index: 0},
      {op: 'put', item: item('b'), index: 1},
      {op: 'put', item: item('c'), index: 2},
    ]);
    // Two editors change different items: both changes stay.
    await apply([{op: 'put', item: item('a', 'renamed'), index: 0}]);
    await apply([
      {op: 'remove', id: 'b'},
      {op: 'put', item: item('c'), index: 0},
    ]);
    // Removing an item twice changes nothing.
    expect(await apply([{op: 'remove', id: 'b'}])).toEqual({rev: 4});
    const project = await alice.as.query(api.api.projects.load, {
      name: 'demo',
    });
    expect(project?.document.items).toEqual([item('c'), item('a', 'renamed')]);
  });

  test('reads and upgrades projects saved as JSON text', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await t.run(ctx =>
      ctx.db.insert('projects', {
        owner: alice.userId,
        name: 'old',
        document: JSON.stringify({schemaVersion: 1, items: [item('a')]}),
        updatedAt: 0,
      }),
    );
    expect(await alice.as.query(api.api.projects.load, {name: 'old'})).toEqual({
      document: {schemaVersion: 1, items: [item('a')]},
      rev: 0,
    });
    await alice.as.mutation(api.api.projects.apply, {
      name: 'old',
      operations: [{op: 'put', item: item('b'), index: 1}],
    });
    const [row] = await t.run(ctx => ctx.db.query('projects').collect());
    expect(row.document).toEqual({
      schemaVersion: 1,
      items: [item('a'), item('b')],
    });
  });

  test('agents act for a user through the internal functions', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await t.mutation(internal.model.projects.applyForUser, {
      userId: alice.userId,
      name: 'demo',
      operations: [{op: 'put', item: item('a'), index: 0}],
    });
    expect(
      (await alice.as.query(api.api.projects.load, {name: 'demo'}))?.document
        .items,
    ).toEqual([item('a')]);
    expect(
      await t.query(internal.model.projects.loadForUser, {
        userId: alice.userId,
        name: 'demo',
      }),
    ).toMatchObject({rev: 1});
  });

  test('refuses anyone signed out, items without ids and huge projects', async () => {
    const t = setup();
    await expect(
      t.query(api.api.projects.load, {name: 'demo'}),
    ).rejects.toThrow('Sign in first.');
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [{op: 'put', item: {name: 'no id'}, index: 0}],
      }),
    ).rejects.toThrow('string id');
    await expect(
      alice.as.mutation(api.api.projects.apply, {
        name: 'demo',
        operations: [
          {
            op: 'put',
            item: {...item('a'), code: 'x'.repeat(900_001)},
            index: 0,
          },
        ],
      }),
    ).rejects.toThrow('too large');
  });
});
