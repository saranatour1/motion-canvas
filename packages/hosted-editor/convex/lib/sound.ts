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

export const vPackedSound = v.object({
  bpm: v.number(),
  beats: v.bytes(),
  onsets: v.bytes(),
  levels: v.bytes(),
  rate: v.number(),
  duration: v.number(),
});

export type PackedSound = typeof vPackedSound.type;

const LEVEL_STEPS = 255;

const levelByte = (level: number) =>
  Math.round(Math.min(1, Math.max(0, level)) * LEVEL_STEPS);

const roundTime = (time: number) => Math.round(time * 1000) / 1000;

export function packSound(sound: Sound): PackedSound {
  return {
    bpm: sound.bpm,
    beats: Float32Array.from(sound.beats).buffer,
    onsets: Float32Array.from(sound.onsets).buffer,
    levels: Uint8Array.from(sound.levels, levelByte).buffer,
    rate: sound.rate,
    duration: sound.duration,
  };
}

export function unpackSound(packed: PackedSound): Sound {
  return {
    bpm: packed.bpm,
    beats: Array.from(new Float32Array(packed.beats), roundTime),
    onsets: Array.from(new Float32Array(packed.onsets), roundTime),
    levels: Array.from(
      new Uint8Array(packed.levels),
      byte => Math.round((byte / LEVEL_STEPS) * 1000) / 1000,
    ),
    rate: packed.rate,
    duration: packed.duration,
  };
}

export const isPacked = (sound: Sound | PackedSound): sound is PackedSound =>
  sound.levels instanceof ArrayBuffer;

export const packedSize = (packed: PackedSound) =>
  packed.beats.byteLength + packed.onsets.byteLength + packed.levels.byteLength;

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
