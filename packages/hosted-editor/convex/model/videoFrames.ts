import { frameCut, videoDuration } from '@motion-canvas/editor-react/pieces';
import { ConvexError, v } from 'convex/values';
import { internal } from '../_generated/api';
import {
  internalAction,
  internalMutation,
  internalQuery,
} from '../_generated/server';
import { appOrigins } from '../lib/appUrl';
import {
  FRAME_CUT_LIFETIME,
  MAX_FRAME_WIDTH,
  MAX_VIDEO_FRAMES,
} from '../lib/limits';
import { keyFromSrc, mediaKey, r2 } from '../lib/media';
import { documentOf, findProject } from '../lib/projects';
import { type Source, fileUrl, findSource, toBase64 } from '../lib/transcribe';
import { ownSource } from './captions';

const vWhich = {
  project: v.optional(v.string()),
  item: v.optional(v.string()),
  src: v.optional(v.string()),
};

export const sourceForUser = internalQuery({
  args: { userId: v.id('users'), fps: v.number(), ...vWhich },
  handler: async (
    ctx,
    { userId, project, item, src, fps },
  ): Promise<Source | string> => {
    if (src !== undefined) {
      const key = keyFromSrc(src);
      if (!key) return 'Pass a `src` that list_media or add_media gave.';
      return ownSource(ctx, userId, {
        file: { key },
        from: 0,
        at: 0,
        scene: '',
      });
    }
    if (project === undefined || item === undefined) {
      return 'Pass `project` and `item`, or the `src` of a file in the media.';
    }
    const stored = await findProject(ctx, userId, project);
    if (!stored) return `There is no project named ${project}.`;
    return ownSource(
      ctx,
      userId,
      findSource(await documentOf(ctx, stored), item, fps),
    );
  },
});

export const drop = internalMutation({
  args: { key: v.string() },
  handler: (ctx, { key }) => r2.deleteObject(ctx, key),
});

const vFrame = v.object({
  data: v.string(),
  mimeType: v.string(),
  at: v.number(),
});

export const framesForUser = internalAction({
  args: {
    userId: v.id('users'),
    fps: v.number(),
    ...vWhich,
    times: v.optional(v.array(v.number())),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    count: v.optional(v.number()),
    width: v.optional(v.number()),
  },
  returns: v.array(vFrame),
  handler: async (
    ctx,
    { userId, project, item, src, fps, ...asked },
  ): Promise<{ data: string; mimeType: string; at: number }[]> => {
    const source: Source | string = await ctx.runQuery(
      internal.model.videoFrames.sourceForUser,
      { userId, project, item, src, fps },
    );
    if (typeof source === 'string') throw new ConvexError(source);
    const url = await fileUrl(source.file);
    const speed = source.speed ?? 1;
    const end =
      source.to ?? (await videoDuration(url).catch(() => null)) ?? source.from;
    const toFile = (at: number) =>
      Math.min(
        Math.max(source.from + (at - source.at) * speed, source.from),
        end,
      );
    const toScene = (time: number) => source.at + (time - source.from) / speed;
    const exact = asked.times !== undefined;
    const times = exact
      ? asked.times!.slice(0, MAX_VIDEO_FRAMES).map(toFile)
      : spread(
          toFile(asked.from ?? source.at),
          toFile(asked.to ?? toScene(end)),
          Math.min(
            Math.max(Math.round(asked.count ?? 12), 1),
            MAX_VIDEO_FRAMES,
          ),
        );
    const cut = await frameCut(url, times, exact);
    if (!cut) {
      throw new ConvexError("The video's picture couldn't be read.");
    }
    const key = mediaKey(
      userId,
      await sha256(
        `${JSON.stringify(source.file)}|${exact}|${times.join(',')}`,
      ),
    );
    await r2.store(ctx, cut.bytes, { key, type: 'video/mp4' });
    await ctx.scheduler.runAfter(
      FRAME_CUT_LIFETIME,
      internal.model.videoFrames.drop,
      { key },
    );
    const width = Math.round(
      Math.min(Math.max(asked.width ?? 480, 64), MAX_FRAME_WIDTH),
    );
    return Promise.all(
      cut.frames.map(async ({ time, at }) => ({
        ...(await transformFrame(key, at, width)),
        at: Math.round(toScene(time) * 1000) / 1000,
      })),
    );
  },
});

function spread(from: number, to: number, count: number) {
  if (count === 1 || to <= from) return [from];
  return Array.from(
    { length: count },
    (_, index) => from + ((to - from) * index) / (count - 1),
  );
}

async function sha256(text: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(text),
  );
  return Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

async function transformFrame(key: string, at: number, width: number) {
  const origin = appOrigins()[0];
  const answer = await fetch(
    `${origin}/cdn-cgi/media/mode=frame,time=${at}s,width=${width},format=jpg/${origin}/api/media/${key}`,
  );
  const mimeType = answer.headers.get('content-type') ?? '';
  if (!answer.ok || !mimeType.startsWith('image/')) {
    throw new ConvexError(
      `Cloudflare didn't draw the frame (${answer.status}). Media Transformations must be turned on for ${new URL(origin).hostname} in the Cloudflare dashboard.`,
    );
  }
  return {
    data: toBase64(new Uint8Array(await answer.arrayBuffer())),
    mimeType,
  };
}
