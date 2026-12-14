import {
  PlaybackManager,
  PlaybackStatus,
  all,
  createSignal,
  endPlayback,
  linear,
  sequence,
  startPlayback,
  threads,
  waitFor,
} from '@saranatour1/core';
import { describe, expect, it } from 'vite-plus/test';
import { ItemMotion, isMotionCode, motionOf } from './itemMotion';
import type { MotionLibrary } from './types';

function playback(fps: number) {
  const manager = new PlaybackManager();
  manager.fps = fps;
  return new PlaybackStatus(manager);
}

const library: MotionLibrary = {
  runtime: { playback, startPlayback, endPlayback, threads },
  scope: { all, linear, sequence, waitFor },
};

function makeNode() {
  const kids: { removed: boolean; remove(): void; dispose(): void }[] = [];
  const x = createSignal(0);
  const y = createSignal(0);
  return {
    x,
    y,
    kids,
    children: () => kids.filter(kid => !kid.removed),
    add() {
      const kid = {
        removed: false,
        remove: () => (kid.removed = true),
        dispose: () => undefined,
      };
      kids.push(kid);
    },
    *[Symbol.iterator]() {
      yield { signal: x };
      yield { signal: y };
    },
  };
}

const FPS = 60;

describe('isMotionCode', () => {
  it('tells generator code from per-frame code', () => {
    expect(isMotionCode('yield* node.x(100, 1);')).toBe(true);
    expect(isMotionCode('node.rotation(time * 90);')).toBe(false);
  });
});

describe('motionOf', () => {
  it('finds the runtime in a node library', () => {
    expect(motionOf({ motion: library })).toBe(library);
    expect(motionOf({})).toBeNull();
  });
});

describe('ItemMotion', () => {
  const tweenX = 'yield* node.x(100, 1, linear);';

  it('plays a tween over its seconds', () => {
    const motion = new ItemMotion(library);
    const node = makeNode();
    expect(motion.play('a', tweenX, node, {}, 15, FPS)).toBeNull();
    expect(node.x()).toBeCloseTo(25);
  });

  it('gives the same frame when seeking as when playing through', () => {
    const code =
      'yield* all(node.x(100, 1, linear), sequence(0.5, node.y(10, 0.5, linear), node.y(20, 0.5, linear)));';
    const played = makeNode();
    const sought = makeNode();
    const playing = new ItemMotion(library);
    const seeking = new ItemMotion(library);
    for (let frame = 0; frame <= 45; frame++) {
      playing.play('a', code, played, {}, frame, FPS);
    }
    seeking.play('a', code, sought, {}, 45, FPS);
    expect(played.x()).toBeCloseTo(sought.x());
    expect(played.y()).toBeCloseTo(sought.y());
    expect(sought.x()).toBeCloseTo(75);
  });

  it('continues only on the next frame with the same code and values', () => {
    const motion = new ItemMotion(library);
    const node = makeNode();
    motion.play('a', tweenX, node, { size: 1 }, 10, FPS);
    expect(motion.continues('a', tweenX, node, { size: 1 }, 11)).toBe(true);
    expect(motion.continues('a', tweenX, node, { size: 1 }, 12)).toBe(false);
    expect(motion.continues('a', tweenX, node, { size: 2 }, 11)).toBe(false);
    expect(motion.continues('a', 'yield;', node, { size: 1 }, 11)).toBe(false);
    expect(motion.continues('a', tweenX, makeNode(), { size: 1 }, 11)).toBe(
      false,
    );
  });

  it('starts again from the node as it was when seeking back', () => {
    const motion = new ItemMotion(library);
    const node = makeNode();
    const code = 'node.add(); yield* node.x(100, 1, linear);';
    motion.play('a', code, node, {}, 60, FPS);
    expect(node.x()).toBeCloseTo(100);
    expect(node.children()).toHaveLength(1);
    motion.rewind('a');
    expect(node.x()).toBe(0);
    expect(node.x.isInitial()).toBe(true);
    expect(node.children()).toHaveLength(0);
    motion.play('a', code, node, {}, 30, FPS);
    expect(node.x()).toBeCloseTo(50);
    expect(node.children()).toHaveLength(1);
  });

  it('waits between steps', () => {
    const motion = new ItemMotion(library);
    const node = makeNode();
    const code = 'yield* waitFor(1); node.x(5); yield;';
    motion.play('a', code, node, {}, 30, FPS);
    expect(node.x()).toBe(0);
    motion.play('a', code, node, {}, 60, FPS);
    expect(node.x()).toBe(5);
  });

  it('keeps the error code throws on later frames', () => {
    const motion = new ItemMotion(library);
    const node = makeNode();
    const code = 'yield* waitFor(0.1); throw new Error("no data");';
    expect(motion.play('a', code, node, {}, 3, FPS)).toBeNull();
    expect(motion.play('a', code, node, {}, 10, FPS)).toBe('Error: no data');
    expect(motion.play('a', code, node, {}, 11, FPS)).toBe('Error: no data');
  });

  it('gives the error of code that does not parse', () => {
    const motion = new ItemMotion(library);
    expect(motion.play('a', 'yield* (', makeNode(), {}, 0, FPS)).toMatch(
      /^SyntaxError/,
    );
  });

  it('lets code declare names the scope already has', () => {
    const motion = new ItemMotion(library);
    const node = makeNode();
    const code = 'const all = 3; node.x(all); yield;';
    expect(motion.play('a', code, node, {}, 0, FPS)).toBeNull();
    expect(node.x()).toBe(3);
  });
});
