import { fileTime, speedOf } from '@motion-canvas/editor-react/item-sound';
import { describe, expect, test } from 'vite-plus/test';
import { api } from '../_generated/api';
import { toCues } from '../lib/transcribe';
import { setup, signIn } from './test.setup';

describe('clip speed', () => {
  test('a faster clip goes further into its file', () => {
    expect(fileTime({ start: 2 }, 3)).toBe(5);
    expect(fileTime({ start: 2, speed: 2 }, 3)).toBe(8);
    expect(fileTime({ start: 2, speed: 0.5 }, 3)).toBe(3.5);
    // A freeze frame stays where it starts.
    expect(fileTime({ start: 2, speed: 0 }, 3)).toBe(2);
    expect(speedOf({ speed: 'fast' })).toBe(1);
    expect(speedOf({ speed: 100 })).toBe(16);
  });

  test('trimming a fast clip makes it shorter in the scene', async () => {
    const t = setup();
    const alice = await signIn(t, 'Alice');
    await alice.as.mutation(api.api.actions.add, {
      project: 'demo',
      type: 'video',
      scene: 'example',
      id: 'clip',
      values: { src: 'https://example.com/a.mp4', speed: 2 },
    });
    await alice.as.mutation(api.api.actions.trim, {
      project: 'demo',
      id: 'clip',
      from: 0,
      to: 10,
      fps: 30,
    });
    const items =
      (await alice.as.query(api.api.projects.load, { name: 'demo' }))?.document
        .items ?? [];
    // 10 s of the file at twice the speed is 5 s, 150 frames.
    expect(items[0].clip).toEqual({ start: 0, end: 150 });
  });

  test('captions of a fast clip are placed at its speed', () => {
    const cues = toCues([{ start: 4, end: 8, text: 'Hello there' }], [], {
      from: 2,
      to: 12,
      at: 1,
      speed: 2,
    });
    expect(cues).toEqual([{ start: 2, end: 4, text: 'Hello there' }]);
  });
});
