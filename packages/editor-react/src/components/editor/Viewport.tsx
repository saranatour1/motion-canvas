import type {Player, Stage} from '@saranatour1/core';
import type React from 'react';
import {useCallback, useEffect, useRef} from 'react';
import {usePrefersDark} from '../../hooks/useMediaQuery';
import {
  type ItemBox,
  RESIZE_HANDLES,
  type ResizeHandle,
  handlePoint,
  resizeCursor,
  resizeTo,
} from '../../items/resize';
import type {SceneItems} from '../../items/sceneItems';
import type {EditorItem, ItemType, ItemValues} from '../../items/types';
import {cn} from '../../lib/utils';
import type {EditorSettings} from '../../settings';

const backgrounds: Record<
  Exclude<EditorSettings['viewportBackground'], 'system'>,
  {className: string; style?: React.CSSProperties}
> = {
  dark: {className: 'bg-neutral-950'},
  light: {className: 'bg-neutral-200'},
  checker: {
    className: 'bg-neutral-800',
    style: {
      backgroundImage:
        'conic-gradient(rgb(255 255 255 / 6%) 25%, transparent 0 50%, rgb(255 255 255 / 6%) 0 75%, transparent 0)',
      backgroundSize: '24px 24px',
    },
  },
};

interface Drag {
  id: string;
  pointer: number;
  start: {x: number; y: number};
  origin: {x: number; y: number};
}

interface Resize {
  id: string;
  pointer: number;
  handle: ResizeHandle;
  type: ItemType;
  /** The item's size and place when the drag started. */
  box: ItemBox;
  /** The item's values when the drag started. */
  values: ItemValues;
}

/** The size of a resize handle, in pixels on screen. */
const HANDLE_SIZE = 8;

/** How close to a handle, in pixels on screen, the pointer grabs it. */
const HANDLE_REACH = 7;

/** Where a handle is on the canvas, in its pixels. */
function handleOnCanvas(box: ItemBox, handle: ResizeHandle) {
  const point = handlePoint(box, handle);
  return box.toCanvas.transformPoint(new DOMPoint(point.x, point.y));
}

/**
 * Shows the stage's canvas, scaled to fit the panel while keeping the
 * project's aspect ratio. Clicking an item selects it, dragging moves it, and
 * the selected item gets an outline with handles on its corners and edges.
 * Dragging a handle resizes the item, with Shift keeping its proportions.
 */
