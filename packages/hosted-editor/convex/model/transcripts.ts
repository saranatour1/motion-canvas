import {
  choicesOf,
  cutKinds,
  cutSpan,
  findItem,
  setCaptions,
  suggestCuts,
  takeParts,
} from '@motion-canvas/editor-react/actions';
import { ConvexError, type Infer, v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  type MutationCtx,
  type QueryCtx,
  internalMutation,
  internalQuery,
  query,
} from '../_generated/server';
import { requireUser } from '../lib/access';
import { runAction } from '../lib/actions';
import { MAX_TRANSCRIPT_BYTES } from '../lib/limits';
import { keyFromSrc } from '../lib/media';
import { type ProjectDocument, documentOf, findProject } from '../lib/projects';
import {
  DEFAULT_FPS,
  MODEL,
  type Source,
  cuesFor,
  findSource,
} from '../lib/transcribe';
import {
  type Transcript,
  breakLines,
  cleanLines,
  cleanWords,
  linesOfSegments,
  packTranscript,
  packedTranscriptSize,
  sceneTime,
  tooLongTranscript,
  unpackTranscript,
  vPackedTranscript,
  vTranscriptBy,
  vTranscriptWord,
} from '../lib/transcript';
import { findUpload, keyOf } from './media';

export const vTranscriptTarget = {
  src: v.optional(v.string()),
  project: v.optional(v.string()),
  item: v.optional(v.string()),
  fps: v.optional(v.number()),
};

const vTarget = v.object(vTranscriptTarget);
type Target = Infer<typeof vTarget>;

export const vSetTranscriptArgs = {
  ...vTranscriptTarget,
  words: v.array(vTranscriptWord),
  lines: v.optional(v.array(v.number())),
  language: v.optional(v.string()),
  tool: v.optional(v.string()),
  append: v.optional(v.boolean()),
  captions: v.optional(v.boolean()),
};

export const vSetTranscriptResult = v.object({
  words: v.number(),
  lines: v.number(),
  captions: v.optional(v.string()),
});

const vSuggestion = v.object({
  key: v.string(),
  kind: v.union(...cutKinds.map(kind => v.literal(kind))),
  from: v.number(),
  to: v.number(),
  first: v.number(),
  last: v.number(),
  reason: v.string(),
});

export const vTranscriptPage = v.object({
  words: v.array(
    v.object({
      index: v.number(),
      start: v.number(),
      end: v.number(),
      text: v.string(),
      filler: v.optional(v.boolean()),
      speaker: v.optional(v.number()),
      sceneStart: v.optional(v.number()),
      sceneEnd: v.optional(v.number()),
      cut: v.optional(v.boolean()),
    }),
  ),
  lines: v.array(v.number()),
  suggestions: v.optional(v.array(vSuggestion)),
  total: v.number(),
  next: v.optional(v.number()),
  by: vTranscriptBy,
  tool: v.optional(v.string()),
  language: v.optional(v.string()),
  from: v.number(),
  to: v.optional(v.number()),
});

const PAGE = 1000;
const SUGGEST_PAUSE = 0.8;
const MAX_PAGE = 5000;

interface Found {
  file: Doc<'media'>;
  document?: ProjectDocument;
  source?: Source;
  project?: string;
}

async function uploadAt(ctx: QueryCtx, owner: Id<'users'>, key: string) {
  const file = await findUpload(ctx, owner, key.slice(-64));
  if (!file || file.confirmedAt === undefined || keyOf(file) !== key) {
    throw new ConvexError("The file isn't one of your uploads.");
  }
  if (!/^(audio|video)\//.test(file.type)) {
    throw new ConvexError('Only video and audio files have a transcript.');
  }
  return file;
}

async function find(
  ctx: QueryCtx,
  owner: Id<'users'>,
  { src, project, item, fps }: Target,
): Promise<Found> {
  if (item !== undefined) {
    if (project === undefined) {
      throw new ConvexError('Pass the `project` the item is in.');
    }
    const stored = await findProject(ctx, owner, project);
    if (!stored) throw new ConvexError(`There is no project named ${project}.`);
    const document = await documentOf(ctx, stored);
    const source = findSource(document, item, fps ?? DEFAULT_FPS);
    if (typeof source === 'string') throw new ConvexError(source);
    if (!('key' in source.file)) {
      throw new ConvexError(
        'Only uploaded files keep a transcript. Add the file with add_media or upload_media first.',
      );
    }
    return {
      file: await uploadAt(ctx, owner, source.file.key),
      document,
      source,
      project,
    };
  }
  const key = src === undefined ? null : keyFromSrc(src);
  if (!key) {
    throw new ConvexError(
      'Pass `src`, an uploaded file from list_media, or `project` and `item`.',
    );
  }
  return { file: await uploadAt(ctx, owner, key) };
}

