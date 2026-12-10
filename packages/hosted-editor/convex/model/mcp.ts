import {getAuthUserId} from '@convex-dev/auth/server';
import {setCaptions} from '@motion-canvas/editor-react/actions';
import {
  parseCues,
  parseSubtitles,
  toSrt,
  toVtt,
} from '@motion-canvas/editor-react/captions';
import {McpServer, createTool} from '@convex-dev/mcp';
import {ConvexError, type PropertyValidators, v} from 'convex/values';
import {components, internal} from '../_generated/api';
import type {Id} from '../_generated/dataModel';
import {type ServedAction, served} from '../lib/actions';
import {appOrigins} from '../lib/appUrl';
import {vJob, vTranscribeArgs} from './captions';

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
    "Edits the user's Motion Canvas video projects. Call list_projects, then get_project to see a project's items and their ids, then change items with the other tools. Changes show up live in the editor. Items belong to scenes by name; frames count from the start of their scene. For captions, call transcribe_captions on a video item, or set_captions or import_subtitles; style them with style_captions. To animate, use animate for ready-made motions on a beat (bounce, pulse, shake, sway, spin), or set_keyframes for any field; see them with get_keyframes.",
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
    set_captions: actionTool(served.setCaptions),
    style_captions: actionTool(served.styleCaptions),
    set_keyframes: actionTool(served.setKeyframes),
    remove_keyframes: actionTool(served.removeKeyframes, true),
    animate: actionTool(served.animate),
    get_keyframes: tool({
      description:
        "An item's keyframes, earliest first: each one's id, its time in seconds and frame in its scene, the fields it sets, and its easing. Pass `fps`, the project's frame rate, when it isn't 60.",
      args: {project: v.string(), id: v.string(), fps: v.optional(v.number())},
      returns: v.object({
        keyframes: v.array(
          v.object({
            id: v.string(),
            time: v.number(),
            frame: v.number(),
            values: v.record(
              v.string(),
              v.union(v.string(), v.number(), v.boolean()),
            ),
            easing: v.string(),
          }),
        ),
      }),
      annotations: {readOnlyHint: true, openWorldHint: false},
      scope: 'projects:read',
      handler: async (ctx, {project, id, fps}, user) => {
        const stored = await ctx.runQuery(internal.model.projects.loadForUser, {
          userId: user.userId,
          name: project,
        });
        const item = stored?.document.items.find(item => item.id === id);
        if (!item) throw new ConvexError(`There is no item with the id ${id}.`);
        const rate = fps ?? 60;
        return {
          keyframes: [...(item.keyframes ?? [])]
            .sort((a, b) => a.frame - b.frame)
            .map(keyframe => ({
              id: keyframe.id,
              time: keyframe.frame / rate,
              frame: keyframe.frame,
              values: keyframe.values,
              easing: keyframe.easing,
            })),
        };
      },
    }),
    transcribe_captions: tool({
      description:
        "Starts transcribing a video item's sound into captions, and returns a job id. Call get_job with it until its status is done or failed; it usually takes under a minute. The lines are written to the video's scene: to its first captions item, which is added when the scene has none, or to the captions item `into`. Only the part of the video the item plays is kept, timed to where it plays. Files over 12 MB can't be transcribed yet. `language` is an ISO-639-1 code such as `en`; it is detected when left out. Pass `fps`, the project's frame rate, when it isn't 60.",
      args: vTranscribeArgs,
      returns: v.object({job: v.id('jobs')}),
      annotations: {
        title: 'Transcribe captions',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      scope: 'projects:edit',
      handler: async (ctx, args, user) => ({
        job: await ctx.runMutation(internal.model.captions.transcribeForUser, {
          userId: user.userId,
          ...args,
        }),
      }),
    }),
    get_job: tool({
      description:
        "A job's status: running, done or failed. A done transcription names the captions item it wrote; a failed one says why. `cost` is what it cost, in US dollars.",
      args: {job: v.id('jobs')},
      returns: v.object({job: v.union(vJob, v.null())}),
      annotations: {readOnlyHint: true, openWorldHint: false},
      scope: 'projects:read',
      handler: async (ctx, {job}, user) => ({
        job: await ctx.runQuery(internal.model.captions.jobForUser, {
          userId: user.userId,
          id: job,
        }),
      }),
    }),
    import_subtitles: tool({
      description:
        "Replaces a captions item's lines with ones read from SubRip (.srt) or WebVTT (.vtt) text. Give `id` for a captions item, or `scene` for that scene's first captions item, which is added when the scene has none. Times in the file count from the start of the scene.",
      args: {
        project: v.string(),
        text: v.string(),
        id: v.optional(v.string()),
        scene: v.optional(v.string()),
      },
      returns: v.object({rev: v.number(), lines: v.number()}),
      annotations: {
        title: 'Import subtitles',
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      scope: 'projects:edit',
      handler: async (ctx, {project, text, id, scene}, user) => {
        const cues = parseSubtitles(text);
        if (cues.length === 0) {
          throw new ConvexError('No subtitle lines were found in the text.');
        }
        const {rev} = await ctx.runMutation(internal.model.actions.runForUser, {
          userId: user.userId,
          project,
          name: setCaptions.name,
          args: {
            ...(id === undefined ? {} : {id}),
            ...(scene === undefined ? {} : {scene}),
            cues,
          },
        });
        return {rev, lines: cues.length};
      },
    }),
    export_subtitles: tool({
      description:
        "A captions item's lines as SubRip (.srt) or WebVTT (.vtt) text, with times from the start of its scene.",
      args: {
        project: v.string(),
        id: v.string(),
        format: v.optional(v.union(v.literal('srt'), v.literal('vtt'))),
      },
      returns: v.object({text: v.string()}),
      annotations: {readOnlyHint: true, openWorldHint: false},
      scope: 'projects:read',
      handler: async (ctx, {project, id, format}, user) => {
        const stored = await ctx.runQuery(internal.model.projects.loadForUser, {
          userId: user.userId,
          name: project,
        });
        const item = stored?.document.items.find(item => item.id === id);
        if (!item || item.type !== 'captions') {
          throw new ConvexError(`There is no captions item with the id ${id}.`);
        }
        const cues = parseCues(item.values?.cues);
        return {text: format === 'vtt' ? toVtt(cues) : toSrt(cues)};
      },
    }),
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
