import type { McpUser, ToolCtx, ToolDefinition } from '@convex-dev/mcp';
import { ConvexError } from 'convex/values';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { type Role, isShared, sharedName } from './access';

// Agents reach a project shared with their person by its shared name. Each
// tool call checks the person's access, then runs as the project's owner, so
// jobs, shards and drafts are the same for every agent in the session. The
// person stays on what their agents change (`actorOf`), and names in results
// come back shared, so the agent can pass them on as they are.

type Tool = ToolDefinition<any, any, Id<'users'>>;
type Args = Record<string, unknown>;

const REFS = ['project', 'draft'];
const JOBS = ['shard', 'id', 'job'];
const OWN = new Set([
  'create_project',
  'list_projects',
  'list_skills',
  'get_skill',
  'save_skill',
]);

const actors = new WeakMap<object, Id<'users'>>();

/** The person an agent acts for, also on a project shared with them. */
export const actorOf = (user: McpUser<Id<'users'>>) =>
  actors.get(user) ?? user.userId;

const unshared = (name: string) =>
  isShared(name) ? name.slice(name.indexOf('/') + 1) : name;

async function ownerFor(
  ctx: ToolCtx,
  userId: Id<'users'>,
  args: Args,
  need: Role,
) {
  const refs = REFS.map(key => args[key]).filter(
    (ref): ref is string => typeof ref === 'string' && isShared(ref),
  );
  const owners = new Set<Id<'users'>>();
  for (const project of refs) {
    const access = await ctx.runQuery(internal.model.sessions.accessForUser, {
      userId,
      project,
      need,
    });
    owners.add(access.owner);
  }
  if (owners.size > 1) {
    throw new ConvexError("A draft and its project can't be in two sessions.");
  }
  if (owners.size === 1) return [...owners][0];
  if (refs.length > 0 || REFS.some(key => typeof args[key] === 'string')) {
    return null;
  }
  const job = JOBS.map(key => args[key]).find(id => typeof id === 'string');
  return job === undefined
    ? null
    : ctx.runQuery(internal.model.sessions.jobOwnerForUser, {
        userId,
        job: job as string,
        need,
      });
}

function reshared(value: unknown, owner: Id<'users'>, name: string): unknown {
  if (typeof value === 'string') {
    return value.replaceAll(`"${name}"`, `"${sharedName(owner, name)}"`);
  }
  if (Array.isArray(value)) {
    return value.map(entry => reshared(entry, owner, name));
  }
  if (typeof value !== 'object' || value === null) return value;
  const symbols = Object.getOwnPropertySymbols(value).map(key => [
    key,
    (value as Record<symbol, unknown>)[key],
  ]);
  return Object.fromEntries([
    ...symbols,
    ...Object.entries(value).map(([key, entry]) => {
      if (REFS.includes(key) && typeof entry === 'string') {
        return [key, sharedName(owner, entry)];
      }
      if (key === 'url' && typeof entry === 'string') {
        const url = new URL(entry);
        const project = url.searchParams.get('project');
        if (project) {
          url.searchParams.set('project', sharedName(owner, project));
        }
        return [key, url.toString()];
      }
      return [key, reshared(entry, owner, name)];
    }),
  ]);
}

function shareable(name: string, tool: Tool): Tool {
  if (OWN.has(name)) return tool;
  const need: Role = tool.scope === 'projects:read' ? 'view' : 'edit';
  return {
    ...tool,
    handler: async (ctx, args: Args, user) => {
      const owner = await ownerFor(ctx, user.userId, args, need);
      const named = Object.fromEntries(
        Object.entries(args).map(([key, value]) => [
          key,
          REFS.includes(key) && typeof value === 'string'
            ? unshared(value)
            : value,
        ]),
      );
      if (owner === null || owner === user.userId) {
        return tool.handler(ctx, named, user);
      }
      const local = { ...user, userId: owner };
      actors.set(local, user.userId);
      const root = String(named.project ?? named.draft ?? '');
      return reshared(
        await tool.handler(ctx, named, local),
        owner,
        root,
      ) as Awaited<ReturnType<Tool['handler']>>;
    },
  };
}

/** The MCP tools, each open to projects shared with the agent's person. */
export function shared<T extends Record<string, Tool>>(tools: T): T {
  return Object.fromEntries(
    Object.entries(tools).map(([name, tool]) => [name, shareable(name, tool)]),
  ) as T;
}