function sourcesLike(
  document: ProjectDocument,
  source: Source,
  fps: number,
): Source[] {
  const key = 'key' in source.file ? source.file.key : null;
  return document.items
    .filter(item => item.scene === source.scene)
    .map(item => findSource(document, item.id, fps))
    .filter(
      (each): each is Source =>
        typeof each !== 'string' && 'key' in each.file && each.file.key === key,
    )
    .sort((a, b) => a.at - b.at);
}

function suggestionsFor(
  document: ProjectDocument,
  item: string,
  words: Transcript['words'],
  fps: number,
) {
  const found = document.items[findItem(document.items, item)];
  const parts = takeParts(
    document.items,
    found.scene,
    String(found.values.src),
    Number.MAX_SAFE_INTEGER,
    fps,
  );
  return suggestCuts(
    words,
    parts,
    fps,
    { pause: SUGGEST_PAUSE },
    choicesOf(document.items, parts),
  );
}

async function transcriptOf(ctx: QueryCtx, file: Doc<'media'>) {
  const row = file.transcriptId
    ? await ctx.db.get('transcripts', file.transcriptId)
    : null;
  return row ? unpackTranscript(row.packed) : null;
}

async function save(
  ctx: MutationCtx,
  file: Doc<'media'>,
  transcript: Transcript,
) {
  const packed = packTranscript(transcript, Date.now());
  if (packedTranscriptSize(packed) > MAX_TRANSCRIPT_BYTES) {
    throw new ConvexError(tooLongTranscript());
  }
  if (file.transcriptId) {
    await ctx.db.replace('transcripts', file.transcriptId, { packed });
    return;
  }
  const transcriptId = await ctx.db.insert('transcripts', { packed });
  await ctx.db.patch('media', file._id, { transcriptId });
}

function joined(
  old: Transcript | null,
  words: Transcript['words'],
  lines: number[] | undefined,
  append: boolean,
) {
  const own = lines === undefined ? breakLines(words) : lines;
  if (!append || !old || old.words.length === 0) {
    return { words, lines: cleanLines(own, words.length) };
  }
  const last = old.words[old.words.length - 1];
  if (words.length > 0 && words[0].start < last.start) {
    throw new ConvexError(
      `Appended words must start at or after the last stored word, at ${last.start} s.`,
    );
  }
  const offset = old.words.length;
  const all = [...old.words, ...words];
  return {
    words: all,
    lines: cleanLines(
      [...old.lines, offset, ...own.map(line => line + offset)],
      all.length,
    ),
  };
}

export const setForUser = internalMutation({
  args: { userId: v.id('users'), ...vSetTranscriptArgs },
  returns: vSetTranscriptResult,
  handler: async (
    ctx,
    { userId, words, lines, language, tool, append, captions, ...target },
  ) => {
    const found = await find(ctx, userId, target);
    const clean = cleanWords(words);
    if (typeof clean === 'string') throw new ConvexError(clean);
    const old = await transcriptOf(ctx, found.file);
    const keep = joined(old, clean, lines, append ?? false);
    const kept = append ? old : null;
    const transcript: Transcript = {
      ...keep,
      by: 'agent',
      ...((tool ?? kept?.tool) === undefined
        ? {}
        : { tool: tool ?? kept?.tool }),
      ...((language ?? kept?.language) === undefined
        ? {}
        : { language: language ?? kept?.language }),
      from: 0,
    };
    await save(ctx, found.file, transcript);
    const result = { words: keep.words.length, lines: keep.lines.length };
    const { document, source, project } = found;
    if (!document || !source || !project || captions === false) return result;
    const cues = cuesFor(
      transcript,
      sourcesLike(document, source, target.fps ?? DEFAULT_FPS),
    );
    if (cues.length === 0) return result;
    await runAction(ctx, userId, project, setCaptions, {
      scene: source.scene,
      cues,
    });
    const written = (
      await documentOf(ctx, await findProject(ctx, userId, project))
    ).items.find(
      item => item.type === 'captions' && item.scene === source.scene,
    );
    return written ? { ...result, captions: written.name } : result;
  },
});

