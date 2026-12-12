import {makeVertical} from '@motion-canvas/editor-react/actions';
import type {EditorItem} from '@motion-canvas/editor-react';
import {
  suggestedLayout,
  verticalFrame,
} from '@motion-canvas/editor-react/item-vertical';
import {describe, expect, test} from 'vite-plus/test';

const video: EditorItem = {
  id: 'stream',
  type: 'video',
  name: 'Stream',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: {src: 'https://example.com/a.mp4', x: 200, width: 640, zoom: 2},
  keyframes: [
    {id: 'k1', frame: 0, easing: 'linear', values: {zoom: 1, opacity: 0}},
  ],
};

const captions: EditorItem = {
  id: 'subs',
  type: 'captions',
  name: 'Captions',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: {x: -300, y: 380, cues: '[]'},
};

// The speakers' cameras of a stream, left of a chat that takes the right third.
const speakers = {x: 5, y: 20, width: 55, height: 45};

let ids = 0;
const context = {newId: () => `new-${++ids}`, fps: 60};

/** The shape a crop leaves of a 16:9 picture, width over height in pixels. */
const shapeOf = (crop: {
  cropTop: number;
  cropRight: number;
  cropBottom: number;
  cropLeft: number;
}) =>
  ((1 - crop.cropLeft - crop.cropRight) * 16) /
  ((1 - crop.cropTop - crop.cropBottom) * 9);

