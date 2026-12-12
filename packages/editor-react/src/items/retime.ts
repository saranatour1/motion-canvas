import {parseCues, serializeCues} from './captions';
import {clipOf, splitClip, unusedName} from './clips';
import {speedOf} from './sound';
import type {EditorItem, ItemType} from './types';

interface RetimeTarget {
  scene: string;
  ids?: readonly string[];
  sceneLength: number;
  typeOf: (item: EditorItem) => ItemType | undefined;
  framesToSeconds: (frames: number) => number;
  newId: () => string;
}

interface FrameMap {
  start: (frame: number) => number;
  end: (frame: number) => number;
  key: (frame: number) => number;
}

const playsFile = (type: ItemType | undefined) => !!type?.trimStart;

function targeted(item: EditorItem, {scene, ids}: RetimeTarget) {
  return ids ? ids.includes(item.id) : item.scene === scene && !!item.clip;
}

function cutAt(
  item: EditorItem,
  frames: number[],
  {sceneLength, typeOf, framesToSeconds, newId}: RetimeTarget,
): EditorItem[] {
  const parts = [item];
  for (const frame of frames) {
    const last = parts.pop()!;
    parts.push(
      ...(splitClip(
        last,
        typeOf(last),
        frame,
        sceneLength,
        framesToSeconds,
        newId,
      ) ?? [last]),
    );
  }
  return parts;
}

function remapped(item: EditorItem, map: FrameMap): EditorItem {
  const clip = item.clip!;
  const start = Math.round(map.start(clip.start));
  return {
    ...item,
    clip: {start, end: Math.max(Math.round(map.end(clip.end)), start + 1)},
    keyframes: item.keyframes?.map(keyframe => ({
      ...keyframe,
      frame: Math.round(map.key(keyframe.frame)),
    })),
  };
}

function withCues(
  item: EditorItem,
  map: FrameMap,
  {scene, framesToSeconds}: RetimeTarget,
): EditorItem {
  if (item.scene !== scene || typeof item.values.cues !== 'string') return item;
  const fps = 1 / framesToSeconds(1);
  const seconds = (frame: number) => Math.round((frame / fps) * 1000) / 1000;
  const timed = <T extends {start: number; end: number}>(span: T): T => ({
    ...span,
    start: seconds(map.start(span.start * fps)),
    end: seconds(map.end(span.end * fps)),
  });
  const cues = parseCues(item.values.cues).map(cue => ({
    ...timed(cue),
    ...(cue.words ? {words: cue.words.map(timed)} : {}),
  }));
  return {...item, values: {...item.values, cues: serializeCues(cues)}};
}

function named(
  parts: EditorItem[],
  taken: readonly EditorItem[],
): EditorItem[] {
  const result: EditorItem[] = [];
  for (const [index, part] of parts.entries()) {
    result.push(
      index === 0
        ? part
        : {...part, name: unusedName([...taken, ...result], part.name)},
    );
  }
  return result;
}

export function retimeRange(
  items: readonly EditorItem[],
  {
    from: rawFrom,
    to: rawTo,
    factor,
    ...target
  }: RetimeTarget & {from: number; to: number; factor: number},
): EditorItem[] {
  const from = Math.max(0, Math.round(rawFrom));
  const to = Math.round(rawTo);
  if (!(to > from)) throw new Error('The end must come after the start.');
  if (!(factor > 0 && Number.isFinite(factor))) {
    throw new Error('The speed must be more than 0. Freeze a frame instead.');
  }
  const length = to - from;
  const next = Math.max(1, Math.round(length / factor));
  const map = (frame: number) =>
    frame <= from
      ? frame
      : frame >= to
        ? frame + next - length
        : from + ((frame - from) * next) / length;
  const frames = {start: map, end: map, key: map};

  const result: EditorItem[] = [];
  for (const each of items) {
    const item = withCues(each, frames, target);
    if (!targeted(item, target) || !item.clip) {
      result.push(item);
      continue;
    }
    if (!playsFile(target.typeOf(item))) {
      result.push(remapped(item, frames));
      continue;
    }
    const parts = cutAt(item, [from, to], target).map(part => {
      const clip = clipOf(part, target.sceneLength);
      const inside = clip.start >= from && clip.end <= to;
      return remapped(
        inside
          ? {
              ...part,
              values: {...part.values, speed: speedOf(part.values) * factor},
            }
          : part,
        frames,
      );
    });
    result.push(...named(parts, [...items, ...result]));
  }
  return result;
}

export function freezeFrame(
  items: readonly EditorItem[],
  {
    frame: rawFrame,
    length: rawLength,
    ...target
  }: RetimeTarget & {frame: number; length: number},
): EditorItem[] {
  const at = Math.max(0, Math.round(rawFrame));
  const length = Math.round(rawLength);
  if (!(length > 0)) throw new Error('The freeze must last at least a frame.');
  const later = (frame: number) => (frame >= at ? frame + length : frame);
  const frames = {
    start: later,
    end: (frame: number) => (frame > at ? frame + length : frame),
    key: later,
  };

  const result: EditorItem[] = [];
  for (const each of items) {
    const item = withCues(each, frames, target);
    const clip = item.clip;
    if (!targeted(item, target) || !clip) {
      result.push(item);
      continue;
    }
    if (!playsFile(target.typeOf(item)) || at < clip.start || at >= clip.end) {
      result.push(remapped(item, frames));
      continue;
    }
    const parts = cutAt(item, [at], target);
    const rest = parts.pop()!;
    const still: EditorItem = {
      ...rest,
      id: target.newId(),
      values: {...rest.values, speed: 0},
      keyframes: rest.keyframes?.map(keyframe => ({
        ...keyframe,
        id: target.newId(),
      })),
      clip: {start: at, end: at + length},
    };
    result.push(
      ...named(
        [
          ...parts.map(part => remapped(part, frames)),
          {...remapped(still, frames), clip: still.clip},
          remapped(rest, frames),
        ],
        [...items, ...result],
      ),
    );
  }
  return result;
}
