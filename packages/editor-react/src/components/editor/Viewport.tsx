import type {Player, Stage} from '@saranatour1/core';
import type React from 'react';
import {useCallback, useEffect, useRef} from 'react';
import {usePrefersDark} from '../../hooks/useMediaQuery';
import type {SceneItems} from '../../items/sceneItems';
import type {EditorItem, ItemValues} from '../../items/types';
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

/**
 * Shows the stage's canvas, scaled to fit the panel while keeping the
 * project's aspect ratio. Clicking an item selects it, dragging moves it, and
 * the selected item gets an outline.
 */
export function Viewport({
  stage,
  player,
  sceneItems,
  items,
  selectedId,
  onSelect,
  onMove,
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
  settings: Pick<
    EditorSettings,
    'viewportBackground' | 'showSelection' | 'snap'
  >;
}) {
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const drag = useRef<Drag | null>(null);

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
  }, [stage, sceneItems, selectedId, settings.showSelection]);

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

  const endDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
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
          const current = drag.current;
          if (!current || current.pointer !== event.pointerId || !sceneItems) {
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