describe('making a video vertical', () => {
  test('a wide part splits into two stacked halves', () => {
    expect(suggestedLayout(speakers, 16 / 9)).toBe('split');
    expect(suggestedLayout({x: 30, width: 20}, 16 / 9)).toBe('fill');
  });

  test('each half fills half of the frame, cut where the speakers meet', () => {
    const frame = verticalFrame({
      region: speakers,
      aspect: 16 / 9,
      frameWidth: 1080,
      frameHeight: 1920,
    });
    expect(frame.layout).toBe('split');
    const [top, bottom] = frame.pieces;
    expect(top.y).toBe(-480);
    expect(bottom.y).toBe(480);
    for (const piece of frame.pieces) {
      expect(piece.width).toBe(1080);
      expect(shapeOf(piece.crop)).toBeCloseTo(1080 / 960);
    }
    // The left speaker on top, the right one below, none of the chat.
    expect(top.crop.cropLeft).toBeLessThan(bottom.crop.cropLeft);
    expect(1 - bottom.crop.cropRight).toBeLessThanOrEqual(0.66);
    expect(frame.captions).toEqual({x: 0, y: 0, maxWidth: 929});
  });

  test('fill covers the frame with a window around the part', () => {
    const frame = verticalFrame({
      region: {x: 40, y: 10, width: 20, height: 80},
      aspect: 16 / 9,
      frameWidth: 1080,
      frameHeight: 1920,
      layout: 'fill',
    });
    const [piece] = frame.pieces;
    expect(shapeOf(piece.crop)).toBeCloseTo(9 / 16);
    expect(piece.height).toBeCloseTo(1920);
    // Centered on the part: as much cut off the left as off the right.
    expect(piece.crop.cropLeft).toBeCloseTo(piece.crop.cropRight);
    expect(frame.captions.x).toBe(0);
  });

  test('fit keeps the part whole with the captions under it', () => {
    const frame = verticalFrame({
      region: speakers,
      aspect: 16 / 9,
      frameWidth: 1080,
      frameHeight: 1920,
      layout: 'fit',
    });
    const [piece] = frame.pieces;
    expect(piece.crop.cropLeft).toBeCloseTo(0.05);
    expect(piece.crop.cropTop).toBeCloseTo(0.2);
    expect(piece.width).toBe(1080);
    expect(frame.captions.y).toBeGreaterThan(piece.height / 2);
  });

  test('crops the video, adds a muted copy and centers the captions', () => {
    const items = makeVertical.apply(
      [video, captions],
      {id: 'stream', region: speakers},
      context,
    );
    expect(items.map(item => item.type)).toEqual([
      'video',
      'video',
      'captions',
    ]);
    const [top, bottom, subs] = items;
    expect(top.id).toBe('stream');
    expect(top.values).toMatchObject({x: 0, y: -480, width: 1080, zoom: 1});
    expect(top.values.muted).toBeUndefined();
    expect(bottom.id).not.toBe('stream');
    expect(bottom.name).toBe('Stream (2)');
    expect(bottom.values).toMatchObject({y: 480, muted: true});
    // Keyframes on what reframing sets are dropped, others stay.
    expect(top.keyframes).toEqual([
      {id: 'k1', frame: 0, easing: 'linear', values: {opacity: 0}},
    ]);
    expect(bottom.keyframes?.[0].id).not.toBe('k1');
    expect(subs.values).toMatchObject({x: 0, y: 0, maxWidth: 929});
  });

  test('fit adds a dark backdrop behind the scene', () => {
    const items = makeVertical.apply(
      [video],
      {id: 'stream', region: speakers, layout: 'fit'},
      context,
    );
    expect(items.map(item => item.type)).toEqual(['backdrop', 'video']);
  });

  test('each speaker gets their own band, framed on them', () => {
    // Two cameras not split down the middle: a big host, a small guest.
    const host = {x: 2, y: 10, width: 40, height: 70};
    const guest = {x: 48, y: 30, width: 14, height: 25};
    const frame = verticalFrame({
      speakers: [host, guest],
      aspect: 16 / 9,
      frameWidth: 1080,
      frameHeight: 1920,
    });
    expect(frame.layout).toBe('split');
    expect(frame.pieces.map(piece => piece.y)).toEqual([-480, 480]);
    expect(frame.captions.y).toBe(0);
    for (const [piece, box] of [
      [frame.pieces[0], host],
      [frame.pieces[1], guest],
    ] as const) {
      expect(shapeOf(piece.crop)).toBeCloseTo(1080 / 960, 3);
      // The window is centered on the speaker, inside the picture.
      const left = piece.crop.cropLeft * 100;
      const right = 100 - piece.crop.cropRight * 100;
      expect(left).toBeLessThanOrEqual(box.x + 0.01);
      expect(right).toBeGreaterThanOrEqual(box.x + box.width - 0.01);
    }
  });

  test('three speakers stack in thirds; one fills the frame', () => {
    const three = verticalFrame({
      speakers: [
        {x: 0, y: 0, width: 33, height: 100},
        {x: 33, y: 0, width: 33, height: 100},
        {x: 66, y: 0, width: 34, height: 100},
      ],
      aspect: 16 / 9,
      frameWidth: 1080,
      frameHeight: 1920,
    });
    expect(three.pieces.map(piece => piece.y)).toEqual([-640, 0, 640]);
    expect(three.captions.y).toBe(-320);

    const one = verticalFrame({
      speakers: [{x: 60, y: 20, width: 20, height: 40}],
      aspect: 16 / 9,
      frameWidth: 1080,
      frameHeight: 1920,
    });
    expect(one.layout).toBe('fill');
    expect(one.pieces).toHaveLength(1);
    expect(shapeOf(one.pieces[0].crop)).toBeCloseTo(1080 / 1920, 3);
  });

  test('make_vertical adds a muted copy for each extra speaker', () => {
    const items = makeVertical.apply(
      [video, captions],
      {
        id: 'stream',
        speakers: [
          {x: 0, y: 0, width: 30, height: 60},
          {x: 35, y: 0, width: 30, height: 60},
          {x: 70, y: 0, width: 30, height: 60},
        ],
      },
      context,
    );
    expect(items.filter(item => item.type === 'video')).toHaveLength(3);
    expect(items.filter(item => item.values.muted === true)).toHaveLength(2);
  });

  test('refuses an item that is not a video', () => {
    expect(() => makeVertical.apply([captions], {id: 'subs'}, context)).toThrow(
      /not a video/,
    );
  });
});
