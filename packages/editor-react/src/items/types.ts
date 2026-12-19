import type { ComponentType, SVGProps } from 'react';

/** A value an item stores for one of its fields. */
export type ItemValue = string | number | boolean;
export type ItemValues = Record<string, ItemValue>;

/** One editable property of an item, shown in the inspector. */
export type ItemField = {
  key: string;
  label: string;
  /** The inspector section the field is listed under. */
  group?: string;
  /** Whether the field is listed, given the item's values. Always by default. */
  shown?: (values: ItemValues) => boolean;
} & (
  | { type: 'number'; min?: number; max?: number; step?: number }
  | {
      type: 'text';
      multiline?: boolean;
      /** Shows the text in a monospace font, for code such as HTML or CSS. */
      code?: boolean;
      typescript?: boolean;
      placeholder?: string;
      /**
       * Lets a file be uploaded in place of typing a URL, when the editor can
       * upload: the file types to offer, as an `accept` list like `image/*`.
       */
      upload?: string;
    }
  | { type: 'color' }
  | { type: 'font' }
  | { type: 'boolean' }
  | { type: 'select'; options: { value: string; label: string }[] }
  /** Another item of the same scene, stored by its id. */
  | { type: 'item' }
);

/** The size of an item before its scale, to find where its edge is. */
export interface ItemBounds {
  width: number;
  height: number;
  /** Whether the item is round, so its edge is an ellipse. */
  round?: boolean;
  /** Whether the item is a diamond, with its corners at the middle of each side. */
  diamond?: boolean;
}

/** What an item can look up about the other items of its scene. */
export interface ItemContext {
  /**
   * The values another item has at this frame, and how long it has been
   * showing, in seconds, or `null` if it's hidden.
   */
  item(
    id: string,
  ): { values: ItemValues; type: ItemType; time?: number } | null;
}

/**
 * A kind of item that can be added to a scene, such as a rectangle or a text.
 *
 * @remarks
 * Pass your own list to the editor's `itemTypes` to add item kinds: `node` names
 * a class in the node library the editor is given, and `toProps` turns the
 * stored values into that class's props.
 */
export interface ItemType {
  type: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** The node class to create, by its name in the node library. */
  node: string;
  fields: ItemField[];
  defaults: ItemValues;
  /**
   * Turns the values into the node's props, besides the position, rotation,
   * scale and opacity, which every item has. Returning `null` leaves the item
   * out, for instance while it has no image yet. `time` is how long the item
   * has been showing, in seconds: from the start of its clip, or of its scene
   * when it has no clip.
   */
  toProps?: (
    values: ItemValues,
    time: number,
    context?: ItemContext,
  ) => Record<string, unknown> | null;
  /**
   * A load the item's look waits on, such as a code block's colors, or `null`
   * when there's none. The editor draws the item again once it's done.
   */
  loading?: (values: ItemValues) => Promise<unknown> | null;
  /**
   * The item's size before its scale, so that a connector can stop at its
   * edge. Items without bounds are joined at their center.
   */
  bounds?: (values: ItemValues) => ItemBounds;
  /**
   * Whether the props change with time even without keyframes, as a video's
   * do, so they are set again before every frame.
   */
  timed?: boolean;
  /**
   * The values that give the item a new size, from the values it had and how
   * much wider (`x`) and taller (`y`) it gets. Items without it can't be
   * resized on the canvas.
   */
  resize?: (values: ItemValues, factor: { x: number; y: number }) => ItemValues;
  /** Whether resizing keeps the item's proportions, as a circle's are. */
  keepsProportions?: boolean;
  /**
   * The values after the start of the item's clip moves later by some
   * seconds, so that a video skips ahead instead of starting over.
   */
  trimStart?: (values: ItemValues, seconds: number) => ItemValues;
  /**
   * A note on the timeline, such as a comment, rather than something in the
   * video: it is never drawn, and shows on the Comments track and in the
   * inspector, not on the canvas, in the layers or in exports.
   */
  annotation?: boolean;
  /**
   * A background that covers the whole scene, such as a backdrop: picking it
   * doesn't draw it on top of the items in front of it, which would hide
   * them all.
   */
  background?: boolean;
  sandboxed?: boolean;
}

/** When an item shows, in frames counted from the first frame of its scene. */
export interface ItemClip {
  /** The first frame the item shows on. */
  start: number;
  /** The frame the item stops showing on. */
  end: number;
}

/** How the values move from the keyframe before to this one. */
export type EasingName =
  | 'easeInOutCubic'
  | 'linear'
  | 'easeInCubic'
  | 'easeOutCubic'
  | 'easeInOutSine'
  | 'easeInOutBack'
  | 'easeOutBack'
  | 'easeOutElastic'
  | 'easeOutBounce'
  | 'hold';

/**
 * Values set at one frame of an item's scene. Between two keyframes that set
 * the same field, the field moves from one value to the other.
 */
export interface Keyframe {
  id: string;
  /** The frame, counted from the first frame of the item's scene. */
  frame: number;
  /** The fields this keyframe sets. Fields it leaves out aren't keyed here. */
  values: ItemValues;
  /** How the values move from the keyframe before to this one. */
  easing: EasingName;
}

/** An item the user added to a scene. */
export interface EditorItem {
  id: string;
  type: string;
  name: string;
  /** The name of the scene the item belongs to. */
  scene: string;
  hidden: boolean;
  /** Above or below what the scene's own code adds. */
  layer: 'front' | 'back';
  /**
   * The name of the group the item is in. A group's items are next to each
   * other in their scene's stack, and are picked and moved together.
   */
  group?: string;
  /**
   * The values of the fields that don't move. A field that any keyframe sets
   * takes its value from the keyframes instead.
   */
  values: ItemValues;
  keyframes?: Keyframe[];
  /** When the item shows. Without a clip it shows for its whole scene. */
  clip?: ItemClip;
  /**
   * The item's own code, which runs before every frame the item is drawn in.
   * It gets `node`, `frame` and `time` in the item's scene, and `values`.
   */
  code?: string;
}

/**
 * A node created by the project's own copy of the 2D library. Only the parts
 * the editor uses are typed.
 */
export interface SceneNode {
  readonly key: string;
  parent(): SceneNode | null;
  remove(): unknown;
  dispose(): void;
}

export type NodeConstructor = new (props: Record<string, unknown>) => SceneNode;

/**
 * The node classes items are created with, by name.
 *
 * @remarks
 * They have to come from the same build as the project, so that nodes join the
 * project's scenes: the hosted editor loads them from a second entry of the
 * project bundle.
 */
export type NodeLibrary = Record<
  string,
  NodeConstructor | LazyNodeConstructor | MotionLibrary | undefined
>;

export interface MotionLibrary {
  runtime: {
    playback(fps: number): unknown;
    startPlayback(status: unknown): void;
    endPlayback(status: unknown): void;
    threads(factory: () => Generator): Generator;
  };
  scope: Record<string, unknown>;
  sceneRunner?: string;
}

/**
 * A node class that is loaded the first time an item needs it, for classes
 * that pull in large dependencies, such as `Latex` with MathJax.
 */
export interface LazyNodeConstructor {
  load(): Promise<NodeConstructor>;
}
