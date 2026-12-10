import {describe, expect, test} from 'vite-plus/test';
import {api} from '../_generated/api';
import {setup, signIn} from './test.setup';

describe('users', () => {
  test('me is the signed-in person, or null', async () => {
    const t = setup();
    expect(await t.query(api.api.users.me, {})).toBe(null);
    const alice = await signIn(t, 'Alice');
    expect((await alice.as.query(api.api.users.me, {}))?.name).toBe('Alice');
  });
});
