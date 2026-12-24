import { type Cue, parseCues, serializeCues, withCuesMoved } from './captions';
import { clipOf, cutRange, unusedName } from './clips';
import { speedOf } from './sound';
import type { EditorItem, ItemType } from './types';

export interface TranscriptWord {
  start: number;
  end: number;
  text: string;
  filler?: boolean;
  speaker?: number;
}

export interface Transcript {
  words: TranscriptWord[];
  lines: number[];
}

export interface FileRange {
  from: number;
  to: number;
}

export interface TakePart {
  id: string;
  start: number;
  end: number;
  from: number;
  to: number;
  speed: number;
}

export interface TranscriptTarget {
  sceneLength: number;
  typeOf: (item: EditorItem) => ItemType | undefined;
  framesToSeconds: (frames: number) => number;
  newId: () => string;
}

const EDGE = 0.15;
const SNAP = 0.3;

const playsSound = (item: EditorItem) =>
  item.type === 'video' || item.type === 'audio';

export const fileOf = (item: EditorItem) =>
  playsSound(item) && typeof item.values.src === 'string' && item.values.src
    ? item.values.src
    : null;

export function takeParts(
  items: readonly EditorItem[],
  scene: string,
  src: string,
  sceneLength: number,
  fps: number,
): TakePart[] {
  return items
    .filter(item => item.scene === scene && fileOf(item) === src)
    .map(item => {
      const clip = clipOf(item, sceneLength);
      const speed = speedOf(item.values);
      const from = Number(item.values.start ?? 0);
      return {
        id: item.id,
        start: clip.start,
        end: clip.end,
        from,
        to: from + ((clip.end - clip.start) / fps) * speed,
        speed,
      };
    })
    .filter(part => part.speed > 0)
    .sort((a, b) => a.start - b.start);
}

export function wordFrames(
  parts: readonly TakePart[],
  word: { start: number; end: number },
  fps: number,
): { start: number; end: number } | null {
  const middle = (word.start + word.end) / 2;
  const part = parts.find(each => middle >= each.from && middle < each.to);
  if (!part) return null;
  const place = (time: number) =>
    part.start + ((time - part.from) / part.speed) * fps;
  return {
    start: place(Math.max(word.start, part.from)),
    end: place(Math.min(word.end, part.to)),
  };
}

export function cutSpan(
  words: readonly TranscriptWord[],
  first: number,
  last: number,
): FileRange {
  const before = words[first - 1];
  const after = words[last + 1];
  const start = words[first].start;
  const end = words[last].end;
  return {
    from: Math.max(
      0,
      start - (before ? Math.min(EDGE, (start - before.end) / 2) : EDGE),
    ),
    to: end + (after ? Math.min(EDGE, (after.start - end) / 2) : EDGE),
  };
}

export function takeOf(items: readonly EditorItem[], id: string) {
  const item = items.find(each => each.id === id);
  const src = item && fileOf(item);
  if (!item || !src) {
    throw new Error('Name a video or sound item that plays a file.');
  }
  return { scene: item.scene, src };
}

function withClips(
  items: readonly EditorItem[],
  scene: string,
  src: string,
  sceneLength: number,
): EditorItem[] {
  return items.map(item =>
    item.clip || item.scene !== scene || fileOf(item) !== src
      ? item
      : { ...item, clip: clipOf(item, sceneLength) },
  );
}

export function cutFile(
  items: readonly EditorItem[],
  item: string,
  ranges: readonly FileRange[],
  target: TranscriptTarget,
): EditorItem[] {
  const { scene, src } = takeOf(items, item);
  const fps = 1 / target.framesToSeconds(1);
  let result = withClips(items, scene, src, target.sceneLength);
  for (const range of [...ranges].sort((a, b) => b.from - a.from)) {
    const parts = takeParts(result, scene, src, target.sceneLength, fps);
    for (const part of [...parts].reverse()) {
      const from = Math.max(range.from, part.from);
      const to = Math.min(range.to, part.to);
      if (to <= from) continue;
      const start = Math.round(
        part.start + ((from - part.from) / part.speed) * fps,
      );
      const end = Math.round(
        part.start + ((to - part.from) / part.speed) * fps,
      );
      if (end <= start) continue;
      result = cutRange(result, {
        scene,
        from: start,
        to: end,
        ripple: true,
        sceneLength: target.sceneLength,
        typeOf: target.typeOf,
        framesToSeconds: target.framesToSeconds,
        newId: target.newId,
      });
    }
  }
  return result;
}

interface Gap {
  before?: TakePart;
  after?: TakePart;
  from: number;
  to: number;
}

function gapsOf(parts: readonly TakePart[], fps: number): Gap[] {
  const near = 1.5 / fps;
  const gaps: Gap[] = [];
  if (parts[0] && parts[0].from > near) {
    gaps.push({ after: parts[0], from: 0, to: parts[0].from });
  }
  for (const [index, part] of parts.entries()) {
    const next = parts[index + 1];
    if (!next) {
      gaps.push({ before: part, from: part.to, to: Number.POSITIVE_INFINITY });
    } else if (next.from - part.to > near) {
      gaps.push({ before: part, after: next, from: part.to, to: next.from });
    }
  }
  return gaps;
}

