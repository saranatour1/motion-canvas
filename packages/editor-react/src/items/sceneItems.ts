import type { Scene } from '@saranatour1/core';
import {
  SceneRenderEvent,
  findVideoElement,
  videoElement,
} from '@saranatour1/core';
import { subscribeFonts } from '../fonts/fontStore';
import { clipStart, showsAt } from './clips';
import { mediaOwners } from './takes';
import { setCodeLoaders } from './codeHighlight';
import { codeLoaders } from './codeLoaders';
import {
  compileItemCode,
  errorMessage,
  hasCode,
  keepCodeErrors,
  setCodeError,
} from './itemCode';
import { ItemMotion, isMotionCode, motionOf } from './itemMotion';
import { knowCodeElements } from './codeShapes';
import { type CodeFrame, SceneRunner } from './sceneRunner';
import { effectProps, effectsMove, hasEffects } from './effects';
import { hasKeyframes, valuesAt } from './keyframes';
import type { ItemBox } from './resize';
import type {
  EditorItem,
  ItemContext,
  ItemType,
  ItemValues,
  NodeConstructor,
  NodeLibrary,
  SceneNode,
} from './types';

// Code blocks load their colors with these, which the server never needs.
setCodeLoaders(codeLoaders);

const KEY_PREFIX = 'editor-item:';

/** How far ahead of the playhead, in seconds, items get their nodes. */
export const NODES_AHEAD = 2;

/** The node key of an item, which finds it again on the canvas. */
export function itemKey(id: string) {
  return `${KEY_PREFIX}${id}`;
}

export function mediaKey(items: readonly EditorItem[], id: string) {
  return itemKey(mediaOwners(items).get(id) ?? id);
}

/**
 * What the items need from a player or a renderer: its scenes, its frame rate
 * and a way to draw the frame again.
 */
interface SceneHost {
  readonly playback: {
    readonly onScenesRecalculated: {
      subscribe(handler: (scenes: Scene[]) => void): () => void;
    };
    readonly currentScene: Scene | null;
  };
  readonly status: { framesToSeconds(frames: number): number };
  requestRender(): void;
}

/**
 * The parts of a 2D scene the editor uses. Scenes come from the project's own
 * build, so they are checked by shape instead of by class.
 */
interface EditableScene {
  readonly name: string;
  readonly firstFrame: number;
  readonly playback: { readonly frame: number };
  readonly onReset: { subscribe(handler: () => void): () => void };
  readonly onRenderLifecycle: {
    subscribe(
      handler: (event: [SceneRenderEvent, CanvasRenderingContext2D]) => void,
    ): () => void;
  };
  getView(): { add(node: SceneNode): unknown; localToParent?(): DOMMatrix };
  /** The scene's size, and its size in pixels of the canvas. */
  getSize?(): { x: number; y: number };
  getRealSize?(): { x: number; y: number };
  getNode(key: unknown): SceneNode | null;
  inspectPosition(x: number, y: number): unknown;
  drawOverlay(
    element: unknown,
    matrix: DOMMatrix,
    context: CanvasRenderingContext2D,
  ): void;
  transformMousePosition(x: number, y: number): { x: number; y: number } | null;
  /** Runs the callback with this scene as the current one. */
  execute<T>(callback: () => T): T;
}

function asEditableScene(scene: Scene | null): EditableScene | null {
  const candidate = scene as unknown as Partial<EditableScene> | null;
  if (
    candidate &&
    typeof candidate.getView === 'function' &&
    typeof candidate.getNode === 'function' &&
    typeof candidate.inspectPosition === 'function' &&
    typeof candidate.execute === 'function' &&
    typeof candidate.onRenderLifecycle?.subscribe === 'function'
  ) {
    return candidate as EditableScene;
  }
  return null;
}

/** The frame a scene is on, counted from its own first frame. */
function sceneFrame(scene: EditableScene) {
  return Math.max(0, scene.playback.frame - scene.firstFrame);
}

/** The parts of a node that tell where it draws, for its outline. */
interface OutlinedNode {
  cacheBBox(): {
    transformCorners(matrix: DOMMatrix): { x: number; y: number }[];
  };
  localToWorld(): DOMMatrix;
}

function isOutlined(node: unknown): node is OutlinedNode {
  const candidate = node as Partial<Record<keyof OutlinedNode, unknown>> | null;
  return (
    !!candidate &&
    typeof candidate.cacheBBox === 'function' &&
    typeof candidate.localToWorld === 'function'
  );
}

/** A node that can be drawn onto another canvas. */
interface DrawableNode extends OutlinedNode {
  parent(): unknown;
  render(context: CanvasRenderingContext2D): void;
}

