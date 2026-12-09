import type {Player, Scene} from '@saranatour1/core';
import type {EditorItem, ItemType, NodeLibrary, SceneNode} from './types';

const KEY_PREFIX = 'editor-item:';

/** The node key of an item, which finds it again on the canvas. */
export function itemKey(id: string) {
  return `${KEY_PREFIX}${id}`;
}

/**
 * The parts of a 2D scene the editor uses. Scenes come from the project's own
 * build, so they are checked by shape instead of by class.
 */
interface EditableScene {
  readonly name: string;
  readonly onReset: {subscribe(handler: () => void): () => void};
  getView(): {add(node: SceneNode): unknown};
  getNode(key: unknown): SceneNode | null;
  inspectPosition(x: number, y: number): unknown;
  drawOverlay(
    element: unknown,
    matrix: DOMMatrix,
    context: CanvasRenderingContext2D,
  ): void;
  transformMousePosition(x: number, y: number): {x: number; y: number} | null;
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
    typeof candidate.execute === 'function'
  ) {
    return candidate as EditableScene;
  }
  return null;
}

type ImageState = 'loading' | 'loaded' | 'failed';

/**
 * Adds the user's items to the scenes they belong to, as nodes of the
 * project's own 2D library.
 *
 * @remarks
 * A scene rebuilds its view whenever it resets, for instance when seeking
 * backwards, so the items are added again after every reset. They are drawn
 * with the scene, under or over what the scene's code adds depending on their
 * layer.
 */
export class SceneItems {
  private items: EditorItem[] = [];
  private readonly nodes = new Map<EditableScene, SceneNode[]>();
  private readonly images = new Map<string, ImageState>();
  private readonly unsubscribers: (() => void)[] = [];
  private frameRequest: number | null = null;
  private disposed = false;

  public constructor(
    private readonly player: Player,
    private readonly library: NodeLibrary,
    private types: Map<string, ItemType>,
  ) {
    this.unsubscribers.push(
      player.playback.onScenesRecalculated.subscribe(scenes => {
        this.watchScenes(scenes);
      }),
    );
  }

  /** Replaces the items and redraws the current frame. */
  public setItems(items: EditorItem[], types?: Map<string, ItemType>) {
    this.items = items;
    if (types) this.types = types;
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
    return node ? node.key.slice(KEY_PREFIX.length) : null;
  }

  /** Converts a point on the canvas, in its pixels, to scene coordinates. */
  public toScene(x: number, y: number): {x: number; y: number} | null {
    return this.currentScene()?.transformMousePosition(x, y) ?? null;
  }

  /** Draws the outline of an item onto a canvas the size of the stage. */
  public drawSelection(context: CanvasRenderingContext2D, id: string) {
    const scene = this.currentScene();
    const key = itemKey(id);
    if (!scene || !scene.getNode(key)) return;
    scene.drawOverlay(key, new DOMMatrix(), context);
  }

  public dispose() {
    this.disposed = true;
    if (this.frameRequest !== null) cancelAnimationFrame(this.frameRequest);
    for (const unsubscribe of this.unsubscribers) unsubscribe();
    for (const nodes of this.nodes.values()) this.removeNodes(nodes);
    this.nodes.clear();
    this.player.requestRender();
  }

  private currentScene() {
    return asEditableScene(this.player.playback.currentScene);
  }

  private watchScenes(scenes: Scene[]) {
    for (const scene of scenes) {
      const editable = asEditableScene(scene);
      if (!editable || this.nodes.has(editable)) continue;
      this.nodes.set(editable, []);
      // The scene disposes of its nodes when it resets, so the old ones are
      // only forgotten here.
      this.unsubscribers.push(
        editable.onReset.subscribe(() => this.apply(editable, false)),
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
    if (removeOld) this.removeNodes(this.nodes.get(scene) ?? []);

    const view = scene.getView();
    const created: SceneNode[] = [];
    const items = this.items.filter(
      item => item.scene === scene.name && !item.hidden,
    );
    items.forEach((item, index) => {
      const node = this.createNode(scene, item, index);
      if (!node) return;
      try {
        view.add(node);
        created.push(node);
      } catch (error) {
        console.warn(`Could not add "${item.name}" to the scene.`, error);
      }
    });
    this.nodes.set(scene, created);
  }

  private createNode(
    scene: EditableScene,
    item: EditorItem,
    index: number,
  ): SceneNode | null {
    const type = this.types.get(item.type);
    const NodeClass = type && this.library[type.node];
    if (!type || !NodeClass) return null;

    const values = {...type.defaults, ...item.values};
    const props = type.toProps ? type.toProps(values) : values;
    if (!props) return null;
    if (typeof props.src === 'string' && !this.imageReady(props.src)) {
      return null;
    }

    try {
      return scene.execute(
        () =>
          new NodeClass({
            ...props,
            x: Number(values.x ?? 0),
            y: Number(values.y ?? 0),
            rotation: Number(values.rotation ?? 0),
            scale: Number(values.scale ?? 1),
            opacity: Number(values.opacity ?? 1),
            key: itemKey(item.id),
            zIndex: (item.layer === 'back' ? -1000 : 1000) + index,
          }),
      );
    } catch (error) {
      console.warn(`Could not create "${item.name}".`, error);
      return null;
    }
  }

  /**
   * Loads an image before its node is made, because a node whose image fails
   * to load stops the whole scene from rendering.
   */
  private imageReady(src: string): boolean {
    const state = this.images.get(src);
    if (state) return state === 'loaded';

    this.images.set(src, 'loading');
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.addEventListener('load', () => {
      this.images.set(src, 'loaded');
      this.scheduleUpdate();
    });
    image.addEventListener('error', () => {
      this.images.set(src, 'failed');
      console.warn(`Could not load the image at ${src}.`);
    });
    image.src = src;
    return false;
  }

  private removeNodes(nodes: SceneNode[]) {
    for (const node of nodes) {
      try {
        node.remove();
        node.dispose();
      } catch {
        // The scene already disposed of the node.
      }
    }
  }
}

/** Whether the scene can hold items: it has to be a 2D scene. */
export function canHoldItems(scene: Scene | null) {
  return asEditableScene(scene) !== null;
}
