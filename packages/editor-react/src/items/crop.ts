// Cropping an image or a video by dragging the sides of its box on the canvas.
// Pure, so it can be tested without a canvas.

import type {ResizeHandle} from './resize';
import {zoomedCrop} from './zoom';
import type {ItemValues} from './types';

/** The keys of the crop fields, by side. */
export const CROP_KEYS = {
  top: 'cropTop',
  right: 'cropRight',
  bottom: 'cropBottom',
  left: 'cropLeft',
} as const;

/** Whether an item's values can be cropped. */
export const canCrop = (values: ItemValues) => CROP_KEYS.left in values;

/** The least share of the picture a crop leaves on each axis. */
const LEAST = 0.02;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** A crop value, in percent, as a share from 0 to 1. */
const share = (values: ItemValues, key: string) => {
  const value = Number(values[key]);
  return Number.isFinite(value) ? clamp(value, 0, 100) / 100 : 0;
};

/** How much is cut off each side, as shares from 0 to 1. */
export function cropShares(values: ItemValues) {
  return {
    top: share(values, CROP_KEYS.top),
    right: share(values, CROP_KEYS.right),
    bottom: share(values, CROP_KEYS.bottom),
    left: share(values, CROP_KEYS.left),
  };
}

/**
 * The whole picture before its crop, in the item's own coordinates, given the
 * size of its box: where it would reach if nothing were cut off.
 */
export function uncroppedBox(
  box: {width: number; height: number},
  values: ItemValues,
) {
  const crop = cropShares(values);
  // What the box shows, once a zoom has picked part of what the crop leaves.
  const shown = zoomedCrop(
    {
      cropTop: crop.top,
      cropRight: crop.right,
      cropBottom: crop.bottom,
      cropLeft: crop.left,
    },
    values,
  );
  const across =
    box.width / Math.max(1 - shown.cropLeft - shown.cropRight, LEAST / 100);
  const down =
    box.height / Math.max(1 - shown.cropTop - shown.cropBottom, LEAST / 100);
  const left = -box.width / 2 - shown.cropLeft * across;
  const top = -box.height / 2 - shown.cropTop * down;
  return {left, top, width: across, height: down};
}

/**
 * The crop values an item gets when one of its handles is dragged to a point,
 * given in the item's own coordinates, and where its center moves to so that
 * the picture itself stays put. A side handle moves that side, a corner moves
 * both of its sides.
 *
 * @remarks
 * The width grows or shrinks with what is left of the picture, so it keeps
 * its scale: cropping hides part of it instead of stretching the rest.
 */
export function cropTo(
  box: {width: number; height: number},
  values: ItemValues,
  handle: ResizeHandle,
  point: {x: number; y: number},
) {
  const crop = cropShares(values);
  const whole = uncroppedBox(box, values);
  const next = {...crop};
  if (handle.x === -1) {
    next.left = clamp(
      crop.left + (point.x + box.width / 2) / whole.width,
      0,
      1 - crop.right - LEAST,
    );
  } else if (handle.x === 1) {
    next.right = clamp(
      crop.right + (box.width / 2 - point.x) / whole.width,
      0,
      1 - crop.left - LEAST,
    );
  }
  if (handle.y === -1) {
    next.top = clamp(
      crop.top + (point.y + box.height / 2) / whole.height,
      0,
      1 - crop.bottom - LEAST,
    );
  } else if (handle.y === 1) {
    next.bottom = clamp(
      crop.bottom + (box.height / 2 - point.y) / whole.height,
      0,
      1 - crop.top - LEAST,
    );
  }

  // How far each side moved inward, in the item's units.
  const inward = {
    left: (next.left - crop.left) * whole.width,
    right: (next.right - crop.right) * whole.width,
    top: (next.top - crop.top) * whole.height,
    bottom: (next.bottom - crop.bottom) * whole.height,
  };
  const before = 1 - crop.left - crop.right;
  const after = 1 - next.left - next.right;
  const width = Number(values.width);
  const percent = (value: number) => Math.round(value * 1000) / 10;
  return {
    values: {
      [CROP_KEYS.top]: percent(next.top),
      [CROP_KEYS.right]: percent(next.right),
      [CROP_KEYS.bottom]: percent(next.bottom),
      [CROP_KEYS.left]: percent(next.left),
      ...(Number.isFinite(width) && before > 0
        ? {width: Math.max(1, Math.round((width * after) / before))}
        : {}),
    },
    center: {
      x: (inward.left - inward.right) / 2,
      y: (inward.top - inward.bottom) / 2,
    },
  };
}
