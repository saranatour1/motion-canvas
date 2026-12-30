import type { Sound } from '@motion-canvas/shared/sound';
import type { Source } from './transcribe';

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
