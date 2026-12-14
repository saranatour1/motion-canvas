import { withCuesMoved } from './captions';
import { speedOf } from './sound';
import type { EditorItem, ItemClip, ItemType } from './types';

/**
 * When an item shows in a scene of some length, in frames counted from the
 * scene's first frame. An item without a clip shows for the whole scene.
 */
export function clipOf(item: EditorItem, sceneLength: number): ItemClip {
  return item.clip ?? { start: 0, end: Math.max(sceneLength, 1) };
}

export function withSpeedFitted(
  before: EditorItem,
  after: EditorItem,
): EditorItem {
  const from = speedOf(before.values);
  const to = speedOf(after.values);
  if (!after.clip || from === to || from <= 0 || to <= 0) return after;
  const { start, end } = after.clip;
  return {
    ...after,
    clip: {
      start,
      end: start + Math.max(1, Math.round(((end - start) * from) / to)),
    },
  };
}

/** Whether an item shows at a frame of its scene. */
export function showsAt(item: EditorItem, frame: number): boolean {
  return !item.clip || (frame >= item.clip.start && frame < item.clip.end);
}

/** The frame an item's clip starts on, which its time counts from. */
export function clipStart(item: EditorItem): number {
  return item.clip?.start ?? 0;
}

/**
 * The item with a clip that fits its scene. A clip that covers the whole
 * scene is dropped, so the item keeps showing if the scene gets longer.
 */
function withFittedClip(
  item: EditorItem,
  clip: ItemClip,
  sceneLength: number,
): EditorItem {
  const length = Math.max(sceneLength, 1);
  const start = Math.min(Math.max(Math.round(clip.start), 0), length - 1);
  const end = Math.min(Math.max(Math.round(clip.end), start + 1), length);
  if (start === 0 && end === length) return withoutClip(item);
  return { ...item, clip: { start, end } };
}

/**
 * Moves one end of an item's clip to a frame. A later start skips ahead in a
 * video, so the part before the new start is cut off.
 */
export function withClipTrimmed(
  item: EditorItem,
  type: ItemType | undefined,
  edge: 'start' | 'end',
  frame: number,
  sceneLength: number,
  framesToSeconds: (frames: number) => number,
): EditorItem {
  const clip = clipOf(item, sceneLength);
  if (edge === 'end') {
    return withFittedClip(item, { ...clip, end: frame }, sceneLength);
  }
  const trimmed = withFittedClip(
    item,
    { ...clip, start: Math.min(frame, clip.end - 1) },
    sceneLength,
  );
  const shift = clipStart(trimmed) - clip.start;
  if (shift === 0 || !type?.trimStart) return trimmed;
  return {
    ...trimmed,
    values: type.trimStart(trimmed.values, framesToSeconds(shift)),
  };
}

/**
 * Moves an item's clip by some frames, keeping it inside its scene. The
 * keyframes move with it, so the item moves the same way within its clip.
 */
export function withClipMoved(
  item: EditorItem,
  frames: number,
  sceneLength: number,
): EditorItem {
  const length = Math.max(sceneLength, 1);
  const clip = clipOf(item, length);
  // Neither the clip nor its keyframes can go before the start of the scene.
  const earliest = Math.min(
    clip.start,
    ...(item.keyframes ?? []).map(keyframe => keyframe.frame),
  );
  const shift = Math.round(
    Math.min(Math.max(frames, -earliest), length - clip.end),
  );
  if (shift === 0) return item;
  return withFittedClip(
    {
      ...item,
      keyframes: item.keyframes?.map(keyframe => ({
        ...keyframe,
        frame: keyframe.frame + shift,
      })),
    },
    { start: clip.start + shift, end: clip.end + shift },
    length,
  );
}

/**
 * Splits an item's clip at a frame into two items: the item keeps the part
 * before the frame, and a copy gets the rest. Returns `null` when the frame
 * isn't inside the clip.
 */
export function splitClip(
  item: EditorItem,
  type: ItemType | undefined,
  frame: number,
  sceneLength: number,
  framesToSeconds: (frames: number) => number,
  newId: () => string,
): [EditorItem, EditorItem] | null {
  const clip = clipOf(item, sceneLength);
  const at = Math.round(frame);
  if (at <= clip.start || at >= clip.end) return null;
  const first = withFittedClip(
    withValue(item, 'fadeOut', 0),
    { start: clip.start, end: at },
    sceneLength,
  );
  const rest = withClipTrimmed(
    {
      ...withValue(item, 'fadeIn', 0),
      id: newId(),
      keyframes: item.keyframes?.map(keyframe => ({
        ...keyframe,
        id: newId(),
      })),
    },
    type,
    'start',
    at,
    sceneLength,
    framesToSeconds,
  );
  return [first, rest];
}

function withValue(item: EditorItem, key: string, value: number): EditorItem {
  return key in item.values
    ? { ...item, values: { ...item.values, [key]: value } }
    : item;
}

/**
 * `base` with the first number in brackets after it that no item has, such as
 * Intro (2), for the second part of a split clip.
 */
export function unusedName(items: readonly EditorItem[], name: string) {
  // Splitting Intro (2) again gives Intro (3), not Intro (2) (2).
  const base = name.replace(/ \(\d+\)$/, '');
  const taken = new Set(items.map(item => item.name));
  let count = 2;
  while (taken.has(`${base} (${count})`)) count++;
  return `${base} (${count})`;
}

/** The item showing for its whole scene again. */
export function withoutClip(item: EditorItem): EditorItem {
  if (!item.clip) return item;
  const whole = { ...item };
  delete whole.clip;
  return whole;
}

