import {setZooms, zoomRecording} from '@motion-canvas/editor-react/actions';
import type {EditorItem} from '@motion-canvas/editor-react';
import {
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
      {time: 2, hold: 2, focusX: 75, focusY: 64, zoom: 2.5},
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

  test('movement in two far places zooms twice, apart', () => {
    const zooms = planZooms([
      ...moving(1, 2),
      ...still(2.2, 4),
      ...moving(4.2, 5.4, {x: 0.05, y: 0.05, width: 0.1, height: 0.1}),
    ]);
    expect(zooms).toHaveLength(2);
    // The second starts zooming in after the first is out.
    expect(zooms[1].time - 0.6).toBeGreaterThanOrEqual(
      zooms[0].time + zooms[0].hold + 0.6,
    );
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
