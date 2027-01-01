import { describe, expect, test } from 'vite-plus/test';
import { api, internal } from '../_generated/api';
import { setup, signIn } from './test.setup';

describe('passkeys', () => {
  test('a GitHub account starts adding its first passkey without one', async () => {
    const t = setup();
    const sara = await signIn(t, 'Sara');
    await t.run(ctx =>
      ctx.db.patch('users', sara.userId, { githubLogin: 'sara' }),
    );
    expect(await sara.as.query(api.api.passkeys.list, {})).toEqual([]);
    const start = await sara.as.mutation(api.api.passkeys.startAdd, {});
    expect(start.success).toBe(true);
    if (!start.success) return;
    expect(start.options).toMatchObject({
      rp: { id: 'localhost', name: 'Motion Canvas' },
      user: { name: 'sara', displayName: 'Sara' },
      excludeCredentials: [],
      authenticatorSelection: { residentKey: 'required' },
    });
    expect(start.options.challenge).toMatch(/^[\w-]+$/);
  });

  test('removing a passkey that is not yours finds nothing', async () => {
    const t = setup();
    const sara = await signIn(t, 'Sara');
    await t.run(ctx =>
      ctx.db.patch('users', sara.userId, { githubLogin: 'sara' }),
    );
    expect(
      await sara.as.mutation(api.api.passkeys.remove, { passkeyId: 'nope' }),
    ).toEqual({ success: false, userError: { error: 'PASSKEY_NOT_FOUND' } });
  });

  test('an account with no GitHub keeps its last passkey', async () => {
    const t = setup();
    const account = await signIn(t, '');
    expect(
      await account.as.mutation(api.api.passkeys.remove, { passkeyId: 'any' }),
    ).toEqual({ success: false, userError: { error: 'LAST_WAY_IN' } });
  });

  test('a GitHub sign-in with a passkey on the account waits for it', async () => {
    const t = setup();
    const sara = await signIn(t, 'Sara');
    await t.run(ctx =>
      ctx.db.patch('users', sara.userId, { githubLogin: 'sara', passkeys: 1 }),
    );
    expect((await sara.as.query(api.api.users.me, {}))?.needsPasskey).toBe(
      true,
    );
    await expect(sara.as.query(api.api.passkeys.list, {})).rejects.toThrow(
      'Confirm it’s you with your passkey.',
    );
    expect(
      (await sara.as.mutation(api.api.passkeys.startConfirm, {})).rpId,
    ).toBe('localhost');

    await t.run(ctx =>
      ctx.db.insert('confirmedSessions', {
        session: sara.session,
        user: sara.userId,
      }),
    );
    expect((await sara.as.query(api.api.users.me, {}))?.needsPasskey).toBe(
      false,
    );
    expect(await sara.as.query(api.api.passkeys.list, {})).toEqual([]);
  });

  test('an admin reset takes the passkey step off a locked-out account', async () => {
    const t = setup();
    const sara = await signIn(t, 'Sara');
    await t.run(ctx =>
      ctx.db.patch('users', sara.userId, { githubLogin: 'sara', passkeys: 1 }),
    );
    expect(
      await t.mutation(internal.model.passkeys.reset, { githubLogin: 'sara' }),
    ).toBe(0);
    expect((await sara.as.query(api.api.users.me, {}))?.needsPasskey).toBe(
      false,
    );
  });

  test('passkeys need a signed-in person', async () => {
    const t = setup();
    await expect(t.mutation(api.api.passkeys.startAdd, {})).rejects.toThrow(
      'Sign in first.',
    );
  });
});