export function Viewport({
  stage,
  player,
  sceneItems,
  items,
  selectedId,
  onSelect,
  onMove,
  onResize,
  typeOf,
  currentValues,
  settings,
}: {
  stage: Stage;
  player: Player;
  sceneItems: SceneItems | null;
  items: EditorItem[];
  /** An item's values at the current frame, with its keyframes applied. */
  currentValues: (item: EditorItem) => ItemValues;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, position: {x: number; y: number}) => void;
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
  const drag = useRef<Drag | null>(null);
  const resize = useRef<Resize | null>(null);

  /** Canvas pixels per pixel on screen. */
  const pixelRatio = useCallback(() => {
    const width = frame.current?.getBoundingClientRect().width ?? 0;
    return width > 0 ? stage.finalBuffer.width / width : 1;
  }, [stage]);

  /** The selected item, when it can be resized and is showing. */
  const resizable = useCallback(() => {
    if (!sceneItems || !selectedId || !settings.showSelection) return null;
    const item = items.find(other => other.id === selectedId);
    const type = item && typeOf(item);
    if (!item || !type?.resize) return null;
    const box = sceneItems.itemBox(item.id);
    return box ? {item, type, box} : null;
  }, [sceneItems, selectedId, settings.showSelection, items, typeOf]);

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
  }, [stage]);

  const drawOverlay = useCallback(() => {
    const canvas = overlay.current;
    if (!canvas) return;
    const {width, height} = stage.finalBuffer;
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (settings.showSelection && selectedId && sceneItems) {
      sceneItems.drawSelection(context, selectedId);
    }
    const target = resizable();
    if (!target) return;
    const ratio = pixelRatio();
    const size = HANDLE_SIZE * ratio;
    context.save();
    context.fillStyle = '#ffffff';
    context.strokeStyle = 'rgb(0 0 0 / 60%)';
    context.lineWidth = ratio;
    for (const handle of RESIZE_HANDLES) {
      const point = handleOnCanvas(target.box, handle);
      context.fillRect(point.x - size / 2, point.y - size / 2, size, size);
      context.strokeRect(point.x - size / 2, point.y - size / 2, size, size);
    }
    context.restore();
  }, [
    stage,
    sceneItems,
    selectedId,
    settings.showSelection,
    resizable,
    pixelRatio,
  ]);

  useEffect(() => {
    const inner = frame.current;
    if (!inner) return;
    const canvas = stage.finalBuffer;
    canvas.className = 'absolute inset-0 block size-full shadow-lg';
    inner.prepend(canvas);
    return () => canvas.remove();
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
  // item can move on any frame, so both are updated after every render.
  useEffect(() => {
    let request = 0;
    const update = () => {
      cancelAnimationFrame(request);
      request = requestAnimationFrame(() => {
        fit();
        drawOverlay();
      });
    };
    update();
    const unsubscribe = player.onRender.subscribe(async () => update());
    return () => {
      cancelAnimationFrame(request);
      unsubscribe();
    };
  }, [player, fit, drawOverlay, items]);

  const toCanvas = (event: React.PointerEvent) => {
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

  /** The handle of the selected item under a point on the canvas. */
  const handleAt = (point: {x: number; y: number}) => {
    const target = resizable();
    if (!target) return null;
    const reach = HANDLE_REACH * pixelRatio();
    const handle = RESIZE_HANDLES.find(candidate => {
      const at = handleOnCanvas(target.box, candidate);
      return (
        Math.abs(at.x - point.x) <= reach && Math.abs(at.y - point.y) <= reach
      );
    });
    return handle ? {...target, handle} : null;
  };

  /** The cursor for a handle, by which way it points from the center. */
  const cursorFor = (box: ItemBox, handle: ResizeHandle) => {
    const center = box.toCanvas.transformPoint(new DOMPoint(0, 0));
    const at = handleOnCanvas(box, handle);
    return resizeCursor(Math.atan2(at.y - center.y, at.x - center.x));
  };

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      drag.current?.pointer !== event.pointerId &&
      resize.current?.pointer !== event.pointerId
    ) {
      return;
    }
    drag.current = null;
    resize.current = null;
    event.currentTarget.style.cursor = '';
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
        'flex h-full w-full items-center justify-center overflow-hidden',
        background.className,
      )}
      data-slot="viewport"
      onPointerDown={event => {
        // Clicking around the canvas clears the selection.
        if (event.target === event.currentTarget) onSelect(null);
      }}
      ref={container}
      style={background.style}
    >
      <div
        className="relative shrink-0 touch-none"
        onPointerCancel={endDrag}
        onPointerDown={event => {
          if (!sceneItems || event.button !== 0) return;
          const point = toCanvas(event);
          const grabbed = handleAt(point);
          if (grabbed) {
            resize.current = {
              id: grabbed.item.id,
              pointer: event.pointerId,
              handle: grabbed.handle,
              type: grabbed.type,
              box: grabbed.box,
              values: currentValues(grabbed.item),
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            event.currentTarget.style.cursor = cursorFor(
              grabbed.box,
              grabbed.handle,
            );
            return;
          }
          const id = sceneItems.itemAt(point.x, point.y);
          onSelect(id);
          const item = id ? items.find(other => other.id === id) : null;
          const start = sceneItems.toScene(point.x, point.y);
          if (!item || !start) return;
          const values = currentValues(item);
          drag.current = {
            id: item.id,
            pointer: event.pointerId,
            start,
            origin: {
              x: Number(values.x ?? 0),
              y: Number(values.y ?? 0),
            },
          };
          event.currentTarget.setPointerCapture(event.pointerId);
          event.currentTarget.style.cursor = 'grabbing';
        }}
        onPointerMove={event => {
          const sizing = resize.current;
          if (sizing && sizing.pointer === event.pointerId) {
            const point = toCanvas(event);
            const inverse = sizing.box.toCanvas.inverse();
            const local = inverse.transformPoint(
              new DOMPoint(point.x, point.y),
            );
            const {factor, center} = resizeTo(
              sizing.box,
              sizing.handle,
              local,
              !!sizing.type.keepsProportions || event.shiftKey,
            );
            const position = sizing.box.toScene.transformPoint(
              new DOMPoint(center.x, center.y),
            );
            onResize(sizing.id, {
              ...sizing.type.resize?.(sizing.values, factor),
              x: Math.round(position.x),
              y: Math.round(position.y),
            });
            return;
          }
          const current = drag.current;
          if (!current || current.pointer !== event.pointerId || !sceneItems) {
            // Show which way a handle under the pointer resizes.
            if (!current) {
              const hovered = handleAt(toCanvas(event));
              event.currentTarget.style.cursor = hovered
                ? cursorFor(hovered.box, hovered.handle)
                : '';
            }
            return;
          }
          const point = toCanvas(event);
          const position = sceneItems.toScene(point.x, point.y);
          if (!position) return;
          onMove(current.id, {
            x: snap(current.origin.x + position.x - current.start.x),
            y: snap(current.origin.y + position.y - current.start.y),
          });
        }}
        onPointerUp={endDrag}
        ref={frame}
      >
        <canvas
          className="pointer-events-none absolute inset-0 size-full"
          ref={overlay}
        />
      </div>
    </div>
  );
}
