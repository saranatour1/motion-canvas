import {setZooms, zoomRecording} from '@motion-canvas/editor-react/actions';
import type {EditorItem} from '@motion-canvas/editor-react';
import {
  autoZoomSettings,
  type MotionSample,
  planZooms,
} from '@motion-canvas/editor-react/item-auto-zoom';
import {describe, expect, test} from 'vite-plus/test';

/** Samples every 0.2 s from `from` to `to`, moving in a small box. */
function moving(
  from: number,
  to: number,
  box = {x: 0.7, y: 0.6, width: 0.1, height: 0.08},
): MotionSample[] {
  const samples: MotionSample[] = [];
  for (let time = from; time <= to + 1e-9; time += 0.2) {
    samples.push({time: Math.round(time * 10) / 10, changed: 0.01, box});
  }
  return samples;
}

const still = (from: number, to: number): MotionSample[] =>
  moving(from, to).map(sample => ({...sample, changed: 0, box: null}));

const video: EditorItem = {
  id: 'rec',
  type: 'video',
  name: 'Recording',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: {src: 'https://example.com/a.mp4'},
};

let next = 0;
const context = {newId: () => `k${next++}`, fps: 30};

describe('auto zoom', () => {
  test('zooms in where the movement is, for as long as it lasts', () => {
    const zooms = planZooms([
      ...still(0, 1.8),
      ...moving(2, 4),
      ...still(4.2, 8),
    ]);
    expect(zooms).toEqual([
      {time: 2, hold: 2, focusX: 75, focusY: 64, zoom: 2.2, transition: 0.8},
    ]);
  });

  test('a short twitch, a whole-screen change and a still video get no zoom', () => {
    expect(planZooms(still(0, 5))).toEqual([]);
    expect(planZooms(moving(1, 1.1))).toEqual([]);
    const scroll = moving(1, 3).map(sample => ({
      ...sample,
      changed: 0.6,
      box: {x: 0, y: 0, width: 1, height: 1},
    }));
    expect(planZooms(scroll)).toEqual([]);
  });

  test('a big region zooms in less', () => {
    const [zoom] = planZooms(
      moving(1, 3, {x: 0.1, y: 0.1, width: 0.4, height: 0.3}),
    );
    expect(zoom.zoom).toBe(1.5);
    expect(zoom).toMatchObject({focusX: 30, focusY: 25});
  });

  test('movement in two far places zooms twice, with a pause between', () => {
    const zooms = planZooms([
      ...moving(1, 2),
      ...still(2.2, 6.8),
      ...moving(7, 8.2, {x: 0.05, y: 0.05, width: 0.1, height: 0.1}),
    ]);
    expect(zooms).toHaveLength(2);
    // The second starts zooming in at least the cooldown after the first
    // is out.
    const {transition, cooldown} = autoZoomSettings('balanced');
    expect(zooms[1].time - transition).toBeGreaterThanOrEqual(
      zooms[0].time + zooms[0].hold + transition + cooldown - 1e-9,
    );
  });

  test('movement elsewhere right after a zoom gets none, rather than jumping', () => {
    const zooms = planZooms([
      ...moving(1, 3),
      ...still(3.2, 3.8),
      ...moving(4, 4.8, {x: 0.05, y: 0.05, width: 0.1, height: 0.1}),
    ]);
    expect(zooms).toHaveLength(1);
    expect(zooms[0]).toMatchObject({focusX: 75});
  });

  test('movement close in time and place stays zoomed in', () => {
    const zooms = planZooms([
      ...moving(1, 2),
      ...still(2.2, 2.6),
      ...moving(2.8, 4),
    ]);
    expect(zooms).toHaveLength(1);
    expect(zooms[0]).toMatchObject({time: 1});
    expect(zooms[0].hold).toBeCloseTo(3);
  });

  test('a webcam that moves all the time is left out', () => {
    // A 32 by 18 grid: the webcam in the bottom right corner moves in every
    // sample, a menu opens top left between 10 and 12 s.
    const samples: MotionSample[] = [];
    for (let i = 1; i <= 150; i++) {
      const time = i / 5;
      const cells = Array.from<number>({length: 32 * 18}).fill(0);
      for (let y = 13; y < 18; y++) {
        for (let x = 26; x < 32; x++) cells[y * 32 + x] = 0.3;
      }
      if (time >= 10 && time <= 12) {
        for (let y = 2; y < 5; y++) {
          for (let x = 3; x < 7; x++) cells[y * 32 + x] = 0.5;
        }
      }
      samples.push({
        time,
        changed: 0.05,
        box: {x: 0, y: 0, width: 1, height: 1},
        grid: {cols: 32, rows: 18, cells},
      });
    }
    const zooms = planZooms(samples);
    expect(zooms).toHaveLength(1);
    expect(zooms[0]).toMatchObject({time: 10, focusX: 16, focusY: 19});
  });

  test('a blip every few seconds never adds up to one long zoom', () => {
    // A chat line or a cursor twitch every 2 s, in about the same place.
    const samples: MotionSample[] = [];
    for (let time = 0.2; time <= 30; time += 0.2) {
      const blip = Math.round(time * 10) % 20 === 0;
      samples.push({
        time: Math.round(time * 10) / 10,
        changed: blip ? 0.01 : 0,
        box: blip
          ? {x: 0.8, y: 0.3 + (time % 6) / 20, width: 0.1, height: 0.03}
          : null,
      });
    }
    expect(planZooms(samples)).toEqual([]);
  });

  test('two places moving at once zoom on the busier, not between them', () => {
    const samples: MotionSample[] = [];
    for (let i = 5; i <= 20; i++) {
      const cells = Array.from<number>({length: 32 * 18}).fill(0);
      // Typing, bottom left, and a blinking spot top right.
      for (let x = 2; x < 10; x++) cells[15 * 32 + x] = 0.4;
      cells[1 * 32 + 30] = 0.1;
      samples.push({
        time: i / 5,
        changed: 0.01,
        box: {x: 0, y: 0, width: 1, height: 1},
        grid: {cols: 32, rows: 18, cells},
      });
    }
    const [zoom] = planZooms(samples);
    expect(zoom.focusX).toBeLessThan(40);
    expect(zoom.focusY).toBeGreaterThan(80);
  });

  test('keeps at most a few zooms a minute, the busiest ones', () => {
    // Movement for 1.2 s every 6 s for a minute, in turn in two places.
    const samples: MotionSample[] = [];
    for (let start = 1; start < 60; start += 6) {
      const busy = start === 19 ? 0.2 : 0.01;
      const box =
        (start - 1) % 12 === 0
          ? {x: 0.7, y: 0.6, width: 0.1, height: 0.08}
          : {x: 0.1, y: 0.1, width: 0.1, height: 0.08};
      samples.push(
        ...moving(start, start + 1.2, box).map(sample => ({
          ...sample,
          changed: busy,
        })),
        ...still(start + 1.4, start + 5.8),
      );
    }
    const lively = planZooms(samples, {sensitivity: 'lively'});
    const capped = planZooms(samples, {sensitivity: 'lively', maxPerMinute: 2});
    expect(capped.length).toBeLessThanOrEqual(2);
    expect(capped.length).toBeLessThan(lively.length);
    // The busiest stretch is one of them.
    expect(capped.some(zoom => zoom.time === 19)).toBe(true);
    // Calm keeps fewer than lively.
    expect(planZooms(samples, {sensitivity: 'calm'}).length).toBeLessThan(
      lively.length,
    );
  });

  test('setting zooms replaces the ones there were', () => {
    const once = zoomRecording.apply([video], {id: 'rec', time: 5}, context);
    const [item] = setZooms.apply(
      once,
      {
        id: 'rec',
        zooms: [
          {time: 1, hold: 1, zoom: 2, focusX: 20, focusY: 30},
          {time: 4, hold: 1, zoom: 3, focusX: 80, focusY: 70},
        ],
      },
      context,
    );
    const frames = (item.keyframes ?? [])
      .filter(keyframe => 'zoom' in keyframe.values)
      .map(keyframe => [keyframe.frame, keyframe.values.zoom])
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(frames).toEqual([
      [12, 1],
      [30, 2],
      [60, 2],
      [78, 1],
      [102, 1],
      [120, 3],
      [150, 3],
      [168, 1],
    ]);
    const [none] = setZooms.apply([item], {id: 'rec', zooms: []}, context);
    expect(none.keyframes ?? []).toEqual([]);
    expect(none.values.zoom).toBe(1);
  });
});
