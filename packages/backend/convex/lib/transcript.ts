import { v } from 'convex/values';
import { MAX_TRANSCRIPT_BYTES } from './limits';
import type { Segment, Source } from './transcribe';

export const vTranscriptWord = v.object({
  start: v.number(),
  end: v.number(),
  text: v.string(),
  filler: v.optional(v.boolean()),
  speaker: v.optional(v.number()),
});

export type TranscriptWord = typeof vTranscriptWord.type;

export const vTranscriptBy = v.union(v.literal('agent'), v.literal('editor'));

export const vPackedTranscript = v.object({
  times: v.bytes(),
  text: v.string(),
  lines: v.bytes(),
  filler: v.optional(v.bytes()),
  speakers: v.optional(v.bytes()),
  by: vTranscriptBy,
  tool: v.optional(v.string()),
  language: v.optional(v.string()),
  from: v.number(),
  to: v.optional(v.number()),
  updatedAt: v.number(),
});

export type PackedTranscript = typeof vPackedTranscript.type;

export interface Transcript {
  words: TranscriptWord[];
  lines: number[];
  by: PackedTranscript['by'];
  tool?: string;
  language?: string;
  from: number;
  to?: number;
}

const SEPARATOR = '\n';
const MAX_SPEAKER = 254;
const LINE_GAP = 0.6;
const LINE_WORDS = 12;

const roundTime = (time: number) => Math.round(time * 1000) / 1000;

export function cleanWords(
  words: readonly TranscriptWord[],
): TranscriptWord[] | string {
  const clean: TranscriptWord[] = [];
  for (const [index, word] of words.entries()) {
    const text = word.text.replace(/\s+/g, ' ').trim();
    if (text === '') continue;
    if (
      !Number.isFinite(word.start) ||
      !Number.isFinite(word.end) ||
      word.start < 0 ||
      word.end < word.start
    ) {
      return `Word ${index} ("${text}") needs a start of 0 or more and an end at or after it, in seconds of the file.`;
    }
    if (
      word.speaker !== undefined &&
      !(
        Number.isInteger(word.speaker) &&
        word.speaker >= 0 &&
        word.speaker <= MAX_SPEAKER
      )
    ) {
      return `Word ${index} ("${text}") has a speaker that isn't a whole number from 0 to ${MAX_SPEAKER}.`;
    }
    clean.push({
      start: roundTime(word.start),
      end: roundTime(word.end),
      text,
      ...(word.filler ? { filler: true } : {}),
      ...(word.speaker === undefined ? {} : { speaker: word.speaker }),
    });
  }
  return clean.sort((a, b) => a.start - b.start || a.end - b.end);
}

export function breakLines(words: readonly TranscriptWord[]): number[] {
  const lines: number[] = [];
  let count = 0;
  for (const [index, word] of words.entries()) {
    const before = words[index - 1];
    const starts =
      !before ||
      count >= LINE_WORDS ||
      word.start - before.end > LINE_GAP ||
      word.speaker !== before.speaker ||
      (/[.?!]["')\]]?$/.test(before.text) && count >= 3);
    if (starts) {
      lines.push(index);
      count = 0;
    }
    count++;
  }
  return lines;
}

export function cleanLines(lines: readonly number[], count: number): number[] {
  if (count === 0) return [];
  const inside = lines.filter(
    line => Number.isInteger(line) && line > 0 && line < count,
  );
  return [0, ...new Set(inside)].sort((a, b) => a - b);
}

export function linesOfSegments(
  segments: readonly Segment[],
  words: readonly Segment[],
): number[] {
  return segments.flatMap(segment => {
    const index = words.findIndex(word => word.start >= segment.start - 0.01);
    return index < 0 ? [] : [index];
  });
}

export function packTranscript(
  transcript: Transcript,
  updatedAt: number,
): PackedTranscript {
  const { words } = transcript;
  return {
    times: Float32Array.from(words.flatMap(word => [word.start, word.end]))
      .buffer,
    text: words.map(word => word.text).join(SEPARATOR),
    lines: Uint32Array.from(cleanLines(transcript.lines, words.length)).buffer,
    ...(words.some(word => word.filler)
      ? { filler: Uint8Array.from(words, word => (word.filler ? 1 : 0)).buffer }
      : {}),
    ...(words.some(word => word.speaker !== undefined)
      ? {
          speakers: Uint8Array.from(words, word =>
            word.speaker === undefined ? 0 : word.speaker + 1,
          ).buffer,
        }
      : {}),
    by: transcript.by,
    ...(transcript.tool === undefined ? {} : { tool: transcript.tool }),
    ...(transcript.language === undefined
      ? {}
      : { language: transcript.language }),
    from: transcript.from,
    ...(transcript.to === undefined ? {} : { to: transcript.to }),
    updatedAt,
  };
}

export function unpackTranscript(packed: PackedTranscript): Transcript {
  const times = new Float32Array(packed.times);
  const filler = packed.filler ? new Uint8Array(packed.filler) : null;
  const speakers = packed.speakers ? new Uint8Array(packed.speakers) : null;
  const words = packed.text === '' ? [] : packed.text.split(SEPARATOR);
  return {
    words: words.map((text, index) => ({
      start: roundTime(times[index * 2]),
      end: roundTime(times[index * 2 + 1]),
      text,
      ...(filler?.[index] ? { filler: true } : {}),
      ...(speakers?.[index] ? { speaker: speakers[index] - 1 } : {}),
    })),
    lines: Array.from(new Uint32Array(packed.lines)),
    by: packed.by,
    ...(packed.tool === undefined ? {} : { tool: packed.tool }),
    ...(packed.language === undefined ? {} : { language: packed.language }),
    from: packed.from,
    ...(packed.to === undefined ? {} : { to: packed.to }),
  };
}

export const packedTranscriptSize = (packed: PackedTranscript) =>
  packed.times.byteLength +
  packed.lines.byteLength +
  (packed.filler?.byteLength ?? 0) +
  (packed.speakers?.byteLength ?? 0) +
  new TextEncoder().encode(packed.text).byteLength;

export const tooLongTranscript = () =>
  `The transcript is over ${Math.round(MAX_TRANSCRIPT_BYTES / 1000)} KB, the most one file keeps.`;

export const covers = (transcript: Transcript, source: Source) =>
  transcript.from <= source.from &&
  (transcript.to === undefined ||
    (source.to !== undefined && source.to <= transcript.to));

export function sceneTime(
  sources: readonly Source[],
  start: number,
  end: number,
): { start: number; end: number } | null {
  const middle = (start + end) / 2;
  const source = sources.find(
    each => middle >= each.from && (each.to === undefined || middle < each.to),
  );
  if (!source) return null;
  const speed = source.speed ?? 1;
  const place = (time: number) =>
    roundTime((time - source.from) / speed + source.at);
  const last = source.to ?? Number.POSITIVE_INFINITY;
  return {
    start: place(Math.max(start, source.from)),
    end: place(Math.min(end, last)),
  };
}
