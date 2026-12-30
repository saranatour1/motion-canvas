import type { EditorItem } from '@motion-canvas/editor-react';
import {
  cutRangeAction,
  freezeFrameAction,
  retimeRangeAction,
  rippleDeleteAction,
} from '@motion-canvas/editor-react/actions';
import { defaultItemTypes } from '@motion-canvas/editor-react/item-types';
import { stretch } from '@motion-canvas/editor-react/sound-stretch';
import { describe, expect, test } from 'vite-plus/test';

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
  clip: { start: 0, end: 100 },
};
const title: EditorItem = {
  id: 'title',
  type: 'text',
  name: 'Title',
  scene: 'main',
  hidden: false,
  layer: 'front',
  values: { text: 'Hi' },
  clip: { start: 30, end: 50 },
  keyframes: [{ id: 'k', frame: 40, values: { opacity: 1 }, easing: 'linear' }],
};
const outro: EditorItem = {
  ...title,
  id: 'outro',
  name: 'Outro',
  clip: { start: 100, end: 120 },
  keyframes: [],
};

const shape = (items: EditorItem[]) =>
  items.map(({ name, clip, values }) => ({
    name,
    clip,
    start: values.start,
    speed: values.speed,
  }));

describe('retiming part of a video', () => {
  test('speeds up a range, so the rest of the edit comes sooner', () => {
    const items = retimeRangeAction.apply(
      [video, title, outro],
      { scene: 'main', from: 20, to: 60, speed: 2 },
      context,
    );
    expect(shape(items)).toEqual([
      { name: 'Talk', clip: { start: 0, end: 20 }, start: 1, speed: 1 },
      { name: 'Talk (2)', clip: { start: 20, end: 40 }, start: 3, speed: 2 },
      { name: 'Talk (3)', clip: { start: 40, end: 80 }, start: 7, speed: 1 },
      {
        name: 'Title',
        clip: { start: 25, end: 35 },
        start: undefined,
        speed: undefined,
      },
      {
        name: 'Outro',
        clip: { start: 80, end: 100 },
        start: undefined,
        speed: undefined,
      },
    ]);
    expect(items[3].keyframes?.[0].frame).toBe(30);
  });

  test('a sound fades only where the whole clip starts and ends', () => {
    const [first, middle, last] = retimeRangeAction.apply(
      [video],
      { items: ['Talk'], from: 20, to: 60, speed: 0.5 },
      context,
    );
    expect([first.values.fadeIn, first.values.fadeOut]).toEqual([1, 0]);
    expect([middle.values.fadeIn, middle.values.fadeOut]).toEqual([0, 0]);
    expect([last.values.fadeIn, last.values.fadeOut]).toEqual([0, 1]);
    expect(middle.clip).toEqual({ start: 20, end: 100 });
    expect(middle.values.speed).toBe(0.5);
  });

  test('speeds up a video that shows for the whole scene', () => {
    const whole = { ...video, clip: undefined };
    const items = retimeRangeAction.apply(
      [whole],
      { items: ['video'], from: 0, to: 100, speed: 2 },
      { ...context, sceneLength: () => 100 },
    );
    expect(shape(items)).toEqual([
      { name: 'Talk', clip: { start: 0, end: 50 }, start: 1, speed: 2 },
    ]);
    expect(
      retimeRangeAction.apply(
        [whole],
        { items: ['video'], from: 0, to: 100, speed: 2 },
        context,
      ),
    ).toEqual([whole]);
  });

  test('refuses a speed of 0', () => {
    expect(() =>
      retimeRangeAction.apply(
        [video],
        { scene: 'main', from: 0, to: 10, speed: 0 },
        context,
      ),
    ).toThrow('Freeze a frame instead');
  });
});

