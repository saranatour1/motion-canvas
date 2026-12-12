import type {EditorItem} from '@motion-canvas/editor-react';
import {
  freezeFrameAction,
  retimeRangeAction,
} from '@motion-canvas/editor-react/actions';
import {defaultItemTypes} from '@motion-canvas/editor-react/item-types';
import {describe, expect, test} from 'vite-plus/test';

let ids = 0;
const context = {
  fps: 10,
  newId: () => `new-${++ids}`,
  itemType: (type: string) => defaultItemTypes.find(item => item.type === type),
};

const video: EditorItem = {
  id: 'video',
  type: 'video',
  name: 'Talk',
  scene: 'main',
  hidden: false,
  layer: 'front',
  values: {
    src: 'https://example.com/a.mp4',
    start: 1,
    speed: 1,
    fadeIn: 1,
    fadeOut: 1,
  },
  clip: {start: 0, end: 100},
};
const title: EditorItem = {
  id: 'title',
  type: 'text',
  name: 'Title',
  scene: 'main',
  hidden: false,
  layer: 'front',
  values: {text: 'Hi'},
  clip: {start: 30, end: 50},
  keyframes: [{id: 'k', frame: 40, values: {opacity: 1}, easing: 'linear'}],
};
const outro: EditorItem = {
  ...title,
  id: 'outro',
  name: 'Outro',
  clip: {start: 100, end: 120},
  keyframes: [],
};

const shape = (items: EditorItem[]) =>
  items.map(({name, clip, values}) => ({
    name,
    clip,
    start: values.start,
    speed: values.speed,
  }));

describe('retiming part of a video', () => {
  test('speeds up a range, so the rest of the edit comes sooner', () => {
    const items = retimeRangeAction.apply(
      [video, title, outro],
      {scene: 'main', from: 20, to: 60, speed: 2},
      context,
    );
    expect(shape(items)).toEqual([
      {name: 'Talk', clip: {start: 0, end: 20}, start: 1, speed: 1},
      {name: 'Talk (2)', clip: {start: 20, end: 40}, start: 3, speed: 2},
      {name: 'Talk (3)', clip: {start: 40, end: 80}, start: 7, speed: 1},
      {
        name: 'Title',
        clip: {start: 25, end: 35},
        start: undefined,
        speed: undefined,
      },
      {
        name: 'Outro',
        clip: {start: 80, end: 100},
        start: undefined,
        speed: undefined,
      },
    ]);
    expect(items[3].keyframes?.[0].frame).toBe(30);
  });

  test('a sound fades only where the whole clip starts and ends', () => {
    const [first, middle, last] = retimeRangeAction.apply(
      [video],
      {items: ['Talk'], from: 20, to: 60, speed: 0.5},
      context,
    );
    expect([first.values.fadeIn, first.values.fadeOut]).toEqual([1, 0]);
    expect([middle.values.fadeIn, middle.values.fadeOut]).toEqual([0, 0]);
    expect([last.values.fadeIn, last.values.fadeOut]).toEqual([0, 1]);
    expect(middle.clip).toEqual({start: 20, end: 100});
    expect(middle.values.speed).toBe(0.5);
  });

  test('refuses a speed of 0', () => {
    expect(() =>
      retimeRangeAction.apply(
        [video],
        {scene: 'main', from: 0, to: 10, speed: 0},
        context,
      ),
    ).toThrow('Freeze a frame instead');
  });
});

describe('freezing a frame', () => {
  test('holds the picture, then plays on from the same moment', () => {
    const items = freezeFrameAction.apply(
      [video, title, outro],
      {scene: 'main', frame: 40, seconds: 1},
      context,
    );
    expect(shape(items)).toEqual([
      {name: 'Talk', clip: {start: 0, end: 40}, start: 1, speed: 1},
      {name: 'Talk (2)', clip: {start: 40, end: 50}, start: 5, speed: 0},
      {name: 'Talk (3)', clip: {start: 50, end: 110}, start: 5, speed: 1},
      {
        name: 'Title',
        clip: {start: 30, end: 60},
        start: undefined,
        speed: undefined,
      },
      {
        name: 'Outro',
        clip: {start: 110, end: 130},
        start: undefined,
        speed: undefined,
      },
    ]);
  });

  test('leaves clips that end at the frame where they are', () => {
    const kept = freezeFrameAction
      .apply(
        [video, {...title, clip: {start: 30, end: 40}}],
        {scene: 'main', frame: 40, seconds: 1},
        context,
      )
      .find(item => item.name === 'Title')!;
    expect(kept.clip).toEqual({start: 30, end: 40});
  });
});
