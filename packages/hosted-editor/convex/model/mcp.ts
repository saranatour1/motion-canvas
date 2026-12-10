import {getAuthUserId} from '@convex-dev/auth/server';
import {McpServer, createTool} from '@convex-dev/mcp';
import {type PropertyValidators, v} from 'convex/values';
import {components, internal} from '../_generated/api';
import type {Id} from '../_generated/dataModel';
import {type ServedAction, served} from '../lib/actions';
import {appOrigins} from '../lib/appUrl';

// The editor as an MCP server, so people can work on their projects from
// Claude, ChatGPT or Cursor. They paste `<CONVEX_SITE_URL>/mcp` into their
// agent and approve it on the editor's `/connect` page. Each editor action is
// one tool, and every tool acts only for the user who approved the agent.

const tool = createTool<Id<'users'>>();

const vItem = v.object({
  id: v.string(),
  type: v.string(),
  name: v.string(),
  scene: v.string(),
  hidden: v.boolean(),
  values: v.record(v.string(), v.union(v.string(), v.number(), v.boolean())),
  clip: v.optional(v.object({start: v.number(), end: v.number()})),
  keyframes: v.optional(v.number()),
});

/** An editor action as a tool that changes the named project. */
function actionTool(
  {action, args: validators}: ServedAction<PropertyValidators>,
  destructive = false,
) {
  return tool({
    description: `${action.description} Changes the project named \`project\`.`,
    args: {project: v.string(), ...validators},
    returns: v.object({rev: v.number()}),
    annotations: {
      title: action.title,
      readOnlyHint: false,
      destructiveHint: destructive,
      idempotentHint: false,
      openWorldHint: false,
    },
    scope: 'projects:edit',
    handler: (ctx, {project, ...args}, user) =>
      ctx.runMutation(internal.model.actions.runForUser, {
        userId: user.userId,
        project,
        name: action.name,
        args,
      }),
  });
}

export const mcp: McpServer<Id<'users'>> = new McpServer(components.mcp, {
  name: 'motion-canvas',
  title: 'Motion Canvas',
  version: '1.0.0',
  instructions:
    "Edits the user's Motion Canvas video projects. Call list_projects, then get_project to see a project's items and their ids, then change items with the other tools. Changes show up live in the editor. Items belong to scenes by name; frames count from the start of their scene.",
  consentUrl: `${appOrigins()[0]}/connect`,
  // Agents that can only make HTTP requests would need a code-matching step
  // on the consent page. Off until that page has one.
  deviceFlow: false,
  scopes: {
    'projects:read': 'See your projects and what is in them',
    'projects:edit': 'Change your projects',
  },
  tools: {
    list_projects: tool({
      description:
        "Lists the names of the user's projects, newest change first.",
      args: {},
      returns: v.object({
        projects: v.array(v.object({name: v.string(), updatedAt: v.number()})),
      }),
      annotations: {readOnlyHint: true, openWorldHint: false},
      scope: 'projects:read',
      handler: async (ctx, _, user) => ({
        projects: await ctx.runQuery(internal.model.projects.listForUser, {
          userId: user.userId,
        }),
      }),
    }),
    get_project: tool({
      description:
        "The items in one of the user's projects: their ids, types, names, scenes, values and clips (in frames). `keyframes` is how many keyframes an item has. Returns no items for a project that doesn't exist yet.",
      args: {project: v.string()},
      returns: v.object({rev: v.number(), items: v.array(vItem)}),
      annotations: {readOnlyHint: true, openWorldHint: false},
      scope: 'projects:read',
      handler: async (ctx, {project}, user) => {
        const stored = await ctx.runQuery(internal.model.projects.loadForUser, {
          userId: user.userId,
          name: project,
        });
        return {
          rev: stored?.rev ?? 0,
          items: (stored?.document.items ?? []).map(item => ({
            id: item.id,
            type: item.type,
            name: item.name,
            scene: item.scene,
            hidden: Boolean(item.hidden),
            values: item.values ?? {},
            ...(item.clip ? {clip: item.clip} : {}),
            ...(item.keyframes?.length
              ? {keyframes: item.keyframes.length}
              : {}),
          })),
        };
      },
    }),
    add_item: actionTool(served.addItem),
    update_item: actionTool(served.updateItem),
    remove_item: actionTool(served.removeItem, true),
    set_clip: actionTool(served.setClip),
    trim_video: actionTool(served.trimVideo),
  },
});

/** For the consent page and the editor's "Connected agents" settings. */
export const mcpApi = mcp.api({
  // Convex Auth checks the session with `runQuery`, which every function
  // these run in has, though the type only promises `auth`.
  getUserId: ctx => getAuthUserId(ctx as Parameters<typeof getAuthUserId>[0]),
});

/** Makes an API key for a user. Internal: only deploy keys can call it. */
export const {createApiKeyForUser} = mcp.internalApi();
