import { setCaptions } from '@motion-canvas/editor-react/actions';
import { ConvexError, type Infer, v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type ActionCtx,
  type MutationCtx,
  type QueryCtx,
  internalAction,
  internalMutation,
  internalQuery,
  mutation,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { runAction } from '../lib/actions';
import {
  JOB_TIMEOUT,
  MAX_RUNNING_JOBS,
  MAX_TRANSCRIBE_SECONDS,
  PIECE_CONCURRENCY,
  PIECE_SIZE,
} from '../lib/limits';
import { logFailure } from '../lib/log';
import { documentOf, findProject } from '../lib/projects';
import { mediaUrl } from '../lib/media';
import { ownsKey } from './media';
import { soundParts, soundPiece } from '@motion-canvas/editor-react/pieces';
import {
  DEFAULT_FPS,
  type MediaFile,
  type Source,
  type Transcription,
  fileUrl,
  findSource,
  keepPart,
  cuesFor,
  toCues,
  transcribe,
  transcribeBytes,
} from '../lib/transcribe';
import { covers, unpackTranscript } from '../lib/transcript';

// Transcribing a video item into captions. Starting one adds a job and
// schedules the work; the job ends `done`, with the captions written to the
// video's scene as `captions.set` would, or `failed`, with why. People start
// one from the Captions tab, agents from the `transcribe_captions` tool.

export const vTranscribeArgs = {
  project: v.string(),
  /** The video item to transcribe. */
  item: v.string(),
  /** A captions item to write to, instead of the scene's first one. */
  into: v.optional(v.string()),
  /** The spoken language as an ISO-639-1 code, such as `en`. Detected when left out. */
  language: v.optional(v.string()),
  /** The project's frame rate, when it isn't 60. */
  fps: v.optional(v.number()),
};

const vTranscribe = v.object(vTranscribeArgs);
type TranscribeArgs = Infer<typeof vTranscribe>;

export const vJob = v.object({
  id: v.string(),
  status: v.union(v.literal('running'), v.literal('done'), v.literal('failed')),
  project: v.string(),
  item: v.optional(v.string()),
  captions: v.optional(v.string()),
  error: v.optional(v.string()),
  cost: v.optional(v.number()),
  progress: v.optional(v.number()),
  url: v.optional(v.string()),
  startedAt: v.number(),
  updatedAt: v.number(),
});

const view = (job: Doc<'jobs'>): Infer<typeof vJob> => ({
  id: job._id,
  status: job.status,
  project: job.project,
  item: job.item ?? '',
  ...(job.captions === undefined ? {} : { captions: job.captions }),
  ...(job.error === undefined ? {} : { error: job.error }),
  ...(job.cost === undefined ? {} : { cost: job.cost }),
  startedAt: job._creationTime,
  updatedAt: job.updatedAt,
});

const exportView = (job: Doc<'exports'>): Infer<typeof vJob> => ({
  id: job._id,
  status: job.status,
  project: job.project,
  ...(job.error === undefined ? {} : { error: job.error }),
  ...(job.progress === undefined ? {} : { progress: job.progress }),
  ...(job.src === undefined ? {} : { url: mediaUrl(job.src) }),
  startedAt: job._creationTime,
  updatedAt: job.updatedAt,
});

async function start(
  ctx: MutationCtx,
  owner: Id<'users'>,
  { project, item, into, language, fps }: TranscribeArgs,
) {
  const stored = await findProject(ctx, owner, project);
  if (!stored) throw new ConvexError(`There is no project named ${project}.`);
  const source = await ownSource(
    ctx,
    owner,
    findSource(await documentOf(ctx, stored), item, fps ?? DEFAULT_FPS),
  );
  if (typeof source === 'string') throw new ConvexError(source);
  const running = await ctx.db
    .query('jobs')
    .withIndex('by_owner_kind_status', q =>
      q.eq('owner', owner).eq('kind', 'transcribe').eq('status', 'running'),
    )
    .take(MAX_RUNNING_JOBS);
  if (running.length >= MAX_RUNNING_JOBS) {
    throw new ConvexError(
      `${MAX_RUNNING_JOBS} transcriptions are already running. Wait for one to finish.`,
    );
  }
  const job = await ctx.db.insert('jobs', {
    owner,
    project,
    kind: 'transcribe',
    status: 'running',
    item,
    ...(into === undefined ? {} : { captions: into }),
    ...(language === undefined ? {} : { language }),
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.model.captions.run, {
    job,
    fps: fps ?? DEFAULT_FPS,
  });
  // Ends the job even if its action dies without saying why.
  await ctx.scheduler.runAfter(JOB_TIMEOUT, internal.model.captions.fail, {
    job,
    error:
      "The transcription didn't finish in time and was stopped. Try again, or a shorter clip.",
  });
  return job;
}

/**
 * The source, when its file is one the owner uploaded or a public URL, or
 * why it can't be used. Uploads are readable by anyone with the hash, so this
 * keeps a job from reading someone else's file.
 */
export async function ownSource(
  ctx: QueryCtx,
  owner: Id<'users'>,
  source: Source | string,
): Promise<Source | string> {
  if (typeof source === 'string' || !('key' in source.file)) return source;
  return !(await ownsKey(ctx, owner, source.file.key))
    ? "The video's file isn't one of your uploads."
    : source;
}

async function read(ctx: QueryCtx, owner: Id<'users'>, id: string) {
  const jobId = ctx.db.normalizeId('jobs', id);
  const job = jobId && (await ctx.db.get('jobs', jobId));
  if (job) return job.owner === owner ? view(job) : null;
  const exportId = ctx.db.normalizeId('exports', id);
  const exported = exportId && (await ctx.db.get('exports', exportId));
  return exported?.owner === owner ? exportView(exported) : null;
}

/** Starts transcribing a video item, and returns the job's id. */
const transcribeVideo = mutation({
  args: vTranscribeArgs,
  handler: async (ctx, args) => start(ctx, await requireUser(ctx), args),
});

/** A job of the signed-in person, or `null`. */
const job = query({
  args: { id: v.string() },
  handler: async (ctx, { id }) => read(ctx, await requireUser(ctx), id),
});

export const captionsApi = { transcribe: transcribeVideo, job };

/** `transcribe` for a user that an agent acts for. */
export const transcribeForUser = internalMutation({
  args: { userId: v.id('users'), ...vTranscribeArgs },
  handler: (ctx, { userId, ...args }) => start(ctx, userId, args),
});

/** `job` for a user that an agent acts for. */
export const jobForUser = internalQuery({
  args: { userId: v.id('users'), id: v.string() },
  handler: (ctx, { userId, id }) => read(ctx, userId, id),
});

/** What a running job transcribes, read again in case the project changed. */
export const source = internalQuery({
  args: { job: v.id('jobs'), fps: v.number() },
  handler: async (ctx, { job: id, fps }) => {
    const job = await ctx.db.get('jobs', id);
    if (!job || job.status !== 'running') return null;
    const stored = await findProject(ctx, job.owner, job.project);
    const found = await ownSource(
      ctx,
      job.owner,
      findSource(await documentOf(ctx, stored), job.item ?? '', fps),
    );
    return { language: job.language, source: found, owner: job.owner };
  },
});

/** Does a job's work: downloads the video, transcribes it and writes captions. */
export const run = internalAction({
  args: { job: v.id('jobs'), fps: v.number() },
  handler: async (ctx, { job, fps }) => {
    try {
      const found = await ctx.runQuery(internal.model.captions.source, {
        job,
        fps,
      });
      if (!found) return;
      const { source, language, owner } = found;
      if (typeof source === 'string') {
        await ctx.runMutation(internal.model.captions.fail, {
          job,
          error: source,
        });
        return;
      }
      const key = 'key' in source.file ? source.file.key : null;
      const packed = key
        ? await ctx.runQuery(internal.model.transcripts.storedForKey, {
            owner,
            key,
          })
        : null;
      const stored = packed ? unpackTranscript(packed) : null;
      if (stored && covers(stored, source)) {
        await ctx.runMutation(internal.model.captions.finish, {
          job,
          scene: source.scene,
          cues: cuesFor(stored, [source]),
          cost: 0,
        });
        return;
      }
      const result = await transcribeSource(ctx, source, language);
      if (key) {
        await ctx
          .runMutation(internal.model.transcripts.keepHeard, {
            owner,
            key,
            segments: result.segments,
            words: result.words,
            ...(language === undefined ? {} : { language }),
            from: source.from,
            ...(source.to === undefined ? {} : { to: source.to }),
          })
          .catch(error => logFailure('transcript.keep', { job }, error));
      }
      await ctx.runMutation(internal.model.captions.finish, {
        job,
        scene: source.scene,
        cues: toCues(result.segments, result.words, source),
        cost: result.cost,
      });
    } catch (error) {
      logFailure('captions.transcribe', { job }, error);
      await ctx.runMutation(internal.model.captions.fail, {
        job,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  },
});

const vMediaFile = v.union(
  v.object({ key: v.string() }),
  v.object({ url: v.string() }),
);
const vTimed = { start: v.number(), end: v.number(), text: v.string() };

async function transcribeSource(
  ctx: ActionCtx,
  source: Source,
  language: string | undefined,
): Promise<Transcription> {
  const parts = await soundParts(
    await fileUrl(source.file),
    source.from,
    source.to,
    PIECE_SIZE,
  ).catch(() => null);
  if (!parts) return transcribe(source.file, language);
  const length = (parts.at(-1)?.keepTo ?? 0) - (parts[0]?.keepFrom ?? 0);
  if (length > MAX_TRANSCRIBE_SECONDS) {
    throw new Error(
      `The sound is ${Math.round(length / 60)} minutes long, over the ${MAX_TRANSCRIBE_SECONDS / 60} minutes one transcription takes. Trim the video first.`,
    );
  }
  const results: Transcription[] = [];
  for (let at = 0; at < parts.length; at += PIECE_CONCURRENCY) {
    results.push(
      ...(await Promise.all(
        parts.slice(at, at + PIECE_CONCURRENCY).map(part =>
          ctx.runAction(internal.model.captions.piece, {
            file: source.file,
            ...part,
            ...(language === undefined ? {} : { language }),
          }),
        ),
      )),
    );
  }
  const costs = results.flatMap(({ cost }) =>
    cost === undefined ? [] : [cost],
  );
  return {
    segments: results.flatMap(({ segments }) => segments),
    words: results.flatMap(({ words }) => words),
    ...(costs.length ? { cost: costs.reduce((sum, cost) => sum + cost) } : {}),
  };
}

export const piece = internalAction({
  args: {
    file: vMediaFile,
    keepFrom: v.number(),
    keepTo: v.number(),
    language: v.optional(v.string()),
  },
  returns: v.object({
    segments: v.array(v.object(vTimed)),
    words: v.array(v.object(vTimed)),
    cost: v.optional(v.number()),
  }),
  handler: async (_, { file, language, ...part }): Promise<Transcription> => {
    const cut = await soundPiece(await fileUrl(file as MediaFile), part);
    if (!cut) throw new ConvexError("The video's sound couldn't be read.");
    try {
      return keepPart(
        await transcribeBytes(cut.bytes, cut.format, language),
        cut.start,
        part,
      );
    } catch (error) {
      throw new ConvexError(
        error instanceof Error ? error.message : String(error),
      );
    }
  },
});

/** Writes a finished job's captions and marks it done. */
export const finish = internalMutation({
  args: {
    job: v.id('jobs'),
    scene: v.string(),
    cues: v.array(
      v.object({ ...vTimed, words: v.optional(v.array(v.object(vTimed))) }),
    ),
    cost: v.optional(v.number()),
  },
  handler: async (ctx, { job: id, scene, cues, cost }) => {
    const job = await ctx.db.get('jobs', id);
    if (!job || job.status !== 'running') return;
    try {
      await runAction(ctx, job.owner, job.project, setCaptions, {
        ...(job.captions === undefined ? { scene } : { id: job.captions }),
        cues,
      });
    } catch (error) {
      logFailure('captions.write', { job: id, project: job.project }, error);
      await ctx.db.patch('jobs', id, {
        status: 'failed',
        error:
          error instanceof ConvexError ? String(error.data) : String(error),
        ...(cost === undefined ? {} : { cost }),
        updatedAt: Date.now(),
      });
      return;
    }
    const stored = await findProject(ctx, job.owner, job.project);
    const captions =
      job.captions ??
      (await documentOf(ctx, stored)).items.find(
        item => item.type === 'captions' && item.scene === scene,
      )?.id;
    await ctx.db.patch('jobs', id, {
      status: 'done',
      ...(captions === undefined ? {} : { captions }),
      ...(cost === undefined ? {} : { cost }),
      updatedAt: Date.now(),
    });
  },
});

/** Marks a job failed, with a message a person or agent can act on. */
export const fail = internalMutation({
  args: { job: v.id('jobs'), error: v.string() },
  handler: async (ctx, { job, error }) => {
    const current = await ctx.db.get('jobs', job);
    if (!current || current.status !== 'running') return;
    await ctx.db.patch('jobs', job, {
      status: 'failed',
      error,
      updatedAt: Date.now(),
    });
  },
});
