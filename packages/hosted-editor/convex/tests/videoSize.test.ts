import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { setup, signIn } from './test.setup';

describe('video size', () => {
  test('is saved with the project, made even and kept in range', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    // A project that doesn't exist yet is made.
    expect(
      await alice.as.mutation(api.api.projects.setSize, {
        name: 'demo',
        width: 1081,
        height: 1920,
      }),
    ).toEqual({ width: 1082, height: 1920 });
    expect(
      (await alice.as.query(api.api.projects.load, { name: 'demo' }))?.size,
    ).toEqual({ width: 1082, height: 1920 });

    await alice.as.mutation(api.api.projects.setSize, {
      name: 'demo',
      width: 2,
      height: 100_000,
    });
    expect(
      (await alice.as.query(api.api.projects.load, { name: 'demo' }))?.size,
    ).toEqual({ width: 16, height: 7680 });
  });

  test('another person can’t see it', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    const bob = await signIn(t, 'Bob');
    await alice.as.mutation(api.api.projects.setSize, {
      name: 'demo',
      width: 1080,
      height: 1080,
    });
    expect(
      await bob.as.query(api.api.projects.load, { name: 'demo' }),
    ).toBeNull();
  });
});