function withTimeOpened(
  items: readonly EditorItem[],
  scene: string,
  at: number,
  length: number,
  framesToSeconds: (frames: number) => number,
): EditorItem[] {
  const start = (frame: number) => (frame >= at ? frame + length : frame);
  const end = (frame: number) => (frame > at ? frame + length : frame);
  return items.map(each => {
    const item = withCuesMoved(each, scene, framesToSeconds, { start, end });
    if (item.scene !== scene || !item.clip) return item;
    return {
      ...item,
      clip: { start: start(item.clip.start), end: end(item.clip.end) },
      keyframes: item.keyframes?.map(keyframe => ({
        ...keyframe,
        frame: start(keyframe.frame),
      })),
    };
  });
}

function withCue(
  items: EditorItem[],
  scene: string,
  cue: Cue | null,
): EditorItem[] {
  if (!cue) return items;
  const index = items.findIndex(
    item => item.type === 'captions' && item.scene === scene,
  );
  if (index < 0) return items;
  const captions = items[index];
  const next = [...items];
  next[index] = {
    ...captions,
    values: {
      ...captions.values,
      cues: serializeCues([...parseCues(captions.values.cues), cue]),
    },
  };
  return next;
}

export function restoreFile(
  items: readonly EditorItem[],
  item: string,
  range: FileRange,
  target: TranscriptTarget,
  words: readonly TranscriptWord[] = [],
): EditorItem[] {
  const { scene, src } = takeOf(items, item);
  const fps = 1 / target.framesToSeconds(1);
  const clipped = withClips(items, scene, src, target.sceneLength);
  const parts = takeParts(clipped, scene, src, target.sceneLength, fps);
  const overlap = (gap: Gap) =>
    Math.min(range.to, gap.to) - Math.max(range.from, gap.from);
  const gap = gapsOf(parts, fps)
    .filter(each => overlap(each) > 0)
    .sort((a, b) => overlap(b) - overlap(a))[0];
  if (!gap) throw new Error('Those words already play.');
  let from = Math.max(range.from, gap.from);
  let to = Math.min(range.to, gap.to);
  if (from - gap.from < SNAP) from = gap.from;
  if (Number.isFinite(gap.to) && gap.to - to < SNAP) to = gap.to;
  const near = gap.before ?? gap.after!;
  const length = Math.round(((to - from) / near.speed) * fps);
  if (length < 1) return clipped;
  const at = gap.before ? gap.before.end : gap.after!.start;
  const opened = withTimeOpened(
    clipped,
    scene,
    at,
    length,
    target.framesToSeconds,
  );
  const before = gap.before && from === gap.from ? gap.before : undefined;
  const after =
    gap.after && to === gap.to && gap.after.speed === near.speed
      ? gap.after
      : undefined;
  const placed = words
    .filter(word => word.start >= from && word.end <= to)
    .map(word => ({
      start: (at + ((word.start - from) / near.speed) * fps) / fps,
      end: (at + ((word.end - from) / near.speed) * fps) / fps,
      text: word.text,
    }));
  const cue: Cue | null = placed.length
    ? {
        start: at / fps,
        end: (at + length) / fps,
        text: placed.map(word => word.text).join(' '),
        words: placed,
      }
    : null;
  const grown = (id: string, update: (part: EditorItem) => EditorItem) =>
    opened.map(each => (each.id === id ? update(each) : each));

  if (before && after) {
    const later = opened.find(each => each.id === after.id)!;
    return withCue(
      grown(before.id, part => ({
        ...part,
        clip: { start: part.clip!.start, end: later.clip!.end },
        values: {
          ...part.values,
          ...('fadeOut' in later.values
            ? { fadeOut: later.values.fadeOut }
            : {}),
        },
      })).filter(each => each.id !== after.id),
      scene,
      cue,
    );
  }
  if (before) {
    return withCue(
      grown(before.id, part => ({
        ...part,
        clip: { start: part.clip!.start, end: part.clip!.end + length },
      })),
      scene,
      cue,
    );
  }
  if (after) {
    return withCue(
      grown(after.id, part => ({
        ...part,
        clip: { start: at, end: part.clip!.end },
        values: { ...part.values, start: from },
      })),
      scene,
      cue,
    );
  }
  const model = opened.find(each => each.id === near.id)!;
  const part: EditorItem = {
    ...model,
    id: target.newId(),
    name: unusedName(opened, model.name),
    clip: { start: at, end: at + length },
    values: {
      ...model.values,
      start: from,
      ...('fadeIn' in model.values ? { fadeIn: 0 } : {}),
      ...('fadeOut' in model.values ? { fadeOut: 0 } : {}),
    },
  };
  delete part.keyframes;
  const index = opened.findIndex(each => each.id === near.id);
  return withCue(
    [...opened.slice(0, index + 1), part, ...opened.slice(index + 1)],
    scene,
    cue,
  );
}
