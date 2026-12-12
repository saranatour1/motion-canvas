import {cropTo, uncroppedBox} from '@motion-canvas/editor-react/item-crop';
import {describe, expect, test} from 'vite-plus/test';

const values = {
  width: 640,
  cropTop: 0,
  cropRight: 0,
  cropBottom: 0,
  cropLeft: 0,
  zoom: 1,
};
const box = {width: 640, height: 360};

describe('cropping on the canvas', () => {
  test('dragging the left side in cuts off the left and keeps the scale', () => {
    // The left side moves from -320 to -160: a quarter of the picture.
    const {values: next, center} = cropTo(
      box,
      values,
      {x: -1, y: 0},
      {
        x: -160,
        y: 0,
      },
    );
    expect(next.cropLeft).toBe(25);
    expect(next.cropRight).toBe(0);
    expect(next.width).toBe(480);
    // The center moves right by half of what was cut, so the right side stays.
    expect(center).toEqual({x: 80, y: 0});
  });

  test('a corner crops both of its sides', () => {
    const {values: next, center} = cropTo(
      box,
      values,
      {x: 1, y: 1},
      {
        x: 160,
        y: 90,
      },
    );
    expect(next.cropRight).toBe(25);
    expect(next.cropBottom).toBe(25);
    expect(next.width).toBe(480);
    expect(center).toEqual({x: -80, y: -45});
  });

  test('dragging out again brings back what was cut off, and no further', () => {
    const cropped = {...values, cropLeft: 25, width: 480};
    const {values: next, center} = cropTo(
      {width: 480, height: 360},
      cropped,
      {x: -1, y: 0},
      {x: -1000, y: 0},
    );
    expect(next.cropLeft).toBe(0);
    expect(next.width).toBe(640);
    expect(center.x).toBe(-80);
  });

  test('a crop always leaves some of the picture', () => {
    const {values: next} = cropTo(box, values, {x: -1, y: 0}, {x: 900, y: 0});
    expect(next.cropLeft).toBe(98);
    expect(next.width).toBeGreaterThanOrEqual(1);
  });

  test('the whole picture reaches past what the crop leaves', () => {
    const whole = uncroppedBox(
      {width: 480, height: 360},
      {...values, cropLeft: 25, width: 480},
    );
    expect(whole).toEqual({left: -400, top: -180, width: 640, height: 360});
  });
});
