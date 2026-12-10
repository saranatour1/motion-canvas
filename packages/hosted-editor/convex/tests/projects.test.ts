import {describe, expect, test} from 'vite-plus/test';
import {api} from '../_generated/api';
import {setup, signIn} from './test.setup';

describe('projects', () => {
  test('saves and loads a project for its owner only', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    const document = JSON.stringify({schemaVersion: 1, items: []});

    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      null,
    );
    await alice.as.mutation(api.api.projects.save, {name: 'demo', document});
    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      document,
    );
    // Bob has his own project of the same name.
    expect(await bob.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      null,
    );
  });

  test('saves over the earlier copy', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.projects.save, {
      name: 'demo',
      document: 'first',
    });
    await alice.as.mutation(api.api.projects.save, {
      name: 'demo',
      document: 'second',
    });
    expect(await alice.as.query(api.api.projects.load, {name: 'demo'})).toBe(
      'second',
    );
    const rows = await t.run(ctx => ctx.db.query('projects').collect());
    expect(rows).toHaveLength(1);
  });

  test('refuses anyone signed out', async () => {
    const t = setup();
    await expect(
      t.query(api.api.projects.load, {name: 'demo'}),
    ).rejects.toThrow('Sign in first.');
    await expect(
      t.mutation(api.api.projects.save, {name: 'demo', document: '{}'}),
    ).rejects.toThrow('Sign in first.');
  });

  test('refuses a project that is too large', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await expect(
      alice.as.mutation(api.api.projects.save, {
        name: 'demo',
        document: 'x'.repeat(900_001),
      }),
    ).rejects.toThrow('too large');
  });
});