describe('freezing a frame', () => {
  test('holds the picture, then plays on from the same moment', () => {
    const items = freezeFrameAction.apply(
      [video, title, outro],
      { scene: 'main', frame: 40, seconds: 1 },
      context,
    );
    expect(shape(items)).toEqual([
      { name: 'Talk', clip: { start: 0, end: 40 }, start: 1, speed: 1 },
      { name: 'Talk (2)', clip: { start: 40, end: 50 }, start: 5, speed: 0 },
      { name: 'Talk (3)', clip: { start: 50, end: 110 }, start: 5, speed: 1 },
      {
        name: 'Title',
        clip: { start: 30, end: 60 },
        start: undefined,
        speed: undefined,
      },
      {
        name: 'Outro',
        clip: { start: 110, end: 130 },
        start: undefined,
        speed: undefined,
      },
    ]);
  });

  test('leaves clips that end at the frame where they are', () => {
    const kept = freezeFrameAction
      .apply(
        [video, { ...title, clip: { start: 30, end: 40 } }],
        { scene: 'main', frame: 40, seconds: 1 },
        context,
      )
      .find(item => item.name === 'Title')!;
    expect(kept.clip).toEqual({ start: 30, end: 40 });
  });
});

describe('captions follow the retime', () => {
  const captions: EditorItem = {
    id: 'captions',
    type: 'captions',
    name: 'Captions',
    scene: 'main',
    hidden: false,
    layer: 'front',
    values: {
      cues: JSON.stringify([
        {
          start: 1,
          end: 3,
          text: 'one',
          words: [{ start: 1, end: 3, text: 'one' }],
        },
        { start: 7, end: 8, text: 'two' },
      ]),
    },
  };
  const cuesOf = (items: EditorItem[]) =>
    JSON.parse(String(items.find(item => item.id === 'captions')!.values.cues));

  test('lines in a sped-up range get shorter, and later lines come sooner', () => {
    const [one, two] = cuesOf(
      retimeRangeAction.apply(
        [video, captions],
        { items: ['Talk'], from: 20, to: 60, speed: 2 },
        context,
      ),
    );
    expect([one.start, one.end, one.words[0].end]).toEqual([1, 2.5, 2.5]);
    expect([two.start, two.end]).toEqual([5, 6]);
  });

  test('a line showing at a freeze stays up through it', () => {
    const [one, two] = cuesOf(
      freezeFrameAction.apply(
        [video, captions],
        { scene: 'main', frame: 20, seconds: 1 },
        context,
      ),
    );
    expect([one.start, one.end]).toEqual([1, 4]);
    expect([two.start, two.end]).toEqual([8, 9]);
  });

  test('cutting a range and closing the gap moves later lines back', () => {
    const [one, two] = cuesOf(
      cutRangeAction.apply(
        [video, captions],
        { items: ['Talk'], from: 20, to: 60, ripple: true },
        context,
      ),
    );
    expect([one.start, one.end, one.words[0].end]).toEqual([1, 2, 2]);
    expect([two.start, two.end]).toEqual([3, 4]);
  });

  test('deleting a clip and closing the gap drops the lines inside it', () => {
    const later = {
      ...captions,
      values: {
        cues: JSON.stringify([
          { start: 7, end: 8, text: 'two' },
          { start: 11, end: 12, text: 'three' },
        ]),
      },
    };
    expect(
      cuesOf(
        rippleDeleteAction.apply(
          [video, outro, later],
          { items: ['Talk'] },
          context,
        ),
      ),
    ).toEqual([{ start: 1, end: 2, text: 'three' }]);
  });
});

describe('sped-up sound keeps its pitch', () => {
  const rate = 8000;
  const tone = Float32Array.from({ length: rate * 2 }, (_, index) =>
    Math.sin((2 * Math.PI * 200 * index) / rate),
  );
  const fakeBuffer = (channels: Float32Array[]) =>
    ({
      sampleRate: rate,
      numberOfChannels: channels.length,
      length: channels[0].length,
      getChannelData: (channel: number) => channels[channel],
    }) as unknown as AudioBuffer;
  const fakeContext = {
    createBuffer: (count: number, length: number) =>
      fakeBuffer(Array.from({ length: count }, () => new Float32Array(length))),
  } as unknown as BaseAudioContext;
  const crossings = (data: Float32Array) =>
    data.slice(1).filter((value, index) => value >= 0 && data[index] < 0)
      .length;

  test('twice as fast lasts half as long at the same pitch', () => {
    const out = stretch(fakeContext, fakeBuffer([tone]), 0, 0.5, 2);
    const data = out.getChannelData(0);
    expect(data.length).toBe(rate / 2);
    expect(crossings(data)).toBeGreaterThan(95);
    expect(crossings(data)).toBeLessThan(105);
  });
});
