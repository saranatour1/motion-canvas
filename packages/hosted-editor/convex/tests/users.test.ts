import { describe, expect, test } from 'vite-plus/test';
import { api, components } from '../_generated/api';
import { temporaryUsername } from '../lib/usernames';
import { setup, signIn, type Test } from './test.setup';

/** A passkey account that hasn't picked its username yet. */
async function newPasskeyAccount(t: Test) {
  const account = await signIn(t, '');
  await t.run(async ctx => {
    await ctx.db.patch('users', account.userId, { name: undefined });
    await ctx.runMutation(components.authUsername.public.setUsername, {
      userId: account.userId,
      username: temporaryUsername(),
    });
  });
  return account;
}

describe('users', () => {
  test('me is the signed-in person, or null', async () => {
    const t = setup();
    expect(await t.query(api.api.users.me, {})).toBe(null);
    const alice = await signIn(t, 'Alice');
    expect((await alice.as.query(api.api.users.me, {}))?.name).toBe('Alice');
  });

  test('a new passkey account picks its username after signing up', async () => {
    const t = setup();
    const account = await newPasskeyAccount(t);
    const before = await account.as.query(api.api.users.me, {});
    expect(before?.needsUsername).toBe(true);
    expect(before?.name).toBeUndefined();

    expect(
      await account.as.mutation(api.api.users.setUsername, {
        username: 'sara',
      }),
    ).toEqual({ success: true });
    const after = await account.as.query(api.api.users.me, {});
    expect(after?.needsUsername).toBe(false);
    expect(after?.name).toBe('sara');
  });

  test('a username that is taken or temporary-looking is refused', async () => {
    const t = setup();
    const first = await newPasskeyAccount(t);
    await first.as.mutation(api.api.users.setUsername, { username: 'sara' });
    const second = await newPasskeyAccount(t);
    expect(
      await second.as.mutation(api.api.users.setUsername, { username: 'Sara' }),
    ).toEqual({ success: false, userError: { error: 'USERNAME_TAKEN' } });
    expect(
      await second.as.mutation(api.api.users.setUsername, {
        username: temporaryUsername(),
      }),
    ).toEqual({ success: false, userError: { error: 'USERNAME_RESERVED' } });
  });

  test('signing in is needed to set a username', async () => {
    const t = setup();
    await expect(
      t.mutation(api.api.users.setUsername, { username: 'sara' }),
    ).rejects.toThrow('Sign in first.');
  });
});
