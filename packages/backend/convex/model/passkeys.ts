import { ConvexError, v } from 'convex/values';
import { components } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import {
  type MutationCtx,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { confirmedUserId, requireUser, signedInUser } from '../lib/access';
import { appOrigins, passkeyDomain } from '../lib/appUrl';

const MAX_PASSKEYS = 20;
const CONFIRM_PURPOSE = 'confirm';
const CEREMONY_TIMEOUT = 9 * 60 * 1000;
const ALGORITHMS = [-7, -257];

const vRegistration = v.object({
  id: v.string(),
  rawId: v.string(),
  type: v.literal('public-key'),
  clientExtensionResults: v.object({}),
  response: v.object({
    attestationObject: v.string(),
    clientDataJSON: v.string(),
    transports: v.optional(v.array(v.string())),
  }),
});

const vCredentials = v.array(
  v.object({
    id: v.string(),
    type: v.literal('public-key'),
    transports: v.optional(v.array(v.string())),
  }),
);

const vCreationOptions = v.object({
  rp: v.object({ id: v.string(), name: v.string() }),
  user: v.object({ id: v.string(), name: v.string(), displayName: v.string() }),
  challenge: v.string(),
  pubKeyCredParams: v.array(
    v.object({ alg: v.number(), type: v.literal('public-key') }),
  ),
  timeout: v.number(),
  excludeCredentials: vCredentials,
  authenticatorSelection: v.object({
    residentKey: v.literal('required'),
    requireResidentKey: v.literal(true),
    userVerification: v.literal('required'),
  }),
  attestation: v.literal('none'),
});

const vAssertion = v.object({
  id: v.string(),
  rawId: v.string(),
  type: v.literal('public-key'),
  clientExtensionResults: v.object({}),
  response: v.object({
    authenticatorData: v.string(),
    clientDataJSON: v.string(),
    signature: v.string(),
    userHandle: v.optional(v.string()),
  }),
});

const vRequestOptions = v.object({
  challenge: v.string(),
  timeout: v.number(),
  rpId: v.string(),
  allowCredentials: vCredentials,
  userVerification: v.literal('required'),
});

const vFailure = v.object({
  success: v.literal(false),
  userError: v.object({ error: v.string() }),
});

const base64Url = (bytes: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const credentials = (list: { id: ArrayBuffer; transports?: string[] }[]) =>
  list.map(({ id, transports }) => ({
    id: base64Url(id),
    type: 'public-key' as const,
    ...(transports ? { transports } : {}),
  }));

const passkeysOf = (ctx: MutationCtx, userId: Id<'users'>) =>
  ctx.runQuery(components.authPasskey.registration.listPasskeys, { userId });

async function countPasskeys(ctx: MutationCtx, userId: Id<'users'>) {
  const passkeys = (await passkeysOf(ctx, userId)).length;
  await ctx.db.patch('users', userId, { passkeys });
  return passkeys;
}

async function confirmSession(
  ctx: MutationCtx,
  session: string,
  user: Id<'users'>,
) {
  const existing = await ctx.db
    .query('confirmedSessions')
    .withIndex('by_session', q => q.eq('session', session))
    .unique();
  if (!existing) await ctx.db.insert('confirmedSessions', { session, user });
}

const list = query({
  args: {},
  returns: v.array(
    v.object({
      passkeyId: v.string(),
      name: v.optional(v.string()),
      createdAt: v.number(),
    }),
  ),
  handler: async ctx => {
    const userId = await requireUser(ctx);
    const passkeys = await ctx.runQuery(
      components.authPasskey.registration.listPasskeys,
      { userId },
    );
    return passkeys.map(({ passkeyId, name, createdAt }) => ({
      passkeyId,
      name,
      createdAt,
    }));
  },
});

const startAdd = mutation({
  args: {},
  returns: v.union(
    v.object({ success: v.literal(true), options: vCreationOptions }),
    vFailure,
  ),
  handler: async ctx => {
    const userId = await requireUser(ctx);
    const passkeys = await ctx.runQuery(
      components.authPasskey.registration.listPasskeys,
      { userId },
    );
    if (passkeys.length >= MAX_PASSKEYS) {
      return {
        success: false as const,
        userError: { error: 'TOO_MANY_PASSKEYS' },
      };
    }
    const user = await ctx.db.get('users', userId);
    const username = await ctx.runQuery(
      components.authUsername.public.getUsername,
      { userId },
    );
    const name = user?.githubLogin ?? username ?? user?.name ?? 'Motion Canvas';
    const { challenge, userHandle, excludeCredentials } = await ctx.runMutation(
      components.authPasskey.registration.startRegistrationForExistingUser,
      { verifiedUserId: userId },
    );
    return {
      success: true as const,
      options: {
        rp: { id: passkeyDomain(), name: 'Motion Canvas' },
        user: {
          id: base64Url(userHandle),
          name,
          displayName: user?.name ?? name,
        },
        challenge: base64Url(challenge),
        pubKeyCredParams: ALGORITHMS.map(alg => ({
          alg,
          type: 'public-key' as const,
        })),
        timeout: CEREMONY_TIMEOUT,
        excludeCredentials: credentials(excludeCredentials),
        authenticatorSelection: {
          residentKey: 'required' as const,
          requireResidentKey: true as const,
          userVerification: 'required' as const,
        },
        attestation: 'none' as const,
      },
    };
  },
});

const finishAdd = mutation({
  args: { response: vRegistration },
  returns: v.union(v.object({ success: v.literal(true) }), vFailure),
  handler: async (ctx, { response }) => {
    const userId = await requireUser(ctx);
    const identity = await ctx.auth.getUserIdentity();
    const result = await ctx.runMutation(
      components.authPasskey.registration
        ._internal_dangerous_finishRegistrationForExistingUser,
      {
        expectedRpId: passkeyDomain(),
        expectedOrigin: appOrigins(),
        verifiedUserId: userId,
        response,
        name: 'Passkey',
      },
    );
    if (!result.success) {
      return { success: false as const, userError: result.userError };
    }
    await countPasskeys(ctx, userId);
    if (identity) await confirmSession(ctx, identity.subject, userId);
    return { success: true as const };
  },
});

const remove = mutation({
  args: { passkeyId: v.string() },
  returns: v.union(v.object({ success: v.literal(true) }), vFailure),
  handler: async (ctx, { passkeyId }) => {
    const userId = await requireUser(ctx);
    const user = await ctx.db.get('users', userId);
    const passkeys = await ctx.runQuery(
      components.authPasskey.registration.listPasskeys,
      { userId },
    );
    if (!user?.githubLogin && passkeys.length <= 1) {
      return {
        success: false as const,
        userError: { error: 'LAST_WAY_IN' },
      };
    }
    const result = await ctx.runMutation(
      components.authPasskey.registration.deletePasskey,
      { userId, passkeyId },
    );
    if (!result.success) {
      return { success: false as const, userError: result.userError };
    }
    await countPasskeys(ctx, userId);
    return { success: true as const };
  },
});

const startConfirm = mutation({
  args: {},
  returns: vRequestOptions,
  handler: async ctx => {
    const signedIn = await signedInUser(ctx);
    if (!signedIn) throw new ConvexError('Sign in first.');
    const { challenge, allowCredentials } = await ctx.runMutation(
      components.authPasskey.authentication.startAuthentication,
      { purpose: CONFIRM_PURPOSE, userId: signedIn.userId },
    );
    return {
      challenge: base64Url(challenge),
      timeout: CEREMONY_TIMEOUT,
      rpId: passkeyDomain(),
      allowCredentials: credentials(allowCredentials),
      userVerification: 'required' as const,
    };
  },
});

const finishConfirm = mutation({
  args: { response: vAssertion },
  returns: v.union(v.object({ success: v.literal(true) }), vFailure),
  handler: async (ctx, { response }) => {
    const signedIn = await signedInUser(ctx);
    if (!signedIn) throw new ConvexError('Sign in first.');
    const result = await ctx.runMutation(
      components.authPasskey.authentication.finishAuthentication,
      {
        purpose: CONFIRM_PURPOSE,
        expectedRpId: passkeyDomain(),
        expectedOrigin: appOrigins(),
        response,
      },
    );
    if (!result.success) {
      return { success: false as const, userError: result.userError };
    }
    if (result.userId !== signedIn.userId) {
      return {
        success: false as const,
        userError: { error: 'UNKNOWN_CREDENTIAL' },
      };
    }
    if (signedIn.session) {
      await confirmSession(ctx, signedIn.session, signedIn.userId);
    }
    return { success: true as const };
  },
});

export const passkeysApi = {
  list,
  startAdd,
  finishAdd,
  remove,
  startConfirm,
  finishConfirm,
};

export const confirmedUser = internalQuery({
  args: {},
  returns: v.union(v.id('users'), v.null()),
  handler: ctx => confirmedUserId(ctx),
});

export const reset = internalMutation({
  args: { githubLogin: v.string() },
  returns: v.number(),
  handler: async (ctx, { githubLogin }) => {
    let user = null;
    for await (const row of ctx.db.query('users')) {
      if (row.githubLogin === githubLogin) {
        user = row;
        break;
      }
    }
    if (!user) throw new ConvexError(`No account for @${githubLogin}.`);
    const passkeys = await passkeysOf(ctx, user._id);
    for (const { passkeyId } of passkeys) {
      await ctx.runMutation(components.authPasskey.registration.deletePasskey, {
        userId: user._id,
        passkeyId,
      });
    }
    for await (const row of ctx.db
      .query('confirmedSessions')
      .withIndex('by_user', q => q.eq('user', user._id))) {
      await ctx.db.delete('confirmedSessions', row._id);
    }
    await ctx.db.patch('users', user._id, { passkeys: 0 });
    return passkeys.length;
  },
});
