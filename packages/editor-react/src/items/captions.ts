// Captions: lines of text, each shown from a start to an end time. A captions
// item keeps its lines in its `cues` value as JSON, so they are saved, synced
// and undone like any other value. Times are in seconds from the start of the
// item's scene. Everything here is pure, so actions can use it on the server.

import type { EditorItem } from './types';

/** A word of a line, timed, for word-by-word highlighting. */
export interface CaptionWord {
  start: number;
  end: number;
  text: string;
}

/** One line of captions. */
export interface Cue {
  /** When the line shows, in seconds from the start of the scene. */
  start: number;
  /** When it stops showing, in seconds. */
  end: number;
  text: string;
  /** The line's words with their own times, when a transcription gave them. */
  words?: CaptionWord[];
}

const isTimed = (value: unknown): value is { start: number; end: number } =>
  !!value &&
  typeof value === 'object' &&
  Number.isFinite((value as Cue).start) &&
  Number.isFinite((value as Cue).end);

/** Puts cues in order of their start, and drops any that can't show. */
export function normalizeCues(cues: readonly Cue[]): Cue[] {
  return cues
    .filter(cue => cue.end > cue.start && cue.start >= 0)
    .map(cue => {
      const text = cue.text.trim();
      const words = cue.words?.filter(
        word => isTimed(word) && typeof word.text === 'string',
      );
      return words?.length
        ? { start: cue.start, end: cue.end, text, words }
        : { start: cue.start, end: cue.end, text };
    })
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Reads the cues an item stores, or none when they can't be read. */
export function parseCues(value: unknown): Cue[] {
  if (typeof value !== 'string' || value === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return normalizeCues(
    parsed.filter(
      (cue): cue is Cue =>
        isTimed(cue) && typeof (cue as Cue).text === 'string',
    ),
  );
}

/** The value an item stores for its cues. */
export function serializeCues(cues: readonly Cue[]): string {
  return JSON.stringify(normalizeCues(cues));
}

export interface FrameMap {
  start: (frame: number) => number;
  end: (frame: number) => number;
}

export function withCuesMoved(
  item: EditorItem,
  scene: string,
  framesToSeconds: (frames: number) => number,
  map: FrameMap,
): EditorItem {
  if (item.scene !== scene || typeof item.values.cues !== 'string') return item;
  const fps = 1 / framesToSeconds(1);
  const seconds = (frame: number) => Math.round((frame / fps) * 1000) / 1000;
  const timed = <T extends CaptionWord>(span: T): T => ({
    ...span,
    start: seconds(map.start(span.start * fps)),
    end: seconds(map.end(span.end * fps)),
  });
  const cues = parseCues(item.values.cues).map(cue => ({
    ...timed(cue),
    ...(cue.words
      ? { words: cue.words.map(timed).filter(word => word.end > word.start) }
      : {}),
  }));
  return { ...item, values: { ...item.values, cues: serializeCues(cues) } };
}

/** The line showing at a time, if any. A later line wins where two overlap. */
export function cueAt(cues: readonly Cue[], time: number): Cue | null {
  let found: Cue | null = null;
  for (const cue of cues) {
    if (cue.start > time) break;
    if (time < cue.end) found = cue;
  }
  return found;
}

/**
 * Reads a time such as `00:01:02,500` (SRT), `01:02.500` (WebVTT) or `1:02`,
 * in seconds, or `null` when it isn't one.
 */
function parseTime(text: string): number | null {
  const match = text
    .trim()
    .match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!match) return null;
  const [, hours, minutes, seconds, fraction] = match;
  return (
    Number(hours ?? 0) * 3600 +
    Number(minutes) * 60 +
    Number(seconds) +
    (fraction ? Number(fraction.padEnd(3, '0')) / 1000 : 0)
  );
}

/**
 * Reads SubRip (.srt) or WebVTT (.vtt) captions. Numbering, styling notes and
 * cue settings are skipped, and tags such as `<i>` are dropped from the text.
 */
export function parseSubtitles(source: string): Cue[] {
  const blocks = source
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const timing = lines.findIndex(line => line.includes('-->'));
    if (timing === -1) continue;
    const [from, rest = ''] = lines[timing].split('-->');
    // WebVTT puts cue settings after the end time.
    const to = rest.trim().split(/\s+/)[0] ?? '';
    const start = parseTime(from);
    const end = parseTime(to);
    if (start === null || end === null) continue;
    const text = lines
      .slice(timing + 1)
      .join('\n')
      .replace(/<[^>]*>/g, '')
      .trim();
    if (text) cues.push({ start, end, text });
  }
  return normalizeCues(cues);
}

