import { describe, expect, it } from 'vite-plus/test';
import { withSpeedFitted } from './clips';
import type { EditorItem } from './types';

const video: EditorItem = {
  id: 'video',
  type: 'video',
  name: 'Talk',
  scene: 'main',
  hidden: false,
  layer: 'front',
  values: { speed: 1 },
  clip: { start: 10, end: 110 },
};

const at = (speed: number, item = video) =>
  withSpeedFitted(item, { ...item, values: { speed } });

describe('withSpeedFitted', () => {
  it('shortens the clip of a faster video and lengthens a slower one', () => {
    expect(at(2).clip).toEqual({ start: 10, end: 60 });
    expect(at(0.5).clip).toEqual({ start: 10, end: 210 });
  });

  it('keeps the clip when the speed starts or ends at 0', () => {
    expect(at(0).clip).toEqual(video.clip);
    expect(at(2, { ...video, values: { speed: 0 } }).clip).toEqual(video.clip);
  });

  it('leaves a video that shows for the whole scene without a clip', () => {
    expect(at(2, { ...video, clip: undefined }).clip).toBeUndefined();
  });
});