export const getForUser = internalQuery({
  args: {
    userId: v.id('users'),
    ...vTranscriptTarget,
    offset: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  returns: v.union(vTranscriptPage, v.null()),
  handler: async (ctx, { userId, offset, limit, ...target }) => {
    const found = await find(ctx, userId, target);
    const transcript = await transcriptOf(ctx, found.file);
    if (!transcript) return null;
    const sources =
      found.document && found.source
        ? sourcesLike(found.document, found.source, target.fps ?? DEFAULT_FPS)
        : null;
    const first = Math.max(0, Math.floor(offset ?? 0));
    const size = Math.min(MAX_PAGE, Math.max(1, Math.floor(limit ?? PAGE)));
    const end = Math.min(transcript.words.length, first + size);
    const words = transcript.words.slice(first, end).map((word, at) => {
      const index = first + at;
      if (!sources) return { index, ...word };
      const placed = sceneTime(sources, word.start, word.end);
      return placed
        ? { index, ...word, sceneStart: placed.start, sceneEnd: placed.end }
        : { index, ...word, cut: true };
    });
    const suggestions =
      found.document && target.item !== undefined
        ? suggestionsFor(
            found.document,
            target.item,
            transcript.words,
            target.fps ?? DEFAULT_FPS,
          ).filter(
            each =>
              each.first < end && Math.max(each.first, each.last) >= first,
          )
        : null;
    return {
      words,
      lines: transcript.lines.filter(line => line >= first && line < end),
      ...(suggestions ? { suggestions } : {}),
      total: transcript.words.length,
      ...(end < transcript.words.length ? { next: end } : {}),
      by: transcript.by,
      ...(transcript.tool === undefined ? {} : { tool: transcript.tool }),
      ...(transcript.language === undefined
        ? {}
        : { language: transcript.language }),
      from: transcript.from,
      ...(transcript.to === undefined ? {} : { to: transcript.to }),
    };
  },
});

export const spansForUser = internalQuery({
  args: {
    userId: v.id('users'),
    project: v.string(),
    item: v.string(),
    ranges: v.array(v.object({ first: v.number(), last: v.number() })),
  },
  returns: v.array(
    v.object({
      from: v.number(),
      to: v.number(),
      words: v.array(
        v.object({ start: v.number(), end: v.number(), text: v.string() }),
      ),
    }),
  ),
  handler: async (ctx, { userId, project, item, ranges }) => {
    const found = await find(ctx, userId, { project, item });
    const transcript = await transcriptOf(ctx, found.file);
    if (!transcript) {
      throw new ConvexError(
        'The file has no transcript yet. Send one with set_transcript first.',
      );
    }
    const { words } = transcript;
    return ranges.map(({ first, last }) => {
      if (
        !Number.isInteger(first) ||
        !Number.isInteger(last) ||
        first < 0 ||
        last < first ||
        last >= words.length
      ) {
        throw new ConvexError(
          `Word ranges go from \`first\` to \`last\`, indexes from 0 to ${words.length - 1}.`,
        );
      }
      return {
        ...cutSpan(words, first, last),
        words: words
          .slice(first, last + 1)
          .map(({ start, end, text }) => ({ start, end, text })),
      };
    });
  },
});

export const storedForKey = internalQuery({
  args: { owner: v.id('users'), key: v.string() },
  returns: v.union(vPackedTranscript, v.null()),
  handler: async (ctx, { owner, key }) => {
    const file = await findUpload(ctx, owner, key.slice(-64));
    if (!file || keyOf(file) !== key || !file.transcriptId) return null;
    return (await ctx.db.get('transcripts', file.transcriptId))?.packed ?? null;
  },
});

const vSegment = v.object({
  start: v.number(),
  end: v.number(),
  text: v.string(),
});

export const keepHeard = internalMutation({
  args: {
    owner: v.id('users'),
    key: v.string(),
    segments: v.array(vSegment),
    words: v.array(vSegment),
    language: v.optional(v.string()),
    from: v.number(),
    to: v.optional(v.number()),
  },
  handler: async (ctx, { owner, key, segments, words, language, from, to }) => {
    const file = await findUpload(ctx, owner, key.slice(-64));
    if (!file || keyOf(file) !== key) return;
    const old = await transcriptOf(ctx, file);
    if (old?.by === 'agent') return;
    const clean = cleanWords(words);
    if (typeof clean === 'string' || clean.length === 0) return;
    const transcript: Transcript = {
      words: clean,
      lines: cleanLines(linesOfSegments(segments, clean), clean.length),
      by: 'editor',
      tool: MODEL,
      ...(language === undefined ? {} : { language }),
      from,
      ...(to === undefined ? {} : { to }),
    };
    if (
      packedTranscriptSize(packTranscript(transcript, 0)) > MAX_TRANSCRIPT_BYTES
    ) {
      return;
    }
    await save(ctx, file, transcript);
  },
});

const forFile = query({
  args: { src: v.string() },
  returns: v.union(
    v.object({ words: v.array(vTranscriptWord), lines: v.array(v.number()) }),
    v.null(),
  ),
  handler: async (ctx, { src }) => {
    const owner = await requireUser(ctx);
    const key = keyFromSrc(src);
    if (!key) return null;
    const file = await findUpload(ctx, owner, key.slice(-64));
    if (!file || keyOf(file) !== key) return null;
    const transcript = await transcriptOf(ctx, file);
    return transcript && { words: transcript.words, lines: transcript.lines };
  },
});

export const transcriptsApi = { forFile };
