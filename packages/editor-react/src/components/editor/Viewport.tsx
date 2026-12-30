import type { Player, Stage } from '@saranatour1/core';
import type React from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersDark } from '../../hooks/useMediaQuery';
import {
  connectorEnds,
  type EndName,
  endKeys,
  entriesContext,
  itemUnder,
  joinsItems,
  moveGroup,
  type Point,
  type SceneEntry,
  sceneEntries,
} from '../../items/graph';
import {
  handlePoint,
  type ItemBox,
  RESIZE_HANDLES,
  type ResizeHandle,
  resizeCursor,
  resizeTo,
} from '../../items/resize';
import { canCrop, cropTo, uncroppedBox } from '../../items/crop';
import {
  type CodeEdit,
  type CodeValues,
  canResize,
  movedValues,
  sizedValues,
  withValues,
} from '../../items/codeEdits';
import {
  codeElementsNow,
  knowCodeElements,
  knownCodeElements,
  hoverCodeElement,
  pickCodeElement,
  pickedCodeElement,
  shapeAt,
  shapeBox,
  shapeCorners,
  useCodeElements,
} from '../../items/codeShapes';
import { toggledSelection, withGroupMates } from '../../items/groups';
import {
  SKETCH_DEFAULTS,
  type SketchShape,
  centered,
  formatPoints,
  isBoxed,
  isSketchShape,
  sketchPoints,
} from '../../items/sketch';
import { usePersistentState } from '../../hooks/usePersistentState';
import type { SceneItems } from '../../items/sceneItems';
import type { EditorItem, ItemType, ItemValues } from '../../items/types';
import { cn } from '../../lib/utils';
import type { EditorSettings } from '../../settings';
import type { AgentMark } from './agents';
import { Toggle } from '../ui/toggle';
import { Toolbar, ToolbarButton, ToolbarSeparator } from '../ui/toolbar';
import {
  ArrowIcon,
  CircleIcon,
  ConnectorIcon,
  CropIcon,
  HighlighterIcon,
  PointerIcon,
  RectangleIcon,
  ScribbleIcon,
  SketchIcon,
  StraightLineIcon,
} from './icons';
import { CursorLayer, type LiveCursors } from './liveCursors';

const backgrounds: Record<
  Exclude<EditorSettings['viewportBackground'], 'system'>,
  { className: string; edge: string; style?: React.CSSProperties }
> = {
  dark: { className: 'bg-neutral-950', edge: 'outline-white/20' },
  light: { className: 'bg-neutral-200', edge: 'outline-black/15' },
  checker: {
    className: 'bg-neutral-800',
    edge: 'outline-white/20',
    style: {
      backgroundImage:
        'conic-gradient(rgb(255 255 255 / 6%) 25%, transparent 0 50%, rgb(255 255 255 / 6%) 0 75%, transparent 0)',
      backgroundSize: '24px 24px',
    },
  },
};

/** The radius of an arrow's end handle, in CSS pixels. */
const HANDLE = 6;
/** How far the pointer moves, in CSS pixels, before a press becomes a drag. */
const DRAG_START = 3;
const ACCENT = '#3b82f6';
const GUIDE = '#ec4899';
const ALIGN_REACH = 6;

function sceneScale(sceneItems: SceneItems) {
  const origin = sceneItems.toCanvas(0, 0);
  const unit = sceneItems.toCanvas(1, 0);
  return origin && unit ? Math.hypot(unit.x - origin.x, unit.y - origin.y) : 1;
}
/** The size of a resize handle, in CSS pixels. */
const RESIZE_SIZE = 8;
/** How close to a resize handle, in CSS pixels, the pointer grabs it. */
const RESIZE_REACH = 7;

/** Where a resize handle is on the canvas, in its pixels. */
function handleOnCanvas(box: ItemBox, handle: ResizeHandle) {
  const point = handlePoint(box, handle);
  return box.toCanvas.transformPoint(new DOMPoint(point.x, point.y));
}

/** The cursor for a resize handle, by which way it points from the center. */
function cursorFor(box: ItemBox, handle: ResizeHandle) {
  const center = box.toCanvas.transformPoint(new DOMPoint(0, 0));
  const at = handleOnCanvas(box, handle);
  return resizeCursor(Math.atan2(at.y - center.y, at.x - center.x));
}

type Tool = 'select' | 'arrow' | 'crop' | 'sketch';

interface TextEdit {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
}

const PLACEHOLDERS: Record<string, string> = {
  Img: 'Pick an image in the inspector',
  Video: 'Pick a video in the inspector',
};

const awaitsMedia = ({ type, values }: SceneEntry) =>
  type.node in PLACEHOLDERS && !values.src && type.bounds !== undefined;

const editsText = (type: ItemType | undefined) =>
  type?.fields.some(field => field.key === 'text') ?? false;

type Change = { id: string; values: ItemValues };

interface CodeTarget {
  element: number;
  start: CodeEdit;
}

const changesOf = (values: Map<string, ItemValues>): Change[] =>
  [...values].map(([id, entry]) => ({ id, values: entry }));

type Drag =
  | {
      kind: 'resize' | 'crop';
      pointer: number;
      id: string;
      handle: ResizeHandle;
      type: ItemType;
      /** The item's size and place when the drag started. */
      box: ItemBox;
      /** The item's values when the drag started. */
      values: ItemValues;
      code?: CodeTarget;
    }
  | {
      kind: 'code';
      pointer: number;
      id: string;
      startCanvas: Point;
      toParent: DOMMatrix;
      code: CodeTarget;
      moved: boolean;
    }
  | {
      kind: 'move';
      pointer: number;
      start: Point;
      startCanvas: Point;
      /** The grabbed item's position, which snaps; the others keep their offset. */
      anchor: Point | null;
      guides?: { x: number | null; y: number | null };
      grabbed: string;
      ids: string[];
      entries: SceneEntry[];
      moved: boolean;
    }
  | {
      kind: 'end';
      pointer: number;
      id: string;
      name: EndName;
      startCanvas: Point;
      entries: SceneEntry[];
      moved: boolean;
      target: string | null;
    }
  | {
      kind: 'draw';
      pointer: number;
      from: SceneEntry | null;
      start: Point;
      startCanvas: Point;
      current: Point;
      currentCanvas: Point;
      target: SceneEntry | null;
      entries: SceneEntry[];
    }
  | {
      kind: 'sketch';
      pointer: number;
      draft: SketchDraft;
      lastCanvas: Point;
      seed: number;
    }
  | {
      kind: 'marquee';
      pointer: number;
      startCanvas: Point;
      current: Point;
      additive: boolean;
      entries: SceneEntry[];
    };

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

