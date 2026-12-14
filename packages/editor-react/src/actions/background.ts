import {
  effectIds,
  effectValues,
  findEffect,
  withEffect,
  withoutEffect,
} from '../items/effects';
import { findItem } from '../items/find';
import type { EditorItem } from '../items/types';
import { defineAction } from './types';

/** Where an image or a video keeps its file from before its cutout. */
export const ORIGINAL_SRC_KEY = 'originalSrc';

/** The effect that keys out a color. */
const COLOR_KEY = 'colorKey';

export interface RemoveBackgroundArgs {
  id: string;
  /** The `src` of the same image or video with its background taken out. */
  cutout?: string;
  /** The background's color, as hex, to make transparent. */
  color?: string;
  tolerance?: number;
  softness?: number;
  /** Puts the background back. */
  restore?: boolean;
}

export const removeBackground = defineAction<RemoveBackgroundArgs>({
  name: 'item.removeBackground',
  title: 'Remove background',
  description:
    "Takes the background out from behind an image or a video, so only its subject shows. Give one of: `cutout`, the `src` of the same picture with a transparent background (a PNG or WebP for an image; for a video, a WebM with an alpha channel, the same length and timing), which takes the place of the file while the original is kept; or `color`, the background's hex color, such as #00ff00 for a green screen or #ffffff for a plain white backdrop, which is made transparent with the colorKey effect (`tolerance`, 0 to 1.8, default 0.3, takes in colors further from it; `softness`, 0 to 1, default 0.1, feathers the edge). Calling it again replaces the earlier removal. `restore: true` puts the background back.",
  apply(items, { id, cutout, color, tolerance, softness, restore }) {
    const index = findItem(items, id);
    const item = items[index];
    if (item.type !== 'image' && item.type !== 'video') {
      throw new Error(
        `${item.name} is a ${item.type}: only images and videos have a background to remove.`,
      );
    }
    const ways = [cutout !== undefined, color !== undefined, Boolean(restore)];
    if (ways.filter(Boolean).length !== 1) {
      throw new Error('Give one of `cutout`, `color` or `restore: true`.');
    }
    if (color === undefined && (tolerance ?? softness) !== undefined) {
      throw new Error('`tolerance` and `softness` go with `color`.');
    }
    const original = String(item.values[ORIGINAL_SRC_KEY] ?? '');
    const keyed = effectIds(item.values).includes(COLOR_KEY);
    let next: EditorItem;
    if (restore) {
      if (!original && !keyed) {
        throw new Error(`${item.name} has its background already.`);
      }
      next = withOriginal(keyed ? withoutEffect(item, COLOR_KEY) : item);
    } else if (cutout !== undefined) {
      if (!cutout.trim()) throw new Error('`cutout` is empty.');
      const base = keyed ? withoutEffect(item, COLOR_KEY) : item;
      next = {
        ...base,
        values: {
          ...base.values,
          src: cutout,
          [ORIGINAL_SRC_KEY]: original || String(item.values.src ?? ''),
        },
      };
    } else {
      const effect = findEffect(COLOR_KEY);
      next = withEffect(
        withOriginal(item),
        effect,
        effectValues(effect, {
          color: color!,
          ...(tolerance === undefined ? {} : { tolerance }),
          ...(softness === undefined ? {} : { softness }),
        }),
      );
    }
    const updated = [...items];
    updated[index] = next;
    return updated;
  },
});

/** The item showing its own file again, when a cutout took its place. */
function withOriginal(item: EditorItem): EditorItem {
  const original = String(item.values[ORIGINAL_SRC_KEY] ?? '');
  if (!original) return item;
  return {
    ...item,
    values: { ...item.values, src: original, [ORIGINAL_SRC_KEY]: '' },
  };
}
