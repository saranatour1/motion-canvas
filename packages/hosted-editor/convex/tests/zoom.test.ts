import { zoomRecording } from '@motion-canvas/editor-react/actions';
import type { EditorItem } from '@motion-canvas/editor-react';
import { zoomedCrop } from '@motion-canvas/editor-react/item-zoom';
import { describe, expect, test } from 'vite-plus/test';

const none = { cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 };

const video: EditorItem = {
  id: 'rec',
  type: 'video',
  name: 'Recording',
  scene: 'example',
  hidden: false,
  layer: 'front',
  values: { src: 'https://example.com/a.mp4', focusX: 80, focusY: 20 },
};

describe('zooming into a recording', () => {
  test('a zoom of 1 shows the whole picture', () => {
    expect(zoomedCrop(none, { zoom: 1, focusX: 10 })).toEqual(none);
  });

  test('zooms around the focus, kept inside the picture', () => {
    expect(zoomedCrop(none, { zoom: 2 })).toEqual({
      cropLeft: 0.25,
      cropTop: 0.25,
      cropRight: 0.25,
      cropBottom: 0.25,
    });
    // A focus near a corner stops at the edge rather than showing past it.
    const corner = zoomedCrop(none, { zoom: 4, focusX: 100, focusY: 0 });
    expect(corner.cropLeft).toBeCloseTo(0.75);
    expect(corner.cropRight).toBeCloseTo(0);
    expect(corner.cropTop).toBeCloseTo(0);
    expect(corner.cropBottom).toBeCloseTo(0.75);
  });

  test('zooms within what the crop leaves', () => {
    const zoomed = zoomedCrop(
      { cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0.5 },
      { zoom: 2, focusX: 50, focusY: 50 },
    );
    expect(zoomed.cropLeft).toBeCloseTo(0.625);
    expect(zoomed.cropRight).toBeCloseTo(0.125);
  });

  test('zooms in at a time, holds and zooms back out', () => {
    const [item] = zoomRecording.apply(
      [video],
      { id: 'rec', time: 2, zoom: 3 },
      { newId: () => Math.random().toString(36), fps: 30 },
    );
    const keys = (item.keyframes ?? [])
      .map(keyframe => [keyframe.frame, keyframe.values.zoom])
      .sort((a, b) => Number(a[0]) - Number(b[0]));
    expect(keys).toEqual([
      [42, 1],
      [60, 3],
      [120, 3],
      [138, 1],
    ]);
    // The item's own focus is kept for the whole zoom.
    expect(item.keyframes?.every(key => key.values.focusX === 80)).toBe(true);
  });

  test('only zooms images and videos', () => {
    expect(() =>
      zoomRecording.apply(
        [{ ...video, type: 'text' }],
        { id: 'rec', time: 1 },
        { newId: () => 'k', fps: 60 },
      ),
    ).toThrow('not an image or a video');
  });
});
