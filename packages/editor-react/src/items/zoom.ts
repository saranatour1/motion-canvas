// Zooming into a part of an image or a video, as a product demo zooms into
// the button being clicked. The item keeps its size and shows less of the
// picture: a zoom is a crop that keeps the shape, around a focus point.
// Pure, so the editor and the server work it out the same way.

import type { ItemField, ItemValues } from './types';

/** The fields that zoom into an image or a video. */
export const zoomFields: ItemField[] = [
  {
    key: 'zoom',
    label: 'Zoom',
    type: 'number',
    min: 1,
    max: 10,
    step: 0.1,
    group: 'Zoom',
  },
  {
    key: 'focusX',
    label: 'Focus X (%)',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    group: 'Zoom',
  },
  {
    key: 'focusY',
    label: 'Focus Y (%)',
    type: 'number',
    min: 0,
    max: 100,
    step: 1,
    group: 'Zoom',
  },
];

export const zoomDefaults: ItemValues = { zoom: 1, focusX: 50, focusY: 50 };

/** How much is cut off each side, as shares from 0 to 1. */
export interface CropShares {
  cropTop: number;
  cropRight: number;
  cropBottom: number;
  cropLeft: number;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const number = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * The crop that shows the zoomed part of a picture: of what the item's own
 * crop leaves, `1 / zoom` of its width and height, centered on the focus
 * point (in percent of that part) and kept inside it.
 */
export function zoomedCrop(crop: CropShares, values: ItemValues): CropShares {
  const zoom = clamp(number(values.zoom, 1), 1, 100);
  if (zoom === 1) return crop;
  const left = clamp(crop.cropLeft, 0, 1);
  const top = clamp(crop.cropTop, 0, 1);
  const width = Math.max(1 - left - clamp(crop.cropRight, 0, 1 - left), 0);
  const height = Math.max(1 - top - clamp(crop.cropBottom, 0, 1 - top), 0);
  const shownWidth = width / zoom;
  const shownHeight = height / zoom;
  const focusX = clamp(number(values.focusX, 50), 0, 100) / 100;
  const focusY = clamp(number(values.focusY, 50), 0, 100) / 100;
  const shownLeft = clamp(
    left + width * focusX - shownWidth / 2,
    left,
    left + width - shownWidth,
  );
  const shownTop = clamp(
    top + height * focusY - shownHeight / 2,
    top,
    top + height - shownHeight,
  );
  return {
    cropLeft: shownLeft,
    cropTop: shownTop,
    cropRight: Math.max(0, 1 - shownLeft - shownWidth),
    cropBottom: Math.max(0, 1 - shownTop - shownHeight),
  };
}