/** Writes cues as SubRip (.srt). */
export function toSrt(cues: readonly Cue[]): string {
  const time = (seconds: number) => {
    const millis = Math.round(seconds * 1000);
    const part = (value: number, width: number) =>
      String(value).padStart(width, '0');
    return `${part(Math.floor(millis / 3_600_000), 2)}:${part(
      Math.floor(millis / 60_000) % 60,
      2,
    )}:${part(Math.floor(millis / 1000) % 60, 2)},${part(millis % 1000, 3)}`;
  };
  return normalizeCues(cues)
    .map(
      (cue, index) =>
        `${index + 1}\n${time(cue.start)} --> ${time(cue.end)}\n${cue.text}`,
    )
    .join('\n\n');
}

/** Writes cues as WebVTT (.vtt). */
export function toVtt(cues: readonly Cue[]): string {
  const srt = toSrt(cues).replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return srt ? `WEBVTT\n\n${srt}\n` : 'WEBVTT\n';
}

/**
 * The words of a line with their times: the ones a transcription gave, or,
 * for lines typed or imported without them, the line's time shared out
 * between its words by their length.
 */
export function timedWords(cue: Cue): CaptionWord[] {
  if (cue.words?.length) return cue.words;
  const texts = cue.text.split(/\s+/).filter(Boolean);
  // A space's worth on each word, so short words still get a moment.
  const weights = texts.map(text => text.length + 1);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const length = cue.end - cue.start;
  let at = cue.start;
  return texts.map((text, index) => {
    const start = at;
    at += (length * weights[index]) / total;
    return { start, end: at, text };
  });
}

/** How a captions item shows its lines. */
export interface CaptionDisplay {
  /** `line` shows each whole line; `words` a few words at a time. */
  display?: unknown;
  /** How many words show at once, in `words` mode. */
  wordsAtOnce?: unknown;
  /** Whether the word being spoken gets its own color. */
  highlightWord?: unknown;
}

/** What a captions item shows at a moment. */
export interface CaptionFrame {
  words: { text: string; on?: boolean }[];
  /** When what shows came in, in seconds, for its animation. */
  start: number;
}

/**
 * The words a captions item shows at a time, in seconds from the start of
 * its scene, and which of them is being spoken, or `null` when no line
 * shows.
 */
export function captionAt(
  cues: readonly Cue[],
  time: number,
  { display, wordsAtOnce, highlightWord }: CaptionDisplay,
): CaptionFrame | null {
  const cue = cueAt(cues, time);
  if (!cue) return null;
  const words = timedWords(cue);
  // The word being spoken: the last one that has started, so the gap after
  // a word keeps it lit until the next one starts.
  let spoken = -1;
  words.forEach((word, index) => {
    if (word.start <= time) spoken = index;
  });

  let from = 0;
  let to = words.length;
  let start = cue.start;
  if (display === 'words') {
    const size = Math.max(1, Math.round(Number(wordsAtOnce) || 1));
    const chunk = Math.max(0, Math.floor(spoken / size));
    from = chunk * size;
    to = Math.min(words.length, from + size);
    if (chunk > 0) start = words[from].start;
  }
  return {
    words: words
      .slice(from, to)
      .map((word, index) =>
        highlightWord === true && from + index === spoken
          ? { text: word.text, on: true }
          : { text: word.text },
      ),
    start,
  };
}
