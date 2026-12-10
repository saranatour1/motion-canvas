import {vGithubProfile} from '@convex-dev/auth/methods/github/server';
import {v} from 'convex/values';
import {getAuthUserId} from '@convex-dev/auth/server';
import {components} from '../_generated/api';
import {internalMutation, query} from '../_generated/server';

/**
 * The signed-in person, or `null`. A passkey account is named by its
 * username.
 */
const me = query({
  args: {},
  handler: async ctx => {
    const userId = await getAuthUserId(ctx);
    if (userId === null) return null;
    const user = await ctx.db.get(userId);
    if (!user) return null;
    const username = user.githubLogin
      ? null
      : await ctx.runQuery(components.authUsername.public.getUsername, {
          userId,
        });
    return {...user, name: user.name ?? username ?? undefined};
  },
});

export const usersApi = {me};

/** Makes the user for a new GitHub account. */
export const createGithubUser = internalMutation({
  args: {
    method: v.object({name: v.literal('github'), profile: vGithubProfile}),
  },
  handler: async (ctx, {method: {profile}}) =>
    ctx.db.insert('users', {
      name: profile.name ?? profile.login,
      image: profile.avatarUrl,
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
