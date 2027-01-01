import { vGithubProfile } from '@convex-dev/auth/methods/github/server';
import { ConvexError, v } from 'convex/values';
import { components } from '../_generated/api';
import { internalMutation, mutation, query } from '../_generated/server';
import schema from '../schema';
import { requireUser, signedInUser } from '../lib/access';
import { isTemporaryUsername } from '@motion-canvas/shared/usernames';

const me = query({
  args: {},
  returns: v.union(
    v.object({
      _id: v.id('users'),
      _creationTime: v.number(),
      ...schema.tables.users.validator.fields,
      needsUsername: v.boolean(),
      needsPasskey: v.boolean(),
    }),
    v.null(),
  ),
  handler: async ctx => {
    const signedIn = await signedInUser(ctx);
    if (!signedIn) return null;
    const { userId } = signedIn;
    const needsPasskey = !signedIn.confirmed;
    const user = await ctx.db.get('users', userId);
    if (!user) return null;
    if (user.githubLogin) {
      return { ...user, needsUsername: false, needsPasskey };
    }
    const username = await ctx.runQuery(
      components.authUsername.public.getUsername,
      { userId },
    );
    const needsUsername = username === null || isTemporaryUsername(username);
    return {
      ...user,
      name: user.name ?? (needsUsername ? undefined : username),
      needsUsername,
      needsPasskey,
    };
  },
});

const setUsername = mutation({
  args: { username: v.string() },
  returns: v.union(
    v.object({
      success: v.literal(false),
      userError: v.object({ error: v.string() }),
    }),
    v.object({ success: v.literal(true) }),
  ),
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

export const createPasskeyUser = internalMutation({
  args: {
    method: v.object({
      name: v.literal('usernamePasskey'),
      profile: v.object({}),
    }),
  },
  handler: async ctx => ctx.db.insert('users', {}),
});

export const passkeySignIn = internalMutation({
  args: {
    method: v.object({
      name: v.literal('usernamePasskey'),
      profile: v.object({}),
    }),
    userId: v.id('users'),
  },
  handler: async (ctx, { userId }) => {
    const user = await ctx.db.get('users', userId);
    if (user?.githubLogin) {
      throw new ConvexError(
        'Sign in with GitHub, then confirm it’s you with your passkey.',
      );
    }
  },
});
