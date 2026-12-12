// Turning a wide video into a vertical one, such as a two-person podcast
// stream with a chat on the side into a 9:16 short: keep the part with the
// speakers, crop the rest, and lay it out in the taller frame. Pure, so the
// editor and the server work it out the same way.

import type {CropShares} from './zoom';

/** A part of a picture, in percent of its width and height from its top left. */
export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * How the kept part fills the vertical frame:
 * - `fill`: a window of the frame's shape around the part covers the frame,
 *   for one speaker or anything about as tall as it is wide.
 * - `fit`: the part as it is, across the frame's width, with the captions
 *   under it, for a part that must stay whole.
 * - `split`: the part's left and right halves stacked, each filling half the
 *   frame, for two speakers side by side. With `speakers`, each speaker's
 *   own box gets a band of the frame instead, top to bottom.
 */
export const verticalLayouts = ['fill', 'fit', 'split'] as const;
export type VerticalLayout = (typeof verticalLayouts)[number];

/** One piece of the video in the frame: what of the picture it shows, and where. */
export interface VerticalPiece {
  crop: CropShares;
  /** The center of the piece, in pixels from the frame's center. */
  x: number;
  y: number;
  /** How wide it is drawn, in pixels; its height follows the crop's shape. */
  width: number;
  height: number;
}

/** Where the pieces and the captions go. */
export interface VerticalFrame {
  layout: VerticalLayout;
  pieces: VerticalPiece[];
  /** The center of the captions, in pixels from the frame's center. */
  captions: {x: number; y: number; maxWidth: number};
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const finite = (value: unknown, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/** A region kept inside the picture, as shares from 0 to 1, never empty. */
function shares(region: Partial<Region> | undefined) {
  const x = clamp(finite(region?.x, 0), 0, 99) / 100;
  const y = clamp(finite(region?.y, 0), 0, 99) / 100;
  const width = clamp(finite(region?.width, 100) / 100, 0.01, 1 - x);
  const height = clamp(finite(region?.height, 100) / 100, 0.01, 1 - y);
  return {x, y, width, height};
}

type Box = ReturnType<typeof shares>;

function toCrop(box: Box): CropShares {
  return {
    cropLeft: box.x,
    cropTop: box.y,
    cropRight: Math.max(0, 1 - box.x - box.width),
    cropBottom: Math.max(0, 1 - box.y - box.height),
  };
}

/**
 * The smallest window of a shape (`ratio`, width over height in pixels)
 * that covers a part of the picture, centered on it and kept inside the
 * picture. Where the picture is too small for that, the largest window of
 * that shape that fits, still centered on the part as far as it can be.
 */
export function windowAround(box: Box, ratio: number, aspect: number): Box {
  // In pixels of a picture `aspect` wide and 1 high.
  const partWidth = box.width * aspect;
  const partHeight = box.height;
  let width = Math.max(partWidth, partHeight * ratio);
  let height = width / ratio;
  const shrink = Math.min(1, aspect / width, 1 / height);
  width *= shrink;
  height *= shrink;
  const centerX = (box.x + box.width / 2) * aspect;
  const centerY = box.y + box.height / 2;
  const left = clamp(centerX - width / 2, 0, aspect - width);
  const top = clamp(centerY - height / 2, 0, 1 - height);
  return {
    x: left / aspect,
    y: top,
    width: width / aspect,
    height,
  };
}

/** The most speakers stacked in a split frame. */
export const MAX_SPEAKERS = 3;

/** The smallest box around some regions. */
function around(regions: Partial<Region>[]): Region {
  const boxes = regions.map(shares);
  const x = Math.min(...boxes.map(box => box.x));
  const y = Math.min(...boxes.map(box => box.y));
  const right = Math.max(...boxes.map(box => box.x + box.width));
  const bottom = Math.max(...boxes.map(box => box.y + box.height));
  return {
    x: x * 100,
    y: y * 100,
    width: (right - x) * 100,
    height: (bottom - y) * 100,
  };
}

/** The layout that suits a part: two halves for a wide one, filling otherwise. */
export function suggestedLayout(
  region: Partial<Region> | undefined,
  aspect: number,
): VerticalLayout {
  const box = shares(region);
  return (box.width * aspect) / box.height > 1.3 ? 'split' : 'fill';
}

/**
 * Lays a part of a video out in a frame: the crop of each piece, where it
 * goes, and where the captions go, centered across the frame.
 *
 * @param aspect - The video's width over its height, 16:9 for most.
 */
export function verticalFrame({
  region: wholeRegion,
  speakers,
  aspect,
  frameWidth,
  frameHeight,
  layout,
}: {
  region?: Partial<Region>;
  /**
   * Each speaker's own box, left to right or as they should stack, top to
   * bottom. Two or more stack in bands of the frame, one band each; one
   * fills the frame. Takes the place of `region`.
   */
  speakers?: Partial<Region>[];
  aspect: number;
  frameWidth: number;
  frameHeight: number;
  layout?: VerticalLayout;
}): VerticalFrame {
  const maxWidth = Math.round(frameWidth * 0.86);
  const people = (speakers ?? []).slice(0, MAX_SPEAKERS);

  if (people.length >= 2 && (layout === undefined || layout === 'split')) {
    const band = frameHeight / people.length;
    const ratio = frameWidth / band;
    const pieces = people.map((speaker, index) => ({
      crop: toCrop(windowAround(shares(speaker), ratio, aspect)),
      x: 0,
      y: -frameHeight / 2 + band * (index + 0.5),
      width: frameWidth,
      height: band,
    }));
    // On the seam under the first speaker, clear of the faces.
    return {
      layout: 'split',
      pieces,
      captions: {x: 0, y: Math.round(-frameHeight / 2 + band), maxWidth},
    };
  }

  // One speaker, or several kept together in one window.
  const region = people.length > 0 ? around(people) : wholeRegion;
  const box = shares(region);
  const chosen =
    layout ?? (people.length === 1 ? 'fill' : suggestedLayout(region, aspect));

  if (chosen === 'split') {
    const half = box.width / 2;
    const ratio = frameWidth / (frameHeight / 2);
    const pieces = [box.x, box.x + half].map((x, index) => {
      const shown = windowAround({...box, x, width: half}, ratio, aspect);
      return {
        crop: toCrop(shown),
        x: 0,
        y: (index === 0 ? -1 : 1) * (frameHeight / 4),
        width: frameWidth,
        height: frameHeight / 2,
      };
    });
    // On the seam between the two speakers, clear of both faces.
    return {layout: chosen, pieces, captions: {x: 0, y: 0, maxWidth}};
  }

  if (chosen === 'fit') {
    const ratio = (box.width * aspect) / box.height;
    // Across the frame, but never so tall the captions don't fit under it.
    const width = Math.min(frameWidth, frameHeight * 0.7 * ratio);
    const height = width / ratio;
    return {
      layout: chosen,
      pieces: [{crop: toCrop(box), x: 0, y: 0, width, height}],
      captions: {
        x: 0,
        y: Math.round(height / 2 + frameHeight * 0.06),
        maxWidth,
      },
    };
  }

  const shown = windowAround(box, frameWidth / frameHeight, aspect);
  const width = frameWidth;
  const height = (width * shown.height) / (shown.width * aspect);
  return {
    layout: chosen,
    pieces: [{crop: toCrop(shown), x: 0, y: 0, width, height}],
    // Below the faces and above the apps' buttons along the bottom.
    captions: {x: 0, y: Math.round(frameHeight * 0.2), maxWidth},
  };
}
