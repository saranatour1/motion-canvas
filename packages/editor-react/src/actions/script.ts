import { parseCues, serializeCues } from '../items/captions';
import { cutRange, splitClip } from '../items/clips';
import { findItem } from '../items/find';
import {
  SCRIPT_PART_TYPE,
  SCRIPT_TYPE,
  sceneScript,
  scriptParts,
} from '../items/script';
import {
  lineUpScript,
  type PartMark,
  type PartTime,
  partsFromMarks,
} from '../items/scriptAlign';
import type { EditorItem } from '../items/types';
import { rangeTarget } from './range';
import { defineAction } from './types';

const LEAD = 0.15;
const TAIL = 0.25;

export interface LineUpScriptArgs {
  id: string;
  marks?: PartMark[];
}

export const lineUpScriptAction = defineAction<LineUpScriptArgs>({
  name: 'script.lineUp',
  title: 'Line up a voiceover with the speaker notes',
  description:
    "Matches the words of a voiceover's captions to the parts of its scene's speaker notes, then splits the voiceover at the pauses between parts and marks each part on the Comments track. Caption words that match the notes take the notes' spelling. `marks` are the moments, in seconds into the voiceover, when each part (counted from 0) showed on the teleprompter; they are used when no caption words match.",
  apply(items, { id, marks }, context) {
    const index = findItem(items, id);
    const item = items[index];
    if (!item.clip) throw new Error(`${item.name} has no clip to split.`);
    const parts = scriptParts(
      String(sceneScript(items, item.scene)?.values.text ?? ''),
    );
    if (parts.length === 0) {
      throw new Error(`The scene ${item.scene} has no speaker notes.`);
    }
    const fps = context.fps;
    const from = item.clip.start / fps;
    const to = item.clip.end / fps;
    const captionsAt = items.findIndex(
      other => other.type === 'captions' && other.scene === item.scene,
    );
    const captions = captionsAt === -1 ? undefined : items[captionsAt];
    const heard = lineUpScript(
      parts,
      parseCues(captions?.values.cues),
      from,
      to,
    );
    const times: PartTime[] =
      heard.times.length > 0
        ? heard.times
        : partsFromMarks(marks ?? [], to - from).map(time => ({
            ...time,
            start: time.start + from,
            end: Math.min(time.end + from, to),
          }));
    if (times.length === 0) {
      throw new Error(`Nothing in ${item.name} matched the speaker notes.`);
    }

    const ranges = times.map((time, at) => {
      const before = times[at - 1];
      const after = times[at + 1];
      const start = before ? (before.end + time.start) / 2 : from;
      const end = after ? (time.end + after.start) / 2 : to;
      return {
        ...time,
        split: Math.round(end * fps),
        start: Math.round(Math.max(start, time.start - LEAD) * fps),
        end: Math.round(Math.min(end, time.end + TAIL) * fps),
      };
    });

    const type = context.itemType?.(item.type);
    const pieces: EditorItem[] = [];
    let rest: EditorItem = item;
    ranges.forEach((range, at) => {
      const name = `${item.name} · Part ${range.part + 1}`;
      const split =
        at < ranges.length - 1
          ? splitClip(
              rest,
              type,
              range.split,
              Number.MAX_SAFE_INTEGER,
              frames => frames / fps,
              () => context.newId(),
            )
          : null;
      pieces.push({ ...(split ? split[0] : rest), name });
      if (split) rest = split[1];
    });

    const retaken = new Set(ranges.map(range => range.part + 1));
    const next = items.flatMap((other, at) => {
      if (at === index) return pieces;
      if (at === captionsAt && captions) {
        return [
          {
            ...captions,
            values: { ...captions.values, cues: serializeCues(heard.cues) },
          },
        ];
      }
      if (
        other.type === SCRIPT_PART_TYPE &&
        other.scene === item.scene &&
        retaken.has(Number(other.values.part))
      ) {
        return [];
      }
      return [other];
    });
    return [
      ...next,
      ...ranges.map(range => ({
        id: context.newId(),
        type: SCRIPT_PART_TYPE,
        name: `Part ${range.part + 1}`,
        scene: item.scene,
        hidden: false,
        layer: 'front' as const,
        clip: { start: range.start, end: Math.max(range.end, range.start + 1) },
        values: {
          text: parts[range.part],
          part: range.part + 1,
          heard: Math.round(range.heard * 100) / 100,
        },
      })),
    ];
  },
});

export interface CloseScriptGapsArgs {
  scene: string;
}

export function scriptGaps(items: readonly EditorItem[], scene: string) {
  const marked = items
    .filter(
      item =>
        item.type === SCRIPT_PART_TYPE && item.scene === scene && item.clip,
    )
    .map(item => item.clip!)
    .sort((a, b) => a.start - b.start);
  return marked.flatMap((clip, at) => {
    const after = marked[at + 1];
    return after && after.start - clip.end > 1
      ? [{ from: clip.end, to: after.start }]
      : [];
  });
}

export const closeScriptGapsAction = defineAction<CloseScriptGapsArgs>({
  name: 'script.closeGaps',
  title: 'Close the gaps between script parts',
  description:
    'Cuts the time between the parts that `script.lineUp` marked out of the whole scene, moving everything after each gap back, captions included, so the parts play one after another.',
  apply(items, { scene }, context) {
    const gaps = scriptGaps(items, scene);
    if (gaps.length === 0) {
      throw new Error('There are no gaps between the parts.');
    }
    const target = rangeTarget(items, scene, undefined, context);
    return gaps.reduceRight<EditorItem[]>(
      (current, gap) => cutRange(current, { ...target, ...gap, ripple: true }),
      [...items],
    );
  },
});

export interface WriteScriptArgs {
  scene: string;
  text: string;
}

export const writeScriptAction = defineAction<WriteScriptArgs>({
  name: 'script.write',
  title: 'Write the speaker notes of a scene',
  description:
    'Sets the voiceover script of a scene: what the speaker says, which never shows in the video. A blank line starts the next part, one part for each thing that happens on screen, in the order it shows. The person reads it on a teleprompter one part at a time while recording, and lining up the recording later matches it to the parts. Replaces the scene’s notes; an empty `text` clears them.',
  apply(items, { scene, text }, context) {
    const script = sceneScript(items, scene);
    if (script) {
      return items.map(item =>
        item === script ? { ...item, values: { ...item.values, text } } : item,
      );
    }
    return [
      ...items,
      {
        id: context.newId(),
        type: SCRIPT_TYPE,
        name: context.label?.(SCRIPT_TYPE) ?? 'Speaker notes',
        scene,
        hidden: false,
        layer: 'back' as const,
        values: { text },
      },
    ];
  },
});
