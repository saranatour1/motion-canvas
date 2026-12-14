import { BBox } from '@saranatour1/core';

/** How much of a picture is cut off each side, as a share of its size. */
export interface Crop {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const share = (value: number) =>
  Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;

/**
 * The part of a picture of some natural size that is left after a crop, in
 * the picture's pixels. At least one pixel is always left.
 */
export function cropBox(width: number, height: number, crop: Crop): BBox {
  const left = share(crop.left);
  const top = share(crop.top);
  const right = Math.min(share(crop.right), 1 - left);
  const bottom = Math.min(share(crop.bottom), 1 - top);
  return new BBox(
    width * left,
    height * top,
    Math.max(width * (1 - left - right), Math.min(width, 1)),
    Math.max(height * (1 - top - bottom), Math.min(height, 1)),
  );
}
