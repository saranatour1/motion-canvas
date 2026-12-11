import {findEffect, withEffect} from '../items/effects';
import {findItem} from '../items/find';
import type {EditorItem} from '../items/types';
import {defineAction} from './types';

/** The looks a backdrop can have. */
export const backdropLooks = ['gradient', 'color', 'image'] as const;

export interface StyleRecordingArgs {
  /** The video item to style. */
  id: string;
  /** The size of the scene, 1920 by 1080 when left out. */
  sceneWidth?: number;
  sceneHeight?: number;
  /** The video's width over its height, 16:9 when left out. */
  aspect?: number;
  /** The space left around the video, as a share of the scene, 0.08 by default. */
  padding?: number;
  /** The video's corner radius in pixels, about 1/80 of its width by default. */
  radius?: number;
  /** Whether the video gets a soft drop shadow. True by default. */
  shadow?: boolean;
  /**
   * The backdrop behind it. Its values are those of a `backdrop` item:
   * `look`, `color`, `color2`, `angle`, `src` and `blur`. A backdrop the
   * scene already has is changed rather than added again.
   */
  backdrop?: {
    look?: (typeof backdropLooks)[number];
    color?: string;
    color2?: string;
    angle?: number;
    src?: string;
    blur?: number;
  };
}

/**
 * Makes a video look like a polished product demo: centered with room
 * around it, rounded corners, a soft shadow, on a backdrop that covers the
 * scene.
 */
export const styleRecording = defineAction<StyleRecordingArgs>({
  name: 'recording.style',
  title: 'Style as a screen recording',
  description:
    "Makes a video item look like a polished product demo: centers it with room around it (`padding`, a share of the scene, 0.08 by default), rounds its corners (`radius`), gives it a soft drop shadow (`shadow`, true by default), and puts a `backdrop` item behind it that covers the scene, with a gradient, a color or a picture (`backdrop`: {look, color, color2, angle, src, blur}). A backdrop the scene already has is changed instead of adding another. Pass the video's `aspect` (width / height) when it isn't 16:9, and the scene size when it isn't 1920 x 1080. Zoom into the recording after with the video's own fields.",
  apply(items, args, context) {
    const index = findItem(items, args.id);
    const video = items[index];
    if (video.type !== 'video') {
      throw new Error(`${video.name} is not a video item.`);
    }
    const sceneWidth = positive(args.sceneWidth, 1920);
    const sceneHeight = positive(args.sceneHeight, 1080);
    const aspect = positive(args.aspect, 16 / 9);
    const padding = Math.min(Math.max(args.padding ?? 0.08, 0), 0.45);
    const width = Math.round(
      Math.min(
        sceneWidth * (1 - 2 * padding),
        sceneHeight * (1 - 2 * padding) * aspect,
      ),
    );
    const radius = Math.max(0, args.radius ?? Math.round(width / 80));

    let styled: EditorItem = {
      ...video,
      values: {
        ...video.values,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        width,
        radius,
      },
    };
    if (args.shadow !== false) {
      styled = withEffect(styled, findEffect('dropShadow'), {
        'fx.dropShadow.color': '#0f172a59',
        'fx.dropShadow.blur': Math.round(width / 24),
        'fx.dropShadow.x': 0,
        'fx.dropShadow.y': Math.round(width / 64),
      });
    }

    const next = [...items];
    next[index] = styled;

    const backdropValues = Object.fromEntries(
      Object.entries(args.backdrop ?? {}).filter(
        ([, value]) => value !== undefined,
      ),
    ) as Record<string, string | number>;
    const existing = next.findIndex(
      item => item.scene === video.scene && item.type === 'backdrop',
    );
    if (existing !== -1) {
      next[existing] = {
        ...next[existing],
        hidden: false,
        values: {...next[existing].values, ...backdropValues},
      };
      return next;
    }

    // Behind everything else of the scene: first of its items, and behind
    // what the scene's own code draws.
    const label = context.label?.('backdrop') ?? 'Backdrop';
    const backdrop: EditorItem = {
      id: context.newId(),
      type: 'backdrop',
      name: label,
      scene: video.scene,
      hidden: false,
      layer: 'back',
      values: backdropValues,
    };
    const first = next.findIndex(item => item.scene === video.scene);
    next.splice(first === -1 ? next.length : first, 0, backdrop);
    return next;
  },
});

function positive(value: number | undefined, fallback: number) {
  return value !== undefined && Number.isFinite(value) && value > 0
    ? value
    : fallback;
}
