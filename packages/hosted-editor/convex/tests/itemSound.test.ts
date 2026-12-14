import { soundGain } from '@motion-canvas/editor-react/item-sound';
import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { setup, signIn } from './test.setup';

describe('item sound', () => {
  test('plays at its volume, faded in and out, and not at all when muted', () => {
    const values = { volume: 0.8, muted: false, fadeIn: 1, fadeOut: 2 };
    expect(soundGain(values, 0, 10)).toBe(0);
    expect(soundGain(values, 0.5, 10)).toBeCloseTo(0.4);
    expect(soundGain(values, 5, 10)).toBeCloseTo(0.8);
    expect(soundGain(values, 9, 10)).toBeCloseTo(0.4);
    expect(soundGain(values, 10, 10)).toBe(0);
    expect(soundGain({ ...values, muted: true }, 5, 10)).toBe(0);
    // A volume out of range is kept between silent and full.
    expect(soundGain({ volume: 3 }, 1, 10)).toBe(1);
    expect(soundGain({}, 1, 10)).toBe(1);
  });

  test('audio items are added and trimmed like videos', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'audio',
      scene: 'example',
      id: 'music',
      values: { src: 'https://example.com/song.mp3', volume: 0.5, fadeOut: 2 },
    });
    await alice.as.mutation(api.api.actions.trim, {
      project: 'demo',
      id: 'music',
      from: 10,
      to: 20,
      fps: 30,
    });
    const items =
      (await alice.as.query(api.api.projects.load, { name: 'demo' }))?.document
        .items ?? [];
    expect(items).toMatchObject([
      {
        id: 'music',
        type: 'audio',
        name: 'Audio 1',
        values: { src: 'https://example.com/song.mp3', volume: 0.5, start: 10 },
        clip: { start: 0, end: 300 },
      },
    ]);
  });
});