const SKETCH_TOOLS: {
  shape: SketchShape;
  label: string;
  icon: typeof SketchIcon;
}[] = [
  { shape: 'pen', label: 'Pen', icon: SketchIcon },
  { shape: 'highlighter', label: 'Highlighter', icon: HighlighterIcon },
  { shape: 'arrow', label: 'Arrow', icon: ArrowIcon },
  { shape: 'line', label: 'Line', icon: StraightLineIcon },
  { shape: 'ellipse', label: 'Circle', icon: CircleIcon },
  { shape: 'rectangle', label: 'Box', icon: RectangleIcon },
  { shape: 'scribble', label: 'Scribble', icon: ScribbleIcon },
];

const SKETCH_COLORS = ['#ffffff', '#facc15', '#ef4444', '#22c55e', '#3b82f6'];

type SketchDraft = { shape: SketchShape; color: string; points: Point[] };

function sketchValues(draft: SketchDraft, seed: number): ItemValues | null {
  const [first] = draft.points;
  const last = draft.points.at(-1) ?? first;
  const base: ItemValues = {
    ...SKETCH_DEFAULTS[draft.shape],
    shape: draft.shape,
    stroke: draft.color,
    roughness: 1,
    seed,
  };
  if (isBoxed(draft.shape)) {
    const width = Math.round(Math.abs(last.x - first.x));
    const height = Math.round(Math.abs(last.y - first.y));
    if (width < 2 || height < 2) return null;
    return {
      ...base,
      x: Math.round((first.x + last.x) / 2),
      y: Math.round((first.y + last.y) / 2),
      width,
      height,
      points: '',
      ...(draft.shape === 'scribble'
        ? { lineWidth: Math.max(8, Math.round(Math.min(width, height) / 4)) }
        : {}),
    };
  }
  const raw =
    draft.shape === 'line' || draft.shape === 'arrow'
      ? [first, last]
      : draft.points;
  if (raw.length < 2) return null;
  const { center, points } = centered(raw.map(point => [point.x, point.y]));
  return { ...base, x: center.x, y: center.y, points: formatPoints(points) };
}

/**
 * Shows the stage's canvas, scaled to fit the panel while keeping the
 * project's aspect ratio.
 *
 * @remarks
 * With the select tool, clicking an item selects it, Shift-click adds or
 * removes it, dragging moves every selected item, and dragging on an empty
 * spot selects what the box covers. The ends of a selected arrow have handles
 * that can be dragged onto an item to attach them, or off it to free them.
 * A single selected item that can be resized has handles on its corners and
 * edges, and Shift keeps its proportions while one is dragged.
 * With the arrow tool, dragging draws an arrow, attaching each end to the item
 * it starts or ends on.
 */
const CONNECTOR_ENDS = ['start', 'end'] as const;

function showCanvas(parent: HTMLElement, canvas: HTMLCanvasElement) {
  canvas.className = 'absolute inset-0 block size-full shadow-lg';
  parent.prepend(canvas);
  return () => canvas.remove();
}

