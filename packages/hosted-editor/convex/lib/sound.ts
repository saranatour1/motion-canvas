import { v } from 'convex/values';
import type { Source } from './transcribe';

// What the editor heard in a video or audio file (`SoundAnalysis` from
// `@motion-canvas/editor-react/sound`), and its times moved from the file
// to the part a video item plays, in seconds of the item's scene.

export const vSound = v.object({
  bpm: v.number(),
  beats: v.array(v.number()),
  onsets: v.array(v.number()),
  levels: v.array(v.number()),
  rate: v.number(),
  duration: v.number(),
});

export type Sound = typeof vSound.type;

/** The sound of the part of the file an item plays, timed to its scene. */
export function soundInScene(
  sound: Sound,
  source: Pick<Source, 'from' | 'to' | 'at'>,
  withLevels: boolean,
) {
  const end = source.to ?? sound.duration;
  const place = (time: number) =>
    Math.round((time - source.from + source.at) * 1000) / 1000;
  const inside = (times: number[]) =>
    times.filter(time => time >= source.from && time < end).map(place);
  const first = Math.max(0, Math.floor(source.from * sound.rate));
  const last = Math.min(sound.levels.length, Math.ceil(end * sound.rate));
  return {
    bpm: sound.bpm,
    beats: inside(sound.beats),
    onsets: inside(sound.onsets),
    ...(withLevels
      ? {
          levels: sound.levels.slice(first, last),
          levelsFrom: place(first / sound.rate),
          rate: sound.rate,
        }
      : {}),
  };
}