/** What cutting a range of frames out of a scene needs. */
interface CutRangeOptions {
  /** The scene to cut. */
  scene: string;
  /** The first frame to cut, from the start of the scene. */
  from: number;
  /** The frame after the last one to cut. */
  to: number;
  /**
   * Only these items, by id. Left out, every item in the scene with a clip is
   * cut; items that show for the whole scene, such as a background, stay.
   */
  ids?: readonly string[];
  /** Moves what comes after the range back, so no gap is left. */
  ripple?: boolean;
  sceneLength: number;
  typeOf: (item: EditorItem) => ItemType | undefined;
  framesToSeconds: (frames: number) => number;
  newId: () => string;
}

/** The item and its keyframes moved some frames, without keeping it in the scene. */
function shifted(item: EditorItem, frames: number): EditorItem {
  if (frames === 0) return item;
  return {
    ...item,
    ...(item.clip
      ? {
          clip: {
            start: item.clip.start + frames,
            end: item.clip.end + frames,
          },
        }
      : {}),
    keyframes: item.keyframes?.map(keyframe => ({
      ...keyframe,
      frame: Math.max(0, keyframe.frame + frames),
    })),
  };
}

/**
 * Cuts the frames from `from` up to `to` out of a scene's clips: a clip
 * inside the range is removed, one that overlaps it is trimmed, and one that
 * spans it is split in two around it. A video's later part skips ahead in
 * the file, so the cut part is never played. With `ripple`, everything that
 * starts at or after `to` moves back by the range's length, closing the gap.
 */
export function cutRange(
  items: readonly EditorItem[],
  {
    scene,
    from: rawFrom,
    to: rawTo,
    ids,
    ripple = false,
    sceneLength,
    typeOf,
    framesToSeconds,
    newId,
  }: CutRangeOptions,
): EditorItem[] {
  const from = Math.max(0, Math.round(rawFrom));
  const to = Math.round(rawTo);
  if (!(to > from)) throw new Error('The end must come after the start.');
  const length = to - from;
  const only = ids ? new Set(ids) : null;
  const closed = (frame: number) =>
    frame <= from ? frame : frame >= to ? frame - length : from;
  const result: EditorItem[] = [];
  for (const each of items) {
    const item = ripple
      ? withCuesMoved(each, scene, framesToSeconds, {
          start: closed,
          end: closed,
        })
      : each;
    const cut = only ? only.has(item.id) : item.scene === scene && !!item.clip;
    if (!cut) {
      result.push(item);
      continue;
    }
    const clip = clipOf(item, sceneLength);
    const type = typeOf(item);
    if (clip.end <= from) {
      // Before the range: unchanged.
      result.push(item);
    } else if (clip.start >= to) {
      // After the range: moves back when rippling.
      result.push(ripple ? shifted(item, -length) : item);
    } else if (clip.start >= from && clip.end <= to) {
      // Inside the range: removed.
    } else if (clip.start < from && clip.end > to) {
      // Spans the range: split around it.
      const parts = splitClip(
        item,
        type,
        from,
        sceneLength,
        framesToSeconds,
        newId,
      );
      if (!parts) {
        result.push(item);
        continue;
      }
      const [first, rest] = parts;
      const later = withClipTrimmed(
        rest,
        type,
        'start',
        to,
        sceneLength,
        framesToSeconds,
      );
      result.push(first, {
        ...(ripple ? shifted(later, -length) : later),
        name: unusedName([...items, ...result], item.name),
      });
    } else if (clip.start < from) {
      // Runs into the range: its end is cut off.
      result.push(
        withClipTrimmed(item, type, 'end', from, sceneLength, framesToSeconds),
      );
    } else {
      // Starts in the range: its start is cut off.
      const later = withClipTrimmed(
        item,
        type,
        'start',
        to,
        sceneLength,
        framesToSeconds,
      );
      result.push(ripple ? shifted(later, -length) : later);
    }
  }
  return result;
}

/**
 * Removes items and closes the gaps they leave in their scene: every clip
 * that starts after a removed one moves back by its length. Clips that
 * overlap a removed one stay where they are, and so does any item that
 * shows for the whole scene. Removed clips that overlap each other close one
 * gap, from the first one's start to the last one's end.
 */
export function rippleDelete(
  items: readonly EditorItem[],
  ids: readonly string[],
  sceneLength: number,
  framesToSeconds: (frames: number) => number,
): EditorItem[] {
  const gone = new Set(ids);
  // Each scene's gaps, merged where removed clips overlap.
  const gaps = new Map<string, ItemClip[]>();
  for (const item of items) {
    if (!gone.has(item.id) || !item.clip) continue;
    const list = gaps.get(item.scene) ?? [];
    list.push(clipOf(item, sceneLength));
    gaps.set(item.scene, list);
  }
  for (const [scene, list] of gaps) {
    list.sort((a, b) => a.start - b.start);
    const merged: ItemClip[] = [];
    for (const gap of list) {
      const last = merged.at(-1);
      if (last && gap.start <= last.end) last.end = Math.max(last.end, gap.end);
      else merged.push({ ...gap });
    }
    gaps.set(scene, merged);
  }
  return items
    .filter(item => !gone.has(item.id))
    .map(each => {
      const closing = gaps.get(each.scene) ?? [];
      const closed = (frame: number) =>
        frame -
        closing.reduce(
          (sum, gap) =>
            sum + Math.min(Math.max(frame - gap.start, 0), gap.end - gap.start),
          0,
        );
      const item = withCuesMoved(each, each.scene, framesToSeconds, {
        start: closed,
        end: closed,
      });
      if (!item.clip) return item;
      const back = (gaps.get(item.scene) ?? [])
        .filter(gap => gap.end <= item.clip!.start)
        .reduce((sum, gap) => sum + gap.end - gap.start, 0);
      return shifted(item, -back);
    });
}