function isDrawable(node: unknown): node is DrawableNode {
  const candidate = node as Partial<Record<keyof DrawableNode, unknown>> | null;
  return (
    isOutlined(node) &&
    typeof candidate?.render === 'function' &&
    typeof candidate?.parent === 'function'
  );
}

interface SandboxedNode {
  picture(value: ImageBitmap | null): unknown;
  hold(promise: Promise<unknown>): unknown;
}

function isSandboxed(node: unknown): node is SandboxedNode {
  const candidate = node as Partial<
    Record<keyof SandboxedNode, unknown>
  > | null;
  return (
    typeof candidate?.picture === 'function' &&
    typeof candidate?.hold === 'function'
  );
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where a node draws on the canvas, as a box lined up with its edges. */
function boundsOf(node: OutlinedNode): Bounds | null {
  const corners = node.cacheBBox().transformCorners(node.localToWorld());
  if (corners.length === 0) return null;
  const xs = corners.map(corner => corner.x);
  const ys = corners.map(corner => corner.y);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

function overlaps(a: Bounds, b: Bounds) {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

type LoadState = 'loading' | 'loaded' | 'failed';

/** The parts of a node that tell its size and where it is. */
interface SizedNode {
  width(): number;
  height(): number;
  localToWorld(): DOMMatrix;
  localToParent(): DOMMatrix;
}

function isSized(node: unknown): node is SizedNode {
  const candidate = node as Partial<Record<keyof SizedNode, unknown>> | null;
  return (
    !!candidate &&
    typeof candidate.width === 'function' &&
    typeof candidate.height === 'function' &&
    typeof candidate.localToWorld === 'function' &&
    typeof candidate.localToParent === 'function'
  );
}

/** An item's node in a scene, with the props it was last given. */
interface PlacedItem {
  item: EditorItem;
  type: ItemType;
  node: SceneNode;
  applied: Map<string, string>;
}

/**
 * Adds the user's items to the scenes they belong to, as nodes of the
 * project's own 2D library, and moves the items that have keyframes.
 *
 * @remarks
 * A scene rebuilds its view whenever it resets, for instance when seeking
 * backwards, so the items are added again after every reset. They are drawn
 * with the scene, under or over what the scene's code adds depending on their
 * layer. Just before a scene draws a frame, every item with keyframes gets
 * the values it has at that frame, so items move during playback and in
 * renders alike.
 */
export class SceneItems {
  private items: EditorItem[] = [];
  private readonly placed = new Map<EditableScene, PlacedItem[]>();
  private readonly sources = new Map<string, LoadState>();
  private readonly fonts = new Map<string, LoadState>();
  private readonly classes = new Map<string, NodeConstructor | LoadState>();
  private readonly unsubscribers: (() => void)[] = [];
  private readonly nearNow = new Map<EditableScene, string>();
  private readonly shownFrame = new Map<EditableScene, number>();
  private frameRequest: number | null = null;
  private disposed = false;
  private allItems = false;
  private readonly motion: ItemMotion | null;
  private readonly runner: SceneRunner | null;

  public constructor(
    private readonly player: SceneHost,
    private readonly library: NodeLibrary,
    private types: Map<string, ItemType>,
  ) {
    const motion = motionOf(library);
    this.motion = motion && new ItemMotion(motion);
    this.runner = motion?.sceneRunner
      ? new SceneRunner(
          motion.sceneRunner,
          () => this.player.requestRender(),
          setCodeError,
        )
      : null;
    this.unsubscribers.push(
      player.playback.onScenesRecalculated.subscribe(scenes => {
        this.watchScenes(scenes);
      }),
      // A font added or removed can change how every text looks.
      subscribeFonts(() => {
        this.fonts.clear();
        this.scheduleUpdate();
      }),
    );
  }

  /** Replaces the items and redraws the current frame. */
  public setItems(items: EditorItem[], types?: Map<string, ItemType>) {
    this.items = items;
    if (types) this.types = types;
    const sandboxed = new Set(
      items
        .filter(item => this.types.get(item.type)?.sandboxed)
        .map(item => item.id),
    );
    const coded = new Set(
      items.filter(item => hasCode(item.code)).map(item => item.id),
    );
    keepCodeErrors(new Set([...coded, ...sandboxed]));
    this.motion?.keep(coded);
    this.runner?.keep(sandboxed);
    this.scheduleUpdate();
  }

  /** The id of the topmost item at a point on the canvas, in its pixels. */
  public itemAt(x: number, y: number): string | null {
    const scene = this.currentScene();
    if (!scene) return null;
    const key = scene.inspectPosition(x, y);
    let node = scene.getNode(key);
    while (node && !node.key.startsWith(KEY_PREFIX)) {
      node = node.parent();
    }
    if (!node) return null;
    const id = node.key.slice(KEY_PREFIX.length);
    // An item outside its clip is still there, but can't be seen.
    return this.showsNow(scene, id) ? id : null;
  }

  /** The size of an item and where it is, or `null` if it isn't shown. */
  public itemBox(id: string): ItemBox | null {
    const scene = this.currentScene();
    if (!scene || !this.showsNow(scene, id)) return null;
    const node = scene.getNode(itemKey(id));
    if (!isSized(node)) return null;
    try {
      return scene.execute(() => ({
        width: node.width(),
        height: node.height(),
        toCanvas: node.localToWorld(),
        toScene: node.localToParent(),
      }));
    } catch {
      return null;
    }
  }

  public codeFrame(
    id: string,
  ): { frame: CodeFrame; toCanvas: DOMMatrix } | null {
    const frame = this.runner?.shown(id);
    const scene = this.currentScene();
    if (!frame || !scene || !this.showsNow(scene, id)) return null;
    const node = scene.getNode(itemKey(id));
    if (!isSized(node)) return null;
    try {
      const toCanvas = scene.execute(() =>
        node.localToWorld().translate(-node.width() / 2, -node.height() / 2),
      );
      return { frame, toCanvas };
    } catch {
      return null;
    }
  }

  public hurryCode(id: string) {
    this.runner?.hurry(id);
  }

  /** Converts a point on the canvas, in its pixels, to scene coordinates. */
  public toScene(x: number, y: number): { x: number; y: number } | null {
    return this.currentScene()?.transformMousePosition(x, y) ?? null;
  }

  /** Converts a point in scene coordinates to the canvas, in its pixels. */
  public toCanvas(x: number, y: number): { x: number; y: number } | null {
    const view = this.currentScene()?.getView();
    const matrix = view?.localToParent?.();
    if (!matrix) return null;
    return {
      x: matrix.a * x + matrix.c * y + matrix.e,
      y: matrix.b * x + matrix.d * y + matrix.f,
    };
  }

  /**
   * Draws the outline of an item onto a canvas the size of the stage, so it
   * can be seen at any zoom and on any background.
   *
   * @param ratio - Canvas pixels per CSS pixel, so lines keep their width.
   * @param label - A name to show above the outline.
   * @param faint - Draws a lighter outline, as for an item under the pointer.
   */
  public corners(id: string): { x: number; y: number }[] | null {
    const scene = this.currentScene();
    const node = scene?.getNode(itemKey(id));
    if (!scene || !isOutlined(node) || !this.showsNow(scene, id)) return null;
    try {
      const corners = scene.execute(() =>
        node.cacheBBox().transformCorners(node.localToWorld()),
      );
      return corners.length < 4 ? null : corners;
    } catch {
      return null;
    }
  }

  public drawSelection(
    context: CanvasRenderingContext2D,
    id: string,
    {
      ratio = 1,
      color = '#3b82f6',
      label,
      faint = false,
    }: { ratio?: number; color?: string; label?: string; faint?: boolean } = {},
  ) {
    const corners = this.corners(id);
    if (!corners) return;

    context.save();
    context.lineJoin = 'round';
    const outline = () => {
      context.beginPath();
      context.moveTo(corners[0].x, corners[0].y);
      for (const corner of corners.slice(1)) {
        context.lineTo(corner.x, corner.y);
      }
      context.closePath();
    };
    // A dark halo under the colored line keeps it visible on light and dark
    // items alike.
    outline();
    context.strokeStyle = 'rgb(0 0 0 / 45%)';
    context.lineWidth = (faint ? 3 : 4) * ratio;
    context.globalAlpha = faint ? 0.6 : 1;
    context.stroke();
    if (!faint) {
      context.fillStyle = color;
      context.globalAlpha = 0.08;
      context.fill();
    }
    context.globalAlpha = faint ? 0.8 : 1;
    context.strokeStyle = color;
    context.lineWidth = (faint ? 1.5 : 2) * ratio;
    if (faint) context.setLineDash([5 * ratio, 3 * ratio]);
    context.stroke();
    context.setLineDash([]);

    if (label) {
      // A faint outline names its item below it, so its name doesn't cover
      // the name of a selected item above.
      const below = faint;
      const anchor = corners.reduce((best, corner) => {
        const further = below ? corner.y > best.y : corner.y < best.y;
        return further || (corner.y === best.y && corner.x < best.x)
          ? corner
          : best;
      });
      const size = 11 * ratio;
      const padX = 6 * ratio;
      const height = size + 8 * ratio;
      context.globalAlpha = 1;
      context.font = `500 ${size}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      const width = context.measureText(label).width + padX * 2;
      const x = Math.min(
        Math.max(anchor.x, 0),
        Math.max(context.canvas.width - width, 0),
      );
      const y = below
        ? Math.min(anchor.y + 4 * ratio, context.canvas.height - height)
        : Math.max(anchor.y - height - 4 * ratio, 0);
      context.fillStyle = color;
      context.beginPath();
      context.roundRect(x, y, width, height, 4 * ratio);
      context.fill();
      context.fillStyle = '#ffffff';
      context.textBaseline = 'middle';
      context.fillText(label, x + padX, y + height / 2);
    }
    context.restore();
  }

  public placeholderBox(
    id: string,
    values: ItemValues,
    size: { width: number; height: number },
  ) {
    const scene = this.currentScene();
    if (!scene || !this.showsNow(scene, id)) return null;
    const x = Number(values.x ?? 0);
    const y = Number(values.y ?? 0);
    const center = this.toCanvas(x, y);
    const unit = this.toCanvas(x + 1, y);
    if (!center || !unit) return null;
    const zoom =
      Math.hypot(unit.x - center.x, unit.y - center.y) *
      Number(values.scale ?? 1);
    return {
      center,
      width: size.width * zoom,
      height: size.height * zoom,
      angle: (Number(values.rotation ?? 0) * Math.PI) / 180,
    };
  }

  public drawPlaceholder(
    context: CanvasRenderingContext2D,
    id: string,
    values: ItemValues,
    size: { width: number; height: number },
    { ratio = 1, label }: { ratio?: number; label: string },
  ) {
    const box = this.placeholderBox(id, values, size);
    if (!box) return;
    const { center, width, height, angle } = box;
    context.save();
    context.translate(center.x, center.y);
    context.rotate(angle);
    context.fillStyle = 'rgb(127 127 127 / 18%)';
    context.fillRect(-width / 2, -height / 2, width, height);
    context.setLineDash([8 * ratio, 6 * ratio]);
    context.lineWidth = 2 * ratio;
    context.strokeStyle = 'rgb(160 160 160 / 90%)';
    context.strokeRect(-width / 2, -height / 2, width, height);
    context.fillStyle = 'rgb(200 200 200)';
    context.font = `500 ${13 * ratio}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText(label, 0, 0, width - 16 * ratio);
    context.restore();
  }

  /**
   * Draws an item again on top of everything, onto a canvas the size of the
   * stage, when other items or the scene cover it, so a picked item can be
   * seen even behind a full-frame video. An item nothing covers is left
   * alone, since drawing it twice would darken it where it's see-through.
   */
  public drawOnTop(context: CanvasRenderingContext2D, id: string) {
    const scene = this.currentScene();
    if (!scene || !this.showsNow(scene, id)) return;
    const placed = this.placed.get(scene) ?? [];
    const index = placed.findIndex(entry => entry.item.id === id);
    const entry = placed[index];
    if (!entry || !isDrawable(entry.node)) return;
    if (this.types.get(entry.item.type)?.background) return;
    const node = entry.node;
    try {
      scene.execute(() => {
        const box = boundsOf(node);
        if (!box) return;
        // Items in front of the scene stack in their order, so only the
        // later ones can cover this one. An item behind the scene may be
        // covered by the scene's own drawing, which can't be checked.
        const covered =
          entry.item.layer === 'back' ||
          placed.slice(index + 1).some(other => {
            if (other.item.layer === 'back') return false;
            if (!this.showsNow(scene, other.item.id)) return false;
            const otherBox = isOutlined(other.node)
              ? boundsOf(other.node)
              : null;
            return otherBox !== null && overlaps(box, otherBox);
          });
        if (!covered) return;
        context.save();
        const parent = node.parent();
        const matrix = isOutlined(parent)
          ? parent.localToWorld()
          : new DOMMatrix();
        context.setTransform(matrix);
        node.render(context);
        context.restore();
      });
    } catch {
      // A node that can't be drawn outside its scene's render is left out.
    }
  }

  /** Whether an item shows at the frame its scene is on. */
  private showsNow(scene: EditableScene, id: string) {
    const item = this.items.find(other => other.id === id);
    return !item || showsAt(item, sceneFrame(scene));
  }

  /**
   * Loads the images, videos, fonts and node classes of every item, in every
   * scene, so that a render draws each item from the first frame it shows on.
   * Resolves once nothing is loading any more, or after `timeout` ms.
   */
  public async preload(timeout = 60_000) {
    this.allItems = true;
    const noOthers: ItemContext = { item: () => null };
    for (const item of this.items) {
      const type = this.types.get(item.type);
      if (item.hidden || !type || type.annotation) continue;
      this.nodeClass(type.node);
      const frames = new Set([
        clipStart(item),
        ...(item.keyframes ?? []).map(keyframe => keyframe.frame),
      ]);
      for (const frame of frames) {
        try {
          this.nodeProps(
            item,
            type,
            valuesAt(item, type, frame),
            frame,
            noOthers,
            1,
          );
        } catch {
          // An item that can't be worked out here is left to the render.
        }
      }
    }
    const loading = () =>
      [
        ...this.sources.values(),
        ...this.fonts.values(),
        ...this.classes.values(),
      ].includes('loading');
    const until = performance.now() + timeout;
    while (loading() && performance.now() < until && !this.disposed) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  public dispose() {
    this.disposed = true;
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    this.runner?.dispose();
    for (const placed of this.placed.values()) this.removeNodes(placed);
    this.placed.clear();
    this.player.requestRender();
  }

  private currentScene() {
    return asEditableScene(this.player.playback.currentScene);
  }

  private watchScenes(scenes: Scene[]) {
    for (const scene of scenes) {
      const editable = asEditableScene(scene);
      if (!editable || this.placed.has(editable)) continue;
      this.placed.set(editable, []);
      // The scene disposes of its nodes when it resets, so the old ones are
      // only forgotten here.
      this.unsubscribers.push(
        editable.onReset.subscribe(() => this.apply(editable, false)),
        editable.onRenderLifecycle.subscribe(([event]) => {
          if (event !== SceneRenderEvent.BeforeRender) return;
          this.shownFrame.set(editable, sceneFrame(editable));
          if (this.nearNow.get(editable) !== this.nearKey(editable)) {
            this.scheduleUpdate();
          }
          this.animate(editable);
        }),
      );
    }
    this.scheduleUpdate();
  }

  private scheduleUpdate() {
    if (this.frameRequest !== null || this.disposed) return;
    this.frameRequest = requestAnimationFrame(() => {
      this.frameRequest = null;
      const scene = this.currentScene();
      if (scene) this.apply(scene, true);
      this.player.requestRender();
    });
  }

  private apply(scene: EditableScene, removeOld: boolean) {
    const previous = new Map(
      removeOld
        ? (this.placed.get(scene) ?? []).map(entry => [entry.item.id, entry])
        : [],
    );

    const view = scene.getView();
    const created: PlacedItem[] = [];
    const near = this.nearFilter(scene);
    this.nearNow.set(scene, this.nearKey(scene));
    this.sceneItems(scene).forEach((item, index) => {
      if (!near(item)) return;
      const old = previous.get(item.id);
      previous.delete(item.id);
      if (old && this.update(scene, old, item, index)) {
        created.push(old);
        return;
      }
      if (old) this.removeNodes([old]);
      const placed = this.createNode(scene, item, index);
      if (!placed) return;
      try {
        view.add(placed.node);
        created.push(placed);
      } catch (error) {
        console.warn(`Could not add "${item.name}" to the scene.`, error);
      }
    });
    this.removeNodes([...previous.values()]);
    this.placed.set(scene, created);
  }

  private sceneItems(scene: EditableScene) {
    return this.items.filter(
      item =>
        item.scene === scene.name &&
        !item.hidden &&
        !this.types.get(item.type)?.annotation,
    );
  }

  /**
   * Which items get nodes: those that show from the scene's frame to a little
   * ahead of it, so a long project builds only what is near the playhead.
   * The frame is the one last drawn, because the player runs through every
   * frame while it works out the scenes' lengths. Renders build every item,
   * as they draw each frame in turn.
   */
  private nearFilter(scene: EditableScene) {
    if (this.allItems) return () => true;
    const frame = this.shownFrame.get(scene);
    if (frame === undefined) return (item: EditorItem) => !item.clip;
    const ahead =
      frame + Math.ceil(NODES_AHEAD / this.player.status.framesToSeconds(1));
    return (item: EditorItem) =>
      !item.clip || (item.clip.end > frame && item.clip.start <= ahead);
  }

  private nearKey(scene: EditableScene) {
    const near = this.nearFilter(scene);
    return this.sceneItems(scene)
      .filter(near)
      .map(item => item.id)
      .join('\n');
  }

  private update(
    scene: EditableScene,
    entry: PlacedItem,
    item: EditorItem,
    index: number,
  ) {
    const type = this.types.get(item.type);
    if (type !== entry.type) return false;
    const zIndex = zIndexOf(item, index);
    if (item === entry.item && entry.applied.get('zIndex') === `${zIndex}`) {
      return true;
    }
    const frame = sceneFrame(scene);
    const props = this.nodeProps(
      item,
      type,
      valuesAt(item, type, frame),
      frame,
      this.context(scene, frame),
      resolutionScale(scene),
      entry.applied.has('shaders'),
    );
    if (!props) return false;
    if (!showsAt(item, frame)) props.opacity = 0;
    const names = Object.keys(props);
    if (
      names.length !== entry.applied.size - 1 ||
      names.some(name => !entry.applied.has(name)) ||
      names.some(
        name =>
          entry.applied.get(name) !== JSON.stringify(props[name]) &&
          !propSetter(entry.node, name).setter,
      )
    ) {
      return false;
    }
    entry.item = item;
    scene.execute(() => this.setProps(entry, { ...props, zIndex }, false));
    return true;
  }

  /**
   * Gives the items that have keyframes their values at the scene's frame,
   * and the items that change with time, such as videos, their props there,
   * then runs the code of the items that have some.
   */
  private animate(scene: EditableScene) {
    const placed = this.placed.get(scene);
    if (!placed) return;
    const frame = sceneFrame(scene);
    const context = this.context(scene, frame);
    const resolution = resolutionScale(scene);
    for (const entry of placed) {
      const { item } = entry;
      const code = hasCode(item.code) ? item.code : null;
      if (
        !code &&
        !item.clip &&
        !hasKeyframes(item) &&
        !entry.type.timed &&
        !effectsMove(item.values)
      ) {
        continue;
      }
      // Outside its clip, the item is there but can't be seen.
      if (!showsAt(item, frame)) {
        this.setProps(entry, { opacity: 0 }, false);
        continue;
      }
      const values = valuesAt(item, entry.type, frame);
      const props = this.nodeProps(
        item,
        entry.type,
        values,
        frame,
        context,
        resolution,
        entry.applied.has('shaders'),
      );
      const moving = code !== null && isMotionCode(code);
      const local = Math.max(0, frame - clipStart(item));
      const continuing =
        moving &&
        !!this.motion?.continues(item.id, code, entry.node, item.values, local);
      if (moving && !continuing) this.motion?.rewind(item.id);
      // Code may have changed any prop on the frame before, so every prop is
      // set again before it runs.
      if (props) this.setProps(entry, props, code !== null && !continuing);
      if (entry.type.sandboxed) this.drawSandboxed(scene, entry, values, local);
      if (moving) this.playMotion(scene, entry, code, local);
      else if (code) this.runCode(entry, code, frame, values);
    }
  }

  private setProps(
    entry: PlacedItem,
    props: Record<string, unknown>,
    always: boolean,
  ) {
    for (const [name, value] of Object.entries(props)) {
      const serialized = JSON.stringify(value);
      if (!always && entry.applied.get(name) === serialized) continue;
      const { owner, setter } = propSetter(entry.node, name);
      if (!setter) continue;
      try {
        setter.call(owner, value);
        entry.applied.set(name, serialized);
      } catch (error) {
        console.warn(`Could not set "${name}" of "${entry.item.name}".`, error);
      }
    }
  }

  /**
   * Runs an item's code. An error is kept for the inspector to show, and
   * doesn't stop the scene from drawing.
   */
  private runCode(
    entry: PlacedItem,
    code: string,
    frame: number,
    values: ItemValues,
  ) {
    const { run, error } = compileItemCode(entry.item.id, code);
    if (!run) {
      setCodeError(entry.item.id, error);
      return;
    }
    const time = this.player.status.framesToSeconds(frame);
    try {
      run(entry.node, frame, time, { ...values });
      setCodeError(entry.item.id, null);
    } catch (thrown) {
      setCodeError(entry.item.id, errorMessage(thrown));
    }
  }

  private drawSandboxed(
    scene: EditableScene,
    entry: PlacedItem,
    values: ItemValues,
    frame: number,
  ) {
    const { id } = entry.item;
    if (!isSandboxed(entry.node)) return;
    if (!this.runner) {
      setCodeError(id, 'Scene code needs the sandboxed runner.');
      return;
    }
    const size = scene.getSize?.();
    if (!size) return;
    const { picture, pending } = this.runner.picture(id, {
      source: String(values.source ?? ''),
      width: size.x,
      height: size.y,
      scale: resolutionScale(scene),
      fps: 1 / this.player.status.framesToSeconds(1),
      frame,
    });
    entry.node.picture(picture);
    if (pending) entry.node.hold(pending);
    const shown = this.runner.shown(id);
    if (shown) {
      knowCodeElements(id, shown.source, shown.elements, shown.scenes);
    }
  }

  private playMotion(
    scene: EditableScene,
    entry: PlacedItem,
    code: string,
    frame: number,
  ) {
    const { id, values } = entry.item;
    if (!this.motion) {
      setCodeError(
        id,
        'Code with yield needs the motion runtime in the node library.',
      );
      return;
    }
    const motion = this.motion;
    const fps = 1 / this.player.status.framesToSeconds(1);
    const error = scene.execute(() =>
      motion.play(id, code, entry.node, values, frame, fps),
    );
    setCodeError(id, error);
  }

  /**
   * The props of an item's node for some values at a frame of its scene, or
   * `null` when the item can't be shown, for instance while its image loads.
   */
  private nodeProps(
    item: EditorItem,
    type: ItemType,
    values: ItemValues,
    frame: number,
    context: ItemContext,
    resolution: number,
    hadEffects = false,
  ): Record<string, unknown> | null {
    // Time counts from when the item starts showing.
    const time = this.player.status.framesToSeconds(
      Math.max(0, frame - clipStart(item)),
    );
    const loading = type.loading?.(values);
    if (loading) loading.then(() => this.scheduleUpdate());
    const props = type.toProps ? type.toProps(values, time, context) : values;
    if (!props) return null;
    const media = type.node === 'Video' ? mediaKey(this.items, item.id) : null;
    if (
      typeof props.src === 'string' &&
      !this.sourceReady(
        props.src,
        media,
        typeof props.time === 'number' ? props.time : 0,
      )
    ) {
      return null;
    }
    if (
      typeof props.fontFamily === 'string' &&
      !this.fontReady(props.fontFamily, props.fontWeight)
    ) {
      return null;
    }
    // An item type can place its node itself, as a connector does, by
    // returning these props.
    const placed: Record<string, unknown> = {
      x: Number(values.x ?? 0),
      y: Number(values.y ?? 0),
      rotation: Number(values.rotation ?? 0),
      scale: Number(values.scale ?? 1),
      opacity: Number(values.opacity ?? 1),
      ...props,
      ...(media ? { media } : {}),
    };
    // Effects size themselves in the item's pixels, which the canvas draws
    // bigger at a higher resolution or scale. An item whose effects were
    // taken off gets the props that undo them.
    if (hasEffects(values) || hadEffects) {
      const scale = Math.abs(Number(placed.scale) || 1) * resolution;
      Object.assign(placed, effectProps(values, time, scale));
    }
    return placed;
  }

  /** Looks up the other items of a scene at a frame, for connectors. */
  private context(scene: EditableScene, frame: number): ItemContext {
    const found = new Map<string, ReturnType<ItemContext['item']>>();
    return {
      item: id => {
        if (found.has(id)) return found.get(id) ?? null;
        const item = this.items.find(
          other =>
            other.id === id &&
            other.scene === scene.name &&
            !other.hidden &&
            showsAt(other, frame),
        );
        const type = item && this.types.get(item.type);
        const result =
          item && type
            ? {
                values: valuesAt(item, type, frame),
                type,
                time: this.player.status.framesToSeconds(
                  Math.max(0, frame - clipStart(item)),
                ),
              }
            : null;
        found.set(id, result);
        return result;
      },
    };
  }

  private createNode(
    scene: EditableScene,
    item: EditorItem,
    index: number,
  ): PlacedItem | null {
    const type = this.types.get(item.type);
    const NodeClass = type && this.nodeClass(type.node);
    if (!type || !NodeClass) return null;

    const frame = sceneFrame(scene);
    const props = this.nodeProps(
      item,
      type,
      valuesAt(item, type, frame),
      frame,
      this.context(scene, frame),
      resolutionScale(scene),
    );
    if (!props) return null;
    if (!showsAt(item, frame)) props.opacity = 0;

    // Props such as `filters.blur` set a part of a prop, so they are set
    // once the node is made.
    const given = Object.fromEntries(
      Object.entries(props).filter(([name]) => !name.includes('.')),
    );
    try {
      const node = scene.execute(
        () =>
          new NodeClass({
            ...given,
            key: itemKey(item.id),
            zIndex: zIndexOf(item, index),
          }),
      );
      const placed: PlacedItem = {
        item,
        type,
        node,
        applied: new Map([['zIndex', `${zIndexOf(item, index)}`]]),
      };
      for (const [name, value] of Object.entries(given)) {
        placed.applied.set(name, JSON.stringify(value));
      }
      const parts = Object.fromEntries(
        Object.entries(props).filter(([name]) => name.includes('.')),
      );
      scene.execute(() => this.setProps(placed, parts, true));
      return placed;
    } catch (error) {
      console.warn(`Could not create "${item.name}".`, error);
      return null;
    }
  }

  /**
   * The node class with a name in the library. A class that the library loads
   * on demand is loaded the first time an item needs it, and the items are
   * added again once it has arrived.
   */
  private nodeClass(name: string): NodeConstructor | null {
    const entry = this.library[name];
    if (typeof entry === 'function') return entry;
    if (!entry || !('load' in entry)) return null;

    const state = this.classes.get(name);
    if (typeof state === 'function') return state;
    if (state) return null;

    this.classes.set(name, 'loading');
    entry.load().then(
      loaded => {
        this.classes.set(name, loaded);
        this.scheduleUpdate();
      },
      error => {
        this.classes.set(name, 'failed');
        console.warn(`Could not load the ${name} node.`, error);
      },
    );
    return null;
  }

  /**
   * Loads an image or a video before its node is made, because a node whose
   * source fails to load stops the whole scene from rendering. A video loads
   * in the element its node will play, given the node's key, so the file is
   * downloaded once and the node can play it at once.
   */
  private sourceReady(
    src: string,
    videoKey: string | null,
    videoTime = 0,
  ): boolean {
    const video = videoKey !== null;
    const key = video ? `video:${videoKey}/${src}` : src;
    const state = this.sources.get(key);
    if (state) return state === 'loaded';

    this.sources.set(key, 'loading');
    const loaded = () => {
      this.sources.set(key, 'loaded');
      this.scheduleUpdate();
    };
    const kind = video ? 'video' : 'image';
    const failed = () => {
      this.sources.set(key, 'failed');
      console.warn(`Could not load the ${kind} at ${src}.`);
    };
    if (videoKey !== null) {
      const made = findVideoElement(videoKey, src);
      const element = made ?? videoElement(videoKey, src, videoTime);
      // Silent until the editor's sound sets its volume, so a player that
      // doesn't, such as one in another view, plays the picture only.
      if (!made) element.volume = 0;
      if (element.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
        this.sources.set(key, 'loaded');
        return true;
      }
      if (element.error) {
        failed();
        return false;
      }
      element.addEventListener('canplay', loaded, { once: true });
      element.addEventListener('error', failed, { once: true });
    } else {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.addEventListener('load', loaded);
      image.addEventListener('error', failed);
      image.src = src;
    }
    return false;
  }

  /**
   * Loads a text's font before its node is made, because text measured with
   * a fallback font keeps the wrong size once the font arrives, in the editor
   * and in renders alike. A font that fails to load falls back as CSS does.
   */
  private fontReady(family: string, weight: unknown): boolean {
    const weightValue = typeof weight === 'number' ? weight : 400;
    const font = `${weightValue} 16px ${family}`;
    const state = this.fonts.get(font);
    if (state) return state !== 'loading';
    try {
      if (document.fonts.check(font)) return true;
    } catch {
      // Not a font the browser understands, so the text uses its fallback.
      return true;
    }

    this.fonts.set(font, 'loading');
    document.fonts.load(font).then(
      () => {
        this.fonts.set(font, 'loaded');
        this.scheduleUpdate();
      },
      () => {
        this.fonts.set(font, 'failed');
        this.scheduleUpdate();
      },
    );
    return false;
  }

  private removeNodes(placed: PlacedItem[]) {
    for (const { node } of placed) {
      try {
        node.remove();
        node.dispose();
      } catch {
        // The scene already disposed of the node.
      }
    }
  }
}

function zIndexOf(item: EditorItem, index: number) {
  return (item.layer === 'back' ? -1000 : 1000) + index;
}

/** Pixels of the canvas per pixel of the scene. */
function resolutionScale(scene: EditableScene) {
  const size = scene.getSize?.().x;
  const real = scene.getRealSize?.().x;
  return size && real ? real / size : 1;
}

/**
 * The function that sets a prop of a node, and what to call it on. A name
 * with dots, such as `filters.blur`, sets a part of a prop.
 */
function propSetter(node: SceneNode, name: string) {
  let owner: unknown = node;
  let setter: unknown = node;
  for (const part of name.split('.')) {
    owner = setter;
    setter = (setter as Record<string, unknown> | null)?.[part];
    if (typeof setter !== 'function') return { owner, setter: null };
  }
  return { owner, setter: setter as (value: unknown) => unknown };
}

/** Whether the scene can hold items: it has to be a 2D scene. */
export function canHoldItems(scene: Scene | null) {
  return asEditableScene(scene) !== null;
}
