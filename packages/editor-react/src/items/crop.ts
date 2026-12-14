import type { ResizeHandle } from './resize';
import type { ItemValues } from './types';
import { zoomedCrop } from './zoom';

type Side = 'Top' | 'Right' | 'Bottom' | 'Left';
type Crop = Record<`crop${Side}`, number>;

const LEAST = 0.02;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const share = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) ? clamp(number, 0, 100) / 100 : 0;
};

export const canCrop = (values: ItemValues) => 'cropLeft' in values;

const cropShares = (values: ItemValues): Crop => ({
  cropTop: share(values.cropTop),
  cropRight: share(values.cropRight),
  cropBottom: share(values.cropBottom),
  cropLeft: share(values.cropLeft),
});

export function uncroppedBox(
  box: { width: number; height: number },
  values: ItemValues,
) {
  const shown = zoomedCrop(cropShares(values), values);
  const width =
    box.width / Math.max(1 - shown.cropLeft - shown.cropRight, LEAST);
  const height =
    box.height / Math.max(1 - shown.cropTop - shown.cropBottom, LEAST);
  return {
    left: -box.width / 2 - shown.cropLeft * width,
    top: -box.height / 2 - shown.cropTop * height,
    width,
    height,
  };
}

export function cropTo(
  box: { width: number; height: number },
  values: ItemValues,
  handle: ResizeHandle,
  point: { x: number; y: number },
) {
  const crop = cropShares(values);
  const whole = uncroppedBox(box, values);
  const next = { ...crop };
  const inward = { cropTop: 0, cropRight: 0, cropBottom: 0, cropLeft: 0 };
  const axes = [
    {
      at: handle.x,
      to: point.x,
      size: box.width,
      span: whole.width,
      sides: ['cropLeft', 'cropRight'] as const,
    },
    {
      at: handle.y,
      to: point.y,
      size: box.height,
      span: whole.height,
      sides: ['cropTop', 'cropBottom'] as const,
    },
  ];
  for (const { at, to, size, span, sides } of axes) {
    if (at === 0) continue;
    const [side, other] = at < 0 ? sides : [sides[1], sides[0]];
    const moved = size / 2 + (at < 0 ? to : -to);
    next[side] = clamp(crop[side] + moved / span, 0, 1 - crop[other] - LEAST);
    inward[side] = (next[side] - crop[side]) * span;
  }

  const percent = (value: number) => Math.round(value * 1000) / 10;
  const before = 1 - crop.cropLeft - crop.cropRight;
  const after = 1 - next.cropLeft - next.cropRight;
  const width = Number(values.width);
  return {
    values: {
      cropTop: percent(next.cropTop),
      cropRight: percent(next.cropRight),
      cropBottom: percent(next.cropBottom),
      cropLeft: percent(next.cropLeft),
      ...(Number.isFinite(width) && {
        width: Math.max(1, Math.round((width * after) / before)),
      }),
    },
    center: {
      x: (inward.cropLeft - inward.cropRight) / 2,
      y: (inward.cropTop - inward.cropBottom) / 2,
    },
  };
}
