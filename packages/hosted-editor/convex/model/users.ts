import { vGithubProfile } from '@convex-dev/auth/methods/github/server';
import { v } from 'convex/values';
import { getAuthUserId } from '@convex-dev/auth/server';
import { components } from '../_generated/api';
import { internalMutation, mutation, query } from '../_generated/server';
import { requireUser } from '../lib/access';
import { isTemporaryUsername } from '../lib/usernames';

/**
 * The signed-in person, or `null`. A passkey account is named by its
 * username, and `needsUsername` is true until its owner picks one.
 */
const me = query({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get('users', userId);
    if (!user) return null;
    if (user.githubLogin) return { ...user, needsUsername: false };
    const username = await ctx.runQuery(
      components.authUsername.public.getUsername,
      { userId },
    );
    const needsUsername = username === null || isTemporaryUsername(username);
    return {
      ...user,
      name: user.name ?? (needsUsername ? undefined : username),
      needsUsername,
    };
  },
});

/**
 * Sets the signed-in person's username, the name their passkey account signs
 * in with. Fails with a `userError` when it is taken or not allowed.
 */
const setUsername = mutation({
  args: { username: v.string() },
  handler: async (ctx, { username }) => {
    const userId = await requireUser(ctx);
    if (isTemporaryUsername(username)) {
      return {
        success: false as const,
        userError: { error: 'USERNAME_RESERVED' },
      };
    }
    const result = await ctx.runMutation(
      components.authUsername.public.setUsername,
      { userId, username },
    );
    return result.success
      ? { success: true as const }
      : {
          success: false as const,
          userError: { error: result.userError.error },
        };
  },
});

export const usersApi = { me, setUsername };

/** Makes the user for a new GitHub account. */
export const createGithubUser = internalMutation({
  args: {
    method: v.object({ name: v.literal('github'), profile: vGithubProfile }),
  },
  handler: async (ctx, { method: { profile } }) =>
    ctx.db.insert('users', {
      name: profile.name ?? profile.login,
      image: profile.avatarUrl,
      githubId: profile.id,
      githubLogin: profile.login,
    }),
});

/** Makes the user for a new passkey account. Its name is its username. */
export const createPasskeyUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal('usernamePasskey'),
      profile: v.object({}),
    }),
  },
  handler: async ctx => ctx.db.insert('users', {}),
});
