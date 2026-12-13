import { describe, expect, it } from 'vite-plus/test';
import { cropBox } from './crop.js';

describe('cropBox', () => {
  it('keeps the whole picture without a crop', () => {
    const box = cropBox(200, 100, { top: 0, right: 0, bottom: 0, left: 0 });
    expect([box.x, box.y, box.width, box.height]).toEqual([0, 0, 200, 100]);
  });

  it('cuts a share off each side', () => {
    const box = cropBox(200, 100, {
      top: 0.1,
      right: 0.25,
      bottom: 0.2,
      left: 0.25,
    });
    expect([box.x, box.y, box.width, box.height]).toEqual([50, 10, 100, 70]);
  });

  it('always leaves at least a pixel', () => {
    const box = cropBox(200, 100, {
      top: 0.8,
      right: 0.9,
      bottom: 0.9,
      left: 0.5,
    });
    expect(box.width).toBe(1);
    expect(box.height).toBe(1);
    expect(
      cropBox(200, 100, { top: NaN, right: -1, bottom: 2, left: 0 }).height,
    ).toBe(1);
  });
});
