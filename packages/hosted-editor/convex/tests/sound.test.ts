import { analyzeSound, peaksOf } from '@motion-canvas/editor-react/sound';
import { describe, expect, test } from 'vite-plus/test';

// The editor's listening, on made-up sounds.

const RATE = 8000;

/** A quiet hiss with a click every beat, starting at `first` seconds. */
function clicks(bpm: number, seconds: number, first = 0.25) {
  let seed = 1;
  const random = () =>
    ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const samples = new Float32Array(RATE * seconds).map(() => random() * 0.05);
  for (let time = first; time < seconds; time += 60 / bpm) {
    const start = Math.floor(time * RATE);
    for (
      let index = 0;
      index < 400 && start + index < samples.length;
      index++
    ) {
      samples[start + index] +=
        Math.sin(index / 3) * Math.exp(-index / 80) * 0.9;
    }
  }
  return samples;
}

describe('sound', () => {
  test('finds the tempo and the beats of a steady click', () => {
    for (const bpm of [90, 128, 150]) {
      const heard = analyzeSound(peaksOf([clicks(bpm, 12)], 64), 12);
      expect(Math.abs(heard.bpm - bpm), `${bpm} bpm`).toBeLessThan(3);
      expect(heard.beats.length).toBeGreaterThan(10);
      const step = 60 / bpm;
      for (const beat of heard.beats.slice(1, 6)) {
        const offset = ((beat - 0.25) / step) % 1;
        expect(Math.min(offset, 1 - offset), `beat at ${beat}`).toBeLessThan(
          0.1,
        );
      }
      expect(heard.levels).toHaveLength(12 * 20);
    }
  });

  test('hears no beat in a steady hiss', () => {
    let seed = 7;
    const hiss = new Float32Array(RATE * 10).map(
      () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 0.6 - 0.3,
    );
    const heard = analyzeSound(peaksOf([hiss], 64), 10);
    expect(heard.bpm).toBe(0);
    expect(heard.beats).toEqual([]);
  });
});

describe('sound visualizer', async () => {
  const { setSoundLevels, levelAt } =
    await import('../../../editor-react/src/sound/levels');
  const { visualizerPath } =
    await import('../../../editor-react/src/sound/visualizer');
  // One second of silence, then one second of loud sound.
  const pairs = 200;
  const peaks = Array.from({ length: pairs * 2 }, (_, index) =>
    Math.floor(index / 2) < pairs / 2 ? 0 : index % 2 ? -1 : 1,
  );
  setSoundLevels('song', peaks, 2);
  const shape = { width: 100, height: 50, count: 4, span: 1, floor: 2 };

  test('follows how loud the sound is', () => {
    expect(levelAt('song', 0.5)).toBe(0);
    expect(levelAt('song', 1.5)).toBe(1);
    expect(levelAt('other', 1.5)).toBe(0);
  });

  test('draws short bars in silence and tall ones in sound', () => {
    const quiet = visualizerPath('song', 0.9, { ...shape, style: 'bars' });
    const loud = visualizerPath('song', 1.9, { ...shape, style: 'bars' });
    expect(quiet).not.toBe(loud);
    expect(loud).toContain('50');
  });

  test('draws every style', () => {
    for (const style of ['bars', 'wave', 'ring'] as const) {
      expect(visualizerPath('song', 1.5, { ...shape, style })).toMatch(/^M/);
    }
  });
});