export function Viewport({
  stage,
  player,
  sceneItems,
  items,
  itemTypes,
  sceneName,
  selectedIds,
  hoveredId = null,
  agentMarks = [],
  onSelect,
  onSelectMany,
  onChange,
  onPreview,
  onShown,
  onDrawArrow,
  onSketch,
  onResize,
  typeOf,
  currentValues,
  settings,
  readOnly = false,
  cursors,
}: {
  /** Selecting only: nothing moves, resizes or is drawn. */
  readOnly?: boolean;
  /** Other people's cursors, and where to send the person's own. */
  cursors?: LiveCursors;
  stage: Stage;
  player: Player;
  sceneItems: SceneItems | null;
  items: EditorItem[];
  itemTypes: ItemType[];
  /** The scene shown, whose items can be picked. */
  sceneName: string | undefined;
  /** An item's values at the current frame, with its keyframes applied. */
  currentValues: (item: EditorItem) => ItemValues;
  /** The selected items of the shown scene. The last one is the main one. */
  selectedIds: string[];
  /** The item the pointer is over in a list, which gets a lighter outline. */
  hoveredId?: string | null;
  /** Items agents are working on now, outlined in each agent's color. */
  agentMarks?: AgentMark[];
  onSelect: (id: string | null) => void;
  onSelectMany: (ids: string[]) => void;
  /** Changes the values of several items as one step. */
  onChange: (changes: Change[]) => void;
  onPreview: (changes: Change[]) => void;
  onShown?: (pixels: number) => void;
  /** Adds an arrow. Without it, the arrow tool isn't offered. */
  onDrawArrow?: (values: ItemValues) => void;
  onSketch?: (values: ItemValues) => void;
  /** Gives an item a new size, and the position that keeps a side in place. */
  onResize: (id: string, values: ItemValues) => void;
  typeOf: (item: EditorItem) => ItemType | undefined;
  settings: Pick<
    EditorSettings,
    'viewportBackground' | 'showSelection' | 'snap'
  >;
}) {
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  /** Whether the overlay has anything drawn on it. */
  const overlayDrawn = useRef(true);
  /** The canvas size the frame was last fitted to. */
  const fitted = useRef({ width: 0, height: 0 });
  const shown = useRef(0);
  const drag = useRef<Drag | null>(null);
  const pending = useRef<Map<string, ItemValues> | null>(null);
  const [tool, setTool] = useState<Tool>('select');
  const [cropFor, setCropFor] = useState<string | null>(null);
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const editedItem = textEdit
    ? items.find(item => item.id === textEdit.id)
    : undefined;
  const canDraw = onDrawArrow !== undefined;
  const canSketch = onSketch !== undefined;
  const [sketchShape, setSketchShape] = usePersistentState<SketchShape>(
    'motion-canvas-editor:sketch-shape',
    'pen',
    stored => (isSketchShape(stored) ? stored : null),
  );
  const [sketchColor, setSketchColor] = usePersistentState<string>(
    'motion-canvas-editor:sketch-color',
    '#ffffff',
    stored =>
      typeof stored === 'string' && /^#[0-9a-f]{6}$/i.test(stored)
        ? stored
        : null,
  );

  const entriesNow = useCallback(
    () => sceneEntries(items, itemTypes, sceneName, currentValues),
    [items, itemTypes, sceneName, currentValues],
  );

  /** Canvas pixels per CSS pixel. */
  const pixelRatio = useCallback(() => {
    const width = frame.current?.getBoundingClientRect().width ?? 0;
    return width > 0 ? stage.finalBuffer.width / width : 1;
  }, [stage]);

  const codes = useCodeElements();

  /** The shapes of the picked element of the selected scene code. */
  const codeShapes = useCallback(() => {
    if (!sceneItems || selectedIds.length !== 1 || !settings.showSelection) {
      return null;
    }
    const item = items.find(other => other.id === selectedIds[0]);
    const element = item ? pickedCodeElement(codes, item.id) : null;
    if (!item || element === null || !typeOf(item)?.sandboxed) return null;
    const shown = sceneItems.codeFrame(item.id);
    const source = String(currentValues(item).source ?? '');
    const elements = knownCodeElements(codes, item.id, source);
    if (!shown || !elements?.[element]) return null;
    const boxes = shown.frame.shapes
      .filter(shape => shape.element === element)
      .map(shape => shapeBox(shape, shown.toCanvas));
    return { item, boxes, code: { element, start: { source, elements } } };
  }, [
    sceneItems,
    selectedIds,
    settings.showSelection,
    items,
    typeOf,
    currentValues,
    codes,
  ]);

  /** The shapes of the code element under the pointer or the code cursor. */
  const hoveredCodeShapes = useCallback(() => {
    const hovered = codes.hovered;
    if (!sceneItems || !hovered || !settings.showSelection) return null;
    const picked = codes.picked;
    if (
      picked?.id === hovered.id &&
      picked.element === hovered.element &&
      selectedIds.includes(hovered.id)
    ) {
      return null;
    }
    const item = items.find(other => other.id === hovered.id);
    const shown = item && sceneItems.codeFrame(item.id);
    if (!item || !shown) return null;
    const source = String(currentValues(item).source ?? '');
    const tag = knownCodeElements(codes, item.id, source)?.[hovered.element]
      ?.tag;
    const boxes = shown.frame.shapes
      .filter(shape => shape.element === hovered.element)
      .map(shape => shapeBox(shape, shown.toCanvas));
    return boxes.length > 0 ? { boxes, tag } : null;
  }, [
    sceneItems,
    settings.showSelection,
    items,
    currentValues,
    codes,
    selectedIds,
  ]);

  /** The selected item, when it's the only one and can be resized. */
  const resizable = useCallback(() => {
    if (!sceneItems || selectedIds.length !== 1 || !settings.showSelection) {
      return null;
    }
    const item = items.find(other => other.id === selectedIds[0]);
    const type = item && typeOf(item);
    if (!item || !type) return null;
    if (type.sandboxed) {
      const shapes = codeShapes();
      if (!shapes || shapes.boxes.length !== 1) return null;
      const { code } = shapes;
      if (!canResize(code.start.elements[code.element])) return null;
      return { item, type, box: shapes.boxes[0], code };
    }
    if (!type.resize) return null;
    const box = sceneItems.itemBox(item.id);
    return box ? { item, type, box } : null;
  }, [
    sceneItems,
    selectedIds,
    settings.showSelection,
    items,
    typeOf,
    codeShapes,
  ]);

  const writeCode = (id: string, code: CodeTarget, values: CodeValues) => {
    const edit = withValues(
      code.start.source,
      code.start.elements,
      code.element,
      values,
    );
    sceneItems?.hurryCode(id);
    knowCodeElements(id, edit.source, edit.elements);
    onChange([{ id, values: { source: edit.source } }]);
  };

  const croppable = useCallback(() => {
    const target = resizable();
    if (!target || !canCrop(currentValues(target.item))) return null;
    return target;
  }, [resizable, currentValues]);
  const cropTarget = croppable();
  const startCrop = (id: string) => {
    setCropFor(id);
    setTool('crop');
  };
  const itemAt = (canvas: Point): string | null => {
    if (!sceneItems) return null;
    const found = sceneItems.itemAt(canvas.x, canvas.y);
    if (found) return found;
    const hit = entriesNow()
      .filter(awaitsMedia)
      .reverse()
      .find(({ item, type, values }) => {
        const box = sceneItems.placeholderBox(
          item.id,
          values,
          type.bounds!(values),
        );
        if (!box) return false;
        const dx = canvas.x - box.center.x;
        const dy = canvas.y - box.center.y;
        const cos = Math.cos(-box.angle);
        const sin = Math.sin(-box.angle);
        return (
          Math.abs(dx * cos - dy * sin) <= box.width / 2 &&
          Math.abs(dx * sin + dy * cos) <= box.height / 2
        );
      });
    return hit?.item.id ?? null;
  };
  const startTextEdit = (item: EditorItem) => {
    const box = sceneItems?.itemBox(item.id);
    const corners = sceneItems?.corners(item.id);
    if (!box || !corners) return;
    const ratio = pixelRatio();
    const xs = corners.map(point => point.x / ratio);
    const ys = corners.map(point => point.y / ratio);
    const scale = Math.hypot(box.toCanvas.a, box.toCanvas.b) / ratio;
    const fontSize = Number(currentValues(item).fontSize ?? 48) * scale;
    setTextEdit({
      id: item.id,
      left: Math.min(...xs),
      top: Math.min(...ys),
      width: Math.max(Math.max(...xs) - Math.min(...xs), 160),
      height: Math.max(Math.max(...ys) - Math.min(...ys), fontSize * 1.6),
      fontSize: Math.min(Math.max(fontSize, 12), 64),
    });
  };
  const cropping = tool === 'crop' && cropTarget?.item.id === cropFor;
  const activeTool: Tool = cropping
    ? 'crop'
    : canDraw && tool === 'arrow'
      ? 'arrow'
      : canSketch && tool === 'sketch'
        ? 'sketch'
        : 'select';

  const fit = useCallback(() => {
    const outer = container.current;
    const inner = frame.current;
    if (!outer || !inner) return;
    const canvas = stage.finalBuffer;
    const padding = 32;
    const scale = Math.max(
      0,
      Math.min(
        (outer.clientWidth - padding) / canvas.width,
        (outer.clientHeight - padding) / canvas.height,
      ),
    );
    inner.style.width = `${canvas.width * scale}px`;
    inner.style.height = `${canvas.height * scale}px`;
    fitted.current = { width: canvas.width, height: canvas.height };
    shown.current = canvas.width * scale * devicePixelRatio;
    onShown?.(pending.current ? shown.current / 2 : shown.current);
  }, [stage, onShown]);

  /** Where the ends of the selected arrows are, on the canvas. */
  const handles = useCallback(
    (entries: SceneEntry[]) => {
      if (!sceneItems) return [];
      const context = entriesContext(entries);
      const found: { id: string; name: EndName; at: Point }[] = [];
      for (const entry of entries) {
        if (!selectedIds.includes(entry.item.id) || !joinsItems(entry.type)) {
          continue;
        }
        const ends = connectorEnds(entry, context);
        for (const name of CONNECTOR_ENDS) {
          const at = sceneItems.toCanvas(ends[name].x, ends[name].y);
          if (at) found.push({ id: entry.item.id, name, at });
        }
      }
      return found;
    },
    [sceneItems, selectedIds],
  );

  const drawOverlay = useCallback(() => {
    const canvas = overlay.current;
    if (!canvas) return;
    const { width, height } = stage.finalBuffer;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;

    // Most frames have nothing to show, such as during playback with nothing
    // selected. An overlay that is already clear is left alone, so the
    // browser doesn't redraw a full-size empty layer on every frame.
    const sizing = sceneItems ? resizable() : null;
    const crop = cropping ? croppable() : null;
    const ends =
      sceneItems && selectedIds.length > 0 ? handles(entriesNow()) : [];
    const hovered =
      hoveredId && !selectedIds.includes(hoveredId) ? hoveredId : null;
    const placeholders = sceneItems ? entriesNow().filter(awaitsMedia) : [];
    const marks = agentMarks.filter(
      mark => !selectedIds.includes(mark.id) && mark.id !== hovered,
    );
    const empty =
      !sceneItems ||
      (placeholders.length === 0 &&
        marks.length === 0 &&
        (!settings.showSelection ||
          (selectedIds.length === 0 && hovered === null)) &&
        !sizing &&
        !codeShapes() &&
        !hoveredCodeShapes() &&
        ends.length === 0 &&
        !drag.current);
    if (empty && !overlayDrawn.current) return;
    context.clearRect(0, 0, width, height);
    overlayDrawn.current = !empty;
    if (!sceneItems || empty) return;
    const ratio = pixelRatio();

    for (const { item, type, values } of placeholders) {
      sceneItems.drawPlaceholder(
        context,
        item.id,
        values,
        type.bounds!(values),
        {
          ratio,
          label: PLACEHOLDERS[type.node],
        },
      );
    }

    for (const mark of marks) {
      sceneItems.drawSelection(context, mark.id, {
        ratio,
        color: mark.color,
        label: mark.label,
      });
    }

    const outline = (boxes: ItemBox[], dashed: boolean) => {
      context.save();
      context.strokeStyle = ACCENT;
      context.lineWidth = (dashed ? 1.5 : 1) * ratio;
      if (dashed) context.setLineDash([5 * ratio, 3 * ratio]);
      for (const box of boxes) {
        const corners = shapeCorners(box);
        context.beginPath();
        corners.forEach((corner, index) =>
          index === 0
            ? context.moveTo(corner.x, corner.y)
            : context.lineTo(corner.x, corner.y),
        );
        context.closePath();
        context.stroke();
      }
      context.restore();
    };
    const picked = codeShapes();
    if (picked) outline(picked.boxes, true);
    const hoveredCode = hoveredCodeShapes();
    if (hoveredCode) {
      outline(hoveredCode.boxes, false);
      const [box] = hoveredCode.boxes;
      if (hoveredCode.tag) {
        const top = shapeCorners(box).reduce((best, corner) =>
          corner.y < best.y || (corner.y === best.y && corner.x < best.x)
            ? corner
            : best,
        );
        const label = `<${hoveredCode.tag}>`;
        context.save();
        context.font = `${11 * ratio}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
        const padding = 4 * ratio;
        const labelWidth = context.measureText(label).width + padding * 2;
        const labelHeight = 16 * ratio;
        const y = Math.max(top.y - labelHeight - 2 * ratio, 0);
        context.fillStyle = ACCENT;
        context.fillRect(top.x, y, labelWidth, labelHeight);
        context.fillStyle = '#ffffff';
        context.textBaseline = 'middle';
        context.fillText(label, top.x + padding, y + labelHeight / 2);
        context.restore();
      }
    }

    if (settings.showSelection) {
      const nameOf = (id: string) =>
        items.find(item => item.id === id)?.name ?? undefined;
      const main = selectedIds.at(-1);
      // A picked item shows even when other items cover it.
      if (hovered) sceneItems.drawOnTop(context, hovered);
      else if (main) sceneItems.drawOnTop(context, main);
      for (const id of selectedIds) {
        sceneItems.drawSelection(context, id, {
          ratio,
          color: ACCENT,
          // Only the main item is named, so several don't crowd the canvas.
          label: id === main ? nameOf(id) : undefined,
        });
      }
      if (hovered) {
        sceneItems.drawSelection(context, hovered, {
          ratio,
          color: ACCENT,
          label: nameOf(hovered),
          faint: true,
        });
      }
    }

    context.save();
    if (crop) {
      const values = currentValues(crop.item);
      const whole = uncroppedBox(crop.box, values);
      const { a, b, c, d, e, f } = crop.box.toCanvas;
      context.save();
      context.setTransform(a, b, c, d, e, f);
      const scale = Math.hypot(a, b) || 1;
      context.beginPath();
      context.rect(whole.left, whole.top, whole.width, whole.height);
      context.rect(
        crop.box.width / 2,
        -crop.box.height / 2,
        -crop.box.width,
        crop.box.height,
      );
      context.fillStyle = 'rgb(0 0 0 / 45%)';
      context.fill('evenodd');
      context.setLineDash([(6 * ratio) / scale, (4 * ratio) / scale]);
      context.lineWidth = ratio / scale;
      context.strokeStyle = 'rgb(255 255 255 / 70%)';
      context.strokeRect(whole.left, whole.top, whole.width, whole.height);
      context.restore();

      const length = RESIZE_SIZE * 2.2 * ratio;
      context.lineCap = 'square';
      const strokes = [
        { color: 'rgb(0 0 0 / 60%)', width: 6 * ratio },
        { color: '#ffffff', width: 3.5 * ratio },
      ];
      for (const stroke of strokes) {
        context.strokeStyle = stroke.color;
        context.lineWidth = stroke.width;
        for (const handle of RESIZE_HANDLES) {
          const at = handleOnCanvas(crop.box, handle);
          const toward = (dx: number, dy: number) => {
            const to = handleOnCanvas(crop.box, {
              x: (handle.x + dx) as -1 | 0 | 1,
              y: (handle.y + dy) as -1 | 0 | 1,
            });
            const span = Math.hypot(to.x - at.x, to.y - at.y) || 1;
            return {
              x: at.x + ((to.x - at.x) * length) / span,
              y: at.y + ((to.y - at.y) * length) / span,
            };
          };
          context.beginPath();
          if (handle.x !== 0 && handle.y !== 0) {
            const one = toward(-handle.x, 0);
            const two = toward(0, -handle.y);
            context.moveTo(one.x, one.y);
            context.lineTo(at.x, at.y);
            context.lineTo(two.x, two.y);
          } else {
            const side = handle.x === 0 ? { x: 1, y: 0 } : { x: 0, y: 1 };
            const one = toward(side.x, side.y);
            const two = toward(-side.x, -side.y);
            context.moveTo((at.x + one.x) / 2, (at.y + one.y) / 2);
            context.lineTo((at.x + two.x) / 2, (at.y + two.y) / 2);
          }
          context.stroke();
        }
      }
    } else if (sizing) {
      const size = RESIZE_SIZE * ratio;
      context.fillStyle = '#ffffff';
      context.strokeStyle = 'rgb(0 0 0 / 60%)';
      context.lineWidth = ratio;
      for (const handle of RESIZE_HANDLES) {
        const point = handleOnCanvas(sizing.box, handle);
        context.fillRect(point.x - size / 2, point.y - size / 2, size, size);
        context.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
      }
    }

    context.lineWidth = 2 * ratio;
    for (const { at } of ends) {
      context.beginPath();
      context.arc(at.x, at.y, HANDLE * ratio, 0, Math.PI * 2);
      context.fillStyle = '#ffffff';
      context.fill();
      context.strokeStyle = ACCENT;
      context.stroke();
    }

    const current = drag.current;
    if (current?.kind === 'draw') {
      const start = sceneItems.toCanvas(current.start.x, current.start.y);
      const end = sceneItems.toCanvas(current.current.x, current.current.y);
      if (current.target) {
        sceneItems.drawSelection(context, current.target.item.id, { ratio });
      }
      if (start && end) {
        context.strokeStyle = ACCENT;
        context.setLineDash([6 * ratio, 4 * ratio]);
        context.beginPath();
        context.moveTo(start.x, start.y);
        context.lineTo(end.x, end.y);
        context.stroke();
        context.setLineDash([]);
        context.fillStyle = ACCENT;
        context.beginPath();
        context.arc(end.x, end.y, 4 * ratio, 0, Math.PI * 2);
        context.fill();
      }
    } else if (current?.kind === 'sketch') {
      const values = sketchValues(current.draft, current.seed);
      const origin = sceneItems.toCanvas(0, 0);
      const unit = sceneItems.toCanvas(1, 0);
      if (values && origin && unit) {
        const scale = distance(origin, unit);
        const x = Number(values.x);
        const y = Number(values.y);
        context.globalAlpha = Number(values.opacity ?? 1);
        context.strokeStyle = String(values.stroke);
        context.lineWidth = Number(values.lineWidth) * scale;
        context.lineCap = 'round';
        context.lineJoin = 'round';
        context.beginPath();
        sketchPoints(values).forEach(([px, py], index) => {
          const at = sceneItems.toCanvas(x + px, y + py);
          if (!at) return;
          if (index === 0) context.moveTo(at.x, at.y);
          else context.lineTo(at.x, at.y);
        });
        context.stroke();
        context.globalAlpha = 1;
      }
    } else if (current?.kind === 'move' && current.moved && current.guides) {
      context.strokeStyle = GUIDE;
      context.lineWidth = ratio;
      const { x, y } = current.guides;
      const across = x === null ? null : sceneItems.toCanvas(x, 0);
      const down = y === null ? null : sceneItems.toCanvas(0, y);
      context.beginPath();
      if (across) {
        context.moveTo(across.x, 0);
        context.lineTo(across.x, height);
      }
      if (down) {
        context.moveTo(0, down.y);
        context.lineTo(width, down.y);
      }
      context.stroke();
    } else if (current?.kind === 'end' && current.target) {
      sceneItems.drawSelection(context, current.target, { ratio });
    } else if (current?.kind === 'marquee') {
      const x = Math.min(current.startCanvas.x, current.current.x);
      const y = Math.min(current.startCanvas.y, current.current.y);
      const boxWidth = Math.abs(current.current.x - current.startCanvas.x);
      const boxHeight = Math.abs(current.current.y - current.startCanvas.y);
      context.fillStyle = 'rgb(59 130 246 / 12%)';
      context.fillRect(x, y, boxWidth, boxHeight);
      context.strokeStyle = ACCENT;
      context.lineWidth = ratio;
      context.strokeRect(x, y, boxWidth, boxHeight);
    }
    context.restore();
  }, [
    stage,
    sceneItems,
    selectedIds,
    hoveredId,
    agentMarks,
    items,
    settings.showSelection,
    pixelRatio,
    handles,
    entriesNow,
    resizable,
    croppable,
    cropping,
    currentValues,
    codeShapes,
    hoveredCodeShapes,
  ]);

  useEffect(() => {
    const inner = frame.current;
    if (!inner) return;
    return showCanvas(inner, stage.finalBuffer);
  }, [stage]);

  useEffect(() => {
    const outer = container.current;
    if (!outer) return;
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    return () => observer.disconnect();
  }, [fit]);

  // The canvas can change size when the settings change, and the selected
  // items can move on any frame, so both are updated after every render.
  useEffect(() => {
    let request = 0;
    const update = () => {
      cancelAnimationFrame(request);
      request = requestAnimationFrame(() => {
        // The container's own size changes are handled by the observer
        // above, so this only fits again when the canvas changed size.
        const { width, height } = stage.finalBuffer;
        if (
          width !== fitted.current.width ||
          height !== fitted.current.height
        ) {
          fit();
        }
        drawOverlay();
      });
    };
    update();
    const unsubscribe = player.onRender.subscribe(async () => update());
    return () => {
      cancelAnimationFrame(request);
      unsubscribe();
    };
  }, [player, stage, fit, drawOverlay]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'input, textarea, select, [role="slider"], [role="menuitem"], [contenteditable="true"]',
        ) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'a' && canDraw) setTool('arrow');
      else if (key === 'p' && canSketch) setTool('sketch');
      else if (key === 'c' && cropTarget) startCrop(cropTarget.item.id);
      else if (key === 'v' || key === 'escape' || key === 'enter') {
        setTool('select');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [canDraw, canSketch, cropTarget]);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) event.preventDefault();
    };
    const onGesture = (event: Event) => event.preventDefault();
    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('gesturestart', onGesture);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('gesturestart', onGesture);
    };
  }, []);

  const canvasPoint = (event: React.MouseEvent) => {
    const rect = frame.current!.getBoundingClientRect();
    const canvas = stage.finalBuffer;
    return {
      x: ((event.clientX - rect.left) * canvas.width) / rect.width,
      y: ((event.clientY - rect.top) * canvas.height) / rect.height,
    };
  };

  const snap = (value: number) =>
    settings.snap > 0
      ? Math.round(value / settings.snap) * settings.snap
      : Math.round(value);

  /** The resize handle of the selected item under a point on the canvas. */
  const resizeHandleAt = (point: Point) => {
    const target = resizable();
    if (!target) return null;
    const reach = RESIZE_REACH * pixelRatio();
    const handle = RESIZE_HANDLES.find(candidate => {
      const at = handleOnCanvas(target.box, candidate);
      return (
        Math.abs(at.x - point.x) <= reach && Math.abs(at.y - point.y) <= reach
      );
    });
    return handle ? { ...target, handle } : null;
  };

  /** The item, other than an arrow, under a point that an arrow can join. */
  const targetAt = (
    entries: SceneEntry[],
    scene: Point,
    canvas: Point,
    skip?: (entry: SceneEntry) => boolean,
  ) => {
    const id = itemAt(canvas);
    const hit = entries.find(entry => entry.item.id === id);
    if (hit && !joinsItems(hit.type) && !skip?.(hit)) return hit;
    return itemUnder(entries, scene, skip);
  };

  const centerOf = (entry: SceneEntry) => ({
    x: Number(entry.values.x ?? 0),
    y: Number(entry.values.y ?? 0),
  });

  const finishMarquee = (current: Extract<Drag, { kind: 'marquee' }>) => {
    if (!sceneItems) return;
    const ratio = pixelRatio();
    if (distance(current.startCanvas, current.current) < DRAG_START * ratio) {
      if (!current.additive) onSelect(null);
      return;
    }
    const a = sceneItems.toScene(current.startCanvas.x, current.startCanvas.y);
    const b = sceneItems.toScene(current.current.x, current.current.y);
    if (!a || !b) return;
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    const inside = (point: Point) =>
      point.x >= left &&
      point.x <= right &&
      point.y >= top &&
      point.y <= bottom;
    const context = entriesContext(current.entries);
    const picked = current.entries
      .filter(entry => {
        if (joinsItems(entry.type)) {
          const ends = connectorEnds(entry, context);
          return inside(ends.start) && inside(ends.end);
        }
        return (
          entry.values.x !== undefined &&
          entry.values.y !== undefined &&
          inside(centerOf(entry))
        );
      })
      .map(entry => entry.item.id);
    onSelectMany(
      current.additive
        ? [...selectedIds.filter(id => !picked.includes(id)), ...picked]
        : picked,
    );
  };

  const finishDraw = (current: Extract<Drag, { kind: 'draw' }>) => {
    if (!onDrawArrow) return;
    const ratio = pixelRatio();
    if (
      !current.target &&
      distance(current.startCanvas, current.currentCanvas) < 8 * ratio
    ) {
      return;
    }
    const start = current.from ? centerOf(current.from) : current.start;
    const end = current.target ? centerOf(current.target) : current.current;
    onDrawArrow({
      from: current.from?.item.id ?? '',
      to: current.target?.item.id ?? '',
      startX: start.x,
      startY: start.y,
      endX: end.x,
      endY: end.y,
    });
  };

  const preview = (changes: Change[]) => {
    if (!pending.current) onShown?.(shown.current / 2);
    const next = new Map(pending.current);
    for (const { id, values } of changes) {
      next.set(id, { ...next.get(id), ...values });
    }
    pending.current = next;
    onPreview(changesOf(next));
  };

  const finishPreview = (current: Drag, commit: boolean) => {
    const changes = pending.current;
    pending.current = null;
    if (!changes) return;
    onShown?.(shown.current);
    if (!commit) {
      onPreview([]);
    } else if (current.kind === 'resize' || current.kind === 'crop') {
      onResize(current.id, changes.get(current.id) ?? {});
    } else {
      onChange(changesOf(changes));
    }
  };

  const endDrag = (
    event: React.PointerEvent<HTMLDivElement>,
    commit: boolean,
  ) => {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    drag.current = null;
    event.currentTarget.style.cursor = '';
    finishPreview(current, commit);
    if (commit) {
      if (current.kind === 'move' && !current.moved && current.ids.length > 1) {
        // A click on one of several selected items picks just that one.
        onSelect(current.grabbed);
      } else if (current.kind === 'marquee') {
        finishMarquee(current);
      } else if (current.kind === 'draw') {
        finishDraw(current);
      } else if (current.kind === 'sketch') {
        const values = sketchValues(current.draft, current.seed);
        if (values) onSketch?.(values);
      }
    }
    drawOverlay();
  };

  const pointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!sceneItems || event.button !== 0) return;
    const canvas = canvasPoint(event);
    const scene = sceneItems.toScene(canvas.x, canvas.y);
    if (!scene) return;
    const entries = entriesNow();
    const pointer = event.pointerId;
    const capture = () =>
      event.currentTarget.setPointerCapture(event.pointerId);

    // The ends of a selected arrow come first, since they sit on items.
    const reach = (HANDLE + 3) * pixelRatio();
    const handle = handles(entries).find(
      ({ at }) => distance(at, canvas) <= reach,
    );
    if (handle) {
      drag.current = {
        kind: 'end',
        pointer,
        id: handle.id,
        name: handle.name,
        startCanvas: canvas,
        entries,
        moved: false,
        target: null,
      };
      capture();
      return;
    }

    const sizing = resizeHandleAt(canvas);
    if (sizing) {
      drag.current = {
        kind: cropping ? 'crop' : 'resize',
        pointer,
        id: sizing.item.id,
        handle: sizing.handle,
        type: sizing.type,
        box: sizing.box,
        values: currentValues(sizing.item),
        code: sizing.code,
      };
      capture();
      event.currentTarget.style.cursor = cursorFor(sizing.box, sizing.handle);
      return;
    }

    if (activeTool === 'sketch') {
      drag.current = {
        kind: 'sketch',
        pointer,
        draft: { shape: sketchShape, color: sketchColor, points: [scene] },
        lastCanvas: canvas,
        seed: 1 + Math.floor(Math.random() * 9999),
      };
      capture();
      return;
    }

    if (activeTool === 'arrow') {
      const from = targetAt(entries, scene, canvas);
      const start = from
        ? centerOf(from)
        : { x: snap(scene.x), y: snap(scene.y) };
      drag.current = {
        kind: 'draw',
        pointer,
        from,
        start,
        startCanvas: canvas,
        current: start,
        currentCanvas: canvas,
        target: null,
        entries,
      };
      capture();
      return;
    }

    const id = itemAt(canvas);
    const grabbed = entries.find(entry => entry.item.id === id);
    const shown = id && grabbed?.type.sandboxed && sceneItems.codeFrame(id);
    const shape = shown && shapeAt(shown.frame, shown.toCanvas, canvas);
    const source = String(grabbed?.values.source ?? '');
    const elements = id && knownCodeElements(codeElementsNow(), id, source);
    pickCodeElement(id && shape ? { id, element: shape.element } : null);
    if (id && shown && shape && elements && !event.shiftKey) {
      if (!selectedIds.includes(id) || selectedIds.length > 1) onSelect(id);
      const box = shapeBox(shape, shown.toCanvas);
      drag.current = {
        kind: 'code',
        pointer,
        id,
        startCanvas: canvas,
        toParent: box.toScene.multiply(box.toCanvas.inverse()),
        code: { element: shape.element, start: { source, elements } },
        moved: false,
      };
      capture();
      event.currentTarget.style.cursor = 'grabbing';
      return;
    }
    if (!id || !grabbed || grabbed.type.sandboxed) {
      drag.current = {
        kind: 'marquee',
        pointer,
        startCanvas: canvas,
        current: canvas,
        additive: event.shiftKey,
        entries,
      };
      capture();
      return;
    }

    if (event.shiftKey) {
      onSelectMany(toggledSelection(items, selectedIds, id));
      return;
    }

    const ids = selectedIds.includes(id)
      ? selectedIds
      : withGroupMates(items, [id]);
    if (!selectedIds.includes(id)) onSelect(id);
    const anchor =
      !joinsItems(grabbed.type) && grabbed.values.x !== undefined
        ? centerOf(grabbed)
        : null;
    drag.current = {
      kind: 'move',
      pointer,
      start: scene,
      startCanvas: canvas,
      anchor,
      grabbed: id,
      ids,
      entries,
      moved: false,
    };
    capture();
    event.currentTarget.style.cursor = 'grabbing';
  };

  const codeShapeAt = (canvas: Point) => {
    const id = itemAt(canvas);
    const entry = id ? entriesNow().find(other => other.item.id === id) : null;
    const shown = id && entry?.type.sandboxed && sceneItems?.codeFrame(id);
    const shape = shown && shapeAt(shown.frame, shown.toCanvas, canvas);
    return id && shape ? { id, element: shape.element } : null;
  };

  const pointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current) {
      // Show which way a resize handle under the pointer resizes.
      const canvas = canvasPoint(event);
      const hovered = resizeHandleAt(canvas);
      const code = hovered ? null : codeShapeAt(canvas);
      hoverCodeElement(code);
      event.currentTarget.style.cursor = hovered
        ? cursorFor(hovered.box, hovered.handle)
        : code
          ? 'pointer'
          : '';
      return;
    }
    if (current.pointer !== event.pointerId || !sceneItems) return;
    if (readOnly && current.kind !== 'marquee') return;
    const canvas = canvasPoint(event);

    if (current.kind === 'code') {
      if (!current.moved) {
        if (distance(current.startCanvas, canvas) < DRAG_START * pixelRatio()) {
          return;
        }
        current.moved = true;
      }
      const from = current.toParent.transformPoint(
        new DOMPoint(current.startCanvas.x, current.startCanvas.y),
      );
      const to = current.toParent.transformPoint(
        new DOMPoint(canvas.x, canvas.y),
      );
      const element = current.code.start.elements[current.code.element];
      const values = movedValues(
        element,
        Math.round(to.x - from.x),
        Math.round(to.y - from.y),
      );
      if (values) writeCode(current.id, current.code, values);
      return;
    }

    if (current.kind === 'resize' && current.code) {
      const local = current.box.toCanvas
        .inverse()
        .transformPoint(new DOMPoint(canvas.x, canvas.y));
      const { factor, center } = resizeTo(
        current.box,
        current.handle,
        local,
        event.shiftKey,
      );
      const from = current.box.toScene.transformPoint(new DOMPoint(0, 0));
      const to = current.box.toScene.transformPoint(
        new DOMPoint(center.x, center.y),
      );
      const element = current.code.start.elements[current.code.element];
      const position = movedValues(
        element,
        Math.round(to.x - from.x),
        Math.round(to.y - from.y),
      );
      writeCode(current.id, current.code, {
        ...position,
        ...sizedValues(
          element,
          Math.round(current.box.width * factor.x),
          Math.round(current.box.height * factor.y),
        ),
      });
      return;
    }

    if (current.kind === 'crop' || current.kind === 'resize') {
      const local = current.box.toCanvas
        .inverse()
        .transformPoint(new DOMPoint(canvas.x, canvas.y));
      const sized =
        current.kind === 'crop'
          ? cropTo(current.box, current.values, current.handle, local)
          : resizeTo(
              current.box,
              current.handle,
              local,
              !!current.type.keepsProportions || event.shiftKey,
            );
      const position = current.box.toScene.transformPoint(
        new DOMPoint(sized.center.x, sized.center.y),
      );
      preview([
        {
          id: current.id,
          values: {
            ...('factor' in sized
              ? current.type.resize?.(current.values, sized.factor)
              : sized.values),
            x: Math.round(position.x),
            y: Math.round(position.y),
          },
        },
      ]);
      return;
    }

    const scene = sceneItems.toScene(canvas.x, canvas.y);
    if (!scene) return;

    if (current.kind === 'move') {
      const rawX = scene.x - current.start.x;
      const rawY = scene.y - current.start.y;
      let dx = current.anchor
        ? snap(current.anchor.x + rawX) - current.anchor.x
        : snap(rawX);
      let dy = current.anchor
        ? snap(current.anchor.y + rawY) - current.anchor.y
        : snap(rawY);
      current.guides = undefined;
      if (current.anchor && !event.altKey) {
        const others = current.entries.filter(
          entry =>
            !current.ids.includes(entry.item.id) && !joinsItems(entry.type),
        );
        const reach = (ALIGN_REACH * pixelRatio()) / sceneScale(sceneItems);
        const align = (at: number, lines: number[]) =>
          lines.find(line => Math.abs(line - at) <= reach) ?? null;
        const guideX = align(current.anchor.x + dx, [
          0,
          ...others.map(entry => Number(entry.values.x ?? 0)),
        ]);
        const guideY = align(current.anchor.y + dy, [
          0,
          ...others.map(entry => Number(entry.values.y ?? 0)),
        ]);
        if (guideX !== null) dx = guideX - current.anchor.x;
        if (guideY !== null) dy = guideY - current.anchor.y;
        current.guides = { x: guideX, y: guideY };
      }
      if (!current.moved) {
        if (distance(current.startCanvas, canvas) < DRAG_START * pixelRatio()) {
          return;
        }
        current.moved = true;
      }
      preview(
        moveGroup(
          current.entries,
          current.ids,
          dx,
          dy,
          entriesContext(current.entries),
        ),
      );
    } else if (current.kind === 'end') {
      if (!current.moved) {
        if (distance(current.startCanvas, canvas) < DRAG_START * pixelRatio()) {
          return;
        }
        current.moved = true;
      }
      const target = targetAt(
        current.entries,
        scene,
        canvas,
        entry => entry.item.id === current.id,
      );
      const keys = endKeys[current.name];
      const at = target
        ? centerOf(target)
        : { x: snap(scene.x), y: snap(scene.y) };
      current.target = target?.item.id ?? null;
      preview([
        {
          id: current.id,
          values: {
            [keys.item]: target?.item.id ?? '',
            [keys.x]: at.x,
            [keys.y]: at.y,
          },
        },
      ]);
      drawOverlay();
    } else if (current.kind === 'draw') {
      const target = targetAt(
        current.entries,
        scene,
        canvas,
        entry => entry.item.id === current.from?.item.id,
      );
      current.target = target;
      current.current = target
        ? centerOf(target)
        : { x: snap(scene.x), y: snap(scene.y) };
      current.currentCanvas = canvas;
      drawOverlay();
    } else if (current.kind === 'sketch') {
      const { draft } = current;
      if (draft.shape === 'pen' || draft.shape === 'highlighter') {
        if (distance(current.lastCanvas, canvas) < 3 * pixelRatio()) return;
        draft.points.push(scene);
      } else {
        draft.points = [draft.points[0], scene];
      }
      current.lastCanvas = canvas;
      drawOverlay();
    } else if (current.kind === 'marquee') {
      current.current = canvas;
      drawOverlay();
    }
  };

  const prefersDark = usePrefersDark();
  const systemBackdrop = prefersDark ? 'dark' : 'light';
  const backdrop =
    settings.viewportBackground === 'system'
      ? systemBackdrop
      : settings.viewportBackground;
  const background = backgrounds[backdrop];

  return (
    <div
      className={cn(
        'relative flex h-full w-full items-center justify-center overflow-hidden',
        background.className,
      )}
      data-slot="viewport"
      onPointerLeave={() => cursors?.onMove(null)}
      onPointerMove={event => {
        const rect = frame.current?.getBoundingClientRect();
        if (!cursors || !rect?.width || !rect.height) return;
        cursors.onMove({
          x: (event.clientX - rect.left) / rect.width,
          y: (event.clientY - rect.top) / rect.height,
        });
      }}
      onPointerDown={event => {
        // Clicking around the canvas clears the selection.
        if (event.target === event.currentTarget) onSelect(null);
      }}
      ref={container}
      style={background.style}
    >
      {(canDraw || canSketch || cropTarget) && sceneItems && (
        <Toolbar
          aria-label="Canvas tools"
          // Important, as the toolbar's own `relative` isn't replaced.
          className="absolute! top-3 left-3 z-10 gap-1 shadow-sm"
        >
          <ToolbarButton
            aria-label="Select and move (V)"
            render={
              <Toggle
                onPressedChange={() => setTool('select')}
                pressed={activeTool === 'select'}
                size="sm"
              />
            }
            title="Select and move (V)"
          >
            <PointerIcon />
          </ToolbarButton>
          {canDraw && (
            <ToolbarButton
              aria-label="Draw arrows (A)"
              render={
                <Toggle
                  onPressedChange={() => setTool('arrow')}
                  pressed={activeTool === 'arrow'}
                  size="sm"
                />
              }
              title="Draw arrows (A): drag from one item to another"
            >
              <ConnectorIcon />
            </ToolbarButton>
          )}
          {canSketch && (
            <ToolbarButton
              aria-label="Sketch (P)"
              render={
                <Toggle
                  onPressedChange={() => setTool('sketch')}
                  pressed={activeTool === 'sketch'}
                  size="sm"
                />
              }
              title="Sketch (P): draw on the canvas to point at things"
            >
              <SketchIcon />
            </ToolbarButton>
          )}
          {activeTool === 'sketch' && (
            <>
              <ToolbarSeparator orientation="vertical" />
              {SKETCH_TOOLS.map(({ shape, label, icon: ShapeIcon }) => (
                <ToolbarButton
                  aria-label={label}
                  key={shape}
                  render={
                    <Toggle
                      onPressedChange={() => setSketchShape(shape)}
                      pressed={sketchShape === shape}
                      size="sm"
                    />
                  }
                  title={label}
                >
                  <ShapeIcon />
                </ToolbarButton>
              ))}
              <ToolbarSeparator orientation="vertical" />
              {SKETCH_COLORS.map(color => (
                <ToolbarButton
                  aria-label={`Color ${color}`}
                  key={color}
                  render={
                    <Toggle
                      onPressedChange={() => setSketchColor(color)}
                      pressed={sketchColor === color}
                      size="sm"
                    />
                  }
                  title={color}
                >
                  <span
                    className="size-3.5 rounded-full border border-black/20"
                    style={{ background: color }}
                  />
                </ToolbarButton>
              ))}
              <label
                className="relative flex size-7 cursor-pointer items-center justify-center rounded-md hover:bg-accent"
                title="Another color"
              >
                <span
                  className="size-3.5 rounded-full border border-black/20"
                  style={{
                    background: SKETCH_COLORS.includes(sketchColor)
                      ? 'conic-gradient(red, yellow, lime, aqua, blue, magenta, red)'
                      : sketchColor,
                  }}
                />
                <input
                  aria-label="Another color"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  onChange={event => setSketchColor(event.currentTarget.value)}
                  type="color"
                  value={sketchColor}
                />
              </label>
            </>
          )}
          {cropTarget && (
            <ToolbarButton
              aria-label="Crop (C)"
              render={
                <Toggle
                  onPressedChange={pressed =>
                    pressed ? startCrop(cropTarget.item.id) : setTool('select')
                  }
                  pressed={cropping}
                  size="sm"
                />
              }
              title="Crop (C): drag the sides or corners of the picture. Enter or Escape when done"
            >
              <CropIcon />
            </ToolbarButton>
          )}
        </Toolbar>
      )}
      <div
        className={cn(
          'relative shrink-0 touch-none outline',
          background.edge,
          (activeTool === 'arrow' || activeTool === 'sketch') &&
            'cursor-crosshair',
        )}
        onPointerCancel={event => endDrag(event, false)}
        onDoubleClick={event => {
          if (!sceneItems) return;
          const canvas = canvasPoint(event);
          const id = itemAt(canvas);
          const item = items.find(other => other.id === id);
          if (item && canCrop(currentValues(item))) {
            onSelect(item.id);
            startCrop(item.id);
          } else if (item && editsText(typeOf(item))) {
            onSelect(item.id);
            startTextEdit(item);
          }
        }}
        onContextMenu={event => {
          const id = sceneItems && itemAt(canvasPoint(event));
          if (id) {
            if (!selectedIds.includes(id)) onSelect(id);
          } else if (selectedIds.length === 0) {
            event.stopPropagation();
          }
        }}
        onPointerDown={pointerDown}
        onPointerLeave={() => {
          if (!drag.current) hoverCodeElement(null);
        }}
        onPointerMove={pointerMove}
        onPointerUp={event => endDrag(event, true)}
        ref={frame}
      >
        <canvas
          className="pointer-events-none absolute inset-0 size-full"
          ref={overlay}
        />
        {cursors && <CursorLayer cursors={cursors.others} />}
        {textEdit && editedItem && (
          <textarea
            aria-label="Text"
            autoFocus
            className="absolute resize-none rounded-sm bg-black/70 p-1 text-white leading-tight outline-2 outline-primary"
            onBlur={() => setTextEdit(null)}
            onChange={event =>
              onChange([
                {
                  id: textEdit.id,
                  values: { text: event.currentTarget.value },
                },
              ])
            }
            onFocus={event => event.currentTarget.select()}
            onKeyDown={event => {
              if (event.key === 'Escape') event.currentTarget.blur();
            }}
            onPointerDown={event => event.stopPropagation()}
            style={{
              left: textEdit.left,
              top: textEdit.top,
              width: textEdit.width,
              height: textEdit.height,
              fontSize: textEdit.fontSize,
            }}
            value={String(currentValues(editedItem).text ?? '')}
          />
        )}
      </div>
    </div>
  );
}
