import { describe, expect, it } from 'vite-plus/test';
import { freeSpot } from './placement';

const frame = { width: 1920, height: 1080 };
const size = { width: 200, height: 200 };

describe('freeSpot', () => {
  it('keeps the center when nothing is there', () => {
    expect(freeSpot([], size, frame)).toEqual({ x: 0, y: 0 });
  });

  it('moves next to what covers the center, inside the frame', () => {
    const spot = freeSpot(
      [{ x: 0, y: 0, width: 320, height: 200 }],
      size,
      frame,
    )!;
    expect(
      Math.abs(spot.x) * 2 >= 320 + 200 || Math.abs(spot.y) * 2 >= 400,
    ).toBe(true);
    expect(Math.abs(spot.x)).toBeLessThanOrEqual(836);
    expect(Math.abs(spot.y)).toBeLessThanOrEqual(416);
  });

  it('stays inside the frame when it starts outside', () => {
    expect(freeSpot([], size, frame, { x: 0, y: 900 })).toEqual({
      x: 0,
      y: 416,
    });
  });

  it('gives up when the frame is full', () => {
    expect(freeSpot([{ x: 0, y: 0, ...frame }], size, frame)).toBeNull();
  });
});
