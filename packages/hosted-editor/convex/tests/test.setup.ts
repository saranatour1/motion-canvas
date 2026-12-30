/// <reference types="vite/client" />
import core from '@convex-dev/auth/test';
import github from '@convex-dev/auth/components/github/test';
import passkey from '@convex-dev/auth/components/passkey/test';
import username from '@convex-dev/auth/components/username/test';
import batchWorker from '@convex-dev/batch-worker/test';
import mcpTest from '@convex-dev/mcp/test';
import migrationsTest from '@convex-dev/migrations/test';
import rateLimiterTest from '@convex-dev/rate-limiter/test';
import workflowTest from '@convex-dev/workflow/test';
import { convexTest } from 'convex-test';
import { api, components, internal } from '../_generated/api';
import schema from '../schema';
import boardSchema from '../components/board/schema';

export const modules = import.meta.glob([
  '../**/*.ts',
  '!../**/*.test.ts',
  '!../**/*.setup.ts',
  '!../components/**',
]);

const boardModules = import.meta.glob('../components/board/**/*.ts');

/** A test deployment with the app and the sign-in components. */
export function setup() {
  const t = convexTest(schema, modules);
  core.registerCore(t);
  github.registerGithubOauth(t);
  passkey.registerPasskey(t);
  username.registerUsername(t);
  mcpTest.register(t);
  batchWorker.register(t);
  workflowTest.register(t);
  rateLimiterTest.register(t);
  migrationsTest.register(t);
  t.registerComponent('board', boardSchema, boardModules);
  return t;
}

export type Test = ReturnType<typeof setup>;

/**
 * Makes a user with a live session, and the test client calling as them, the
 * way a signed-in browser would.
 */
export async function signIn(t: Test, name: string) {
  const userId = await t.run(ctx => ctx.db.insert('users', { name }));
  const tokens = await t.run(ctx =>
    ctx.runMutation(components.auth.public._internal_dangerous_signIn, {
      claims: { method: 'test', profile: {} },
      componentPath: 'authGithub',
      userId,
      accessTokenTtlSeconds: 60,
      refreshInactivityTimeoutSeconds: 3600,
      sessionMaxLifetimeSeconds: 3600,
    }),
  );
  return { userId, as: t.withIdentity(core.sessionIdentity(tokens)) };
}

export async function projectList(
  { as }: Awaited<ReturnType<typeof signIn>>,
  deleted = false,
) {
  const { page } = await as.query(api.api.projects.list, {
    paginationOpts: { numItems: 100, cursor: null },
    deleted,
  });
  return page;
}

/** An API key for the user, as an agent in a terminal would use. */
export async function keyFor(t: Test, userId: string) {
  const { apiKey } = await t.action(internal.model.mcp.createApiKeyForUser, {
    userId,
  });
  return apiKey;
}

/** One MCP tool call, as an agent sends it. */
export async function tool(
  t: Test,
  key: string,
  name: string,
  args: Record<string, unknown>,
) {
  const response = await t.fetch('/mcp', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2025-06-18',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  return (await response.json()).result;
}
