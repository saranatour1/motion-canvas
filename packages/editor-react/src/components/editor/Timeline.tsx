import type {Player, Scene} from '@saranatour1/core';
import type React from 'react';
import {useRef, useState} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import type {EditorItem} from '../../items/types';
import type {ItemsStore} from '../../items/useItems';
import {cn} from '../../lib/utils';
import {KeyframeIcon} from './icons';

/** How far, in pixels, a keyframe has to be dragged before it moves. */
const DRAG_THRESHOLD = 3;

interface KeyframeDrag {
  item: string;
  keyframe: string;
  pointer: number;
  startX: number;
  origin: number;
  /** Where the keyframe would land, counted from the scene's first frame. */
  frame: number;
  moved: boolean;
}

/**
 * The timeline: a ruler with the scenes that seeks when clicked or dragged,
 * and a row for each item of the current scene with its keyframes.
 *
 * @remarks
 * Clicking a keyframe selects it and goes to its frame, and dragging it moves
 * it. Delete or Backspace removes the selected keyframe.
 */
export function Timeline({
  player,
  scenes,
  scene,
  store,
  selectedId,
  selectedKeyframe,
  onSelect,
  onSelectKeyframe,
}: {
  player: Player;
  scenes: Scene[];
  /** The scene that is playing, whose items get rows. */
  scene: Scene | null;
  store: ItemsStore;
  selectedId: string | null;
  selectedKeyframe: string | null;
  onSelect: (id: string | null) => void;
  onSelectKeyframe: (item: string, keyframe: string | null) => void;
}) {
  const frame = useSubscribableValue(player.onFrameChanged);
  const duration = Math.max(useSubscribableValue(player.onDurationChanged), 1);
  const [drag, setDrag] = useState<KeyframeDrag | null>(null);
  const tracks = useRef<HTMLDivElement>(null);

  // The topmost item comes first, as in the layers list.
  const items = scene
    ? store.items.filter(item => item.scene === scene.name).reverse()
    : [];
  const sceneStart = scene?.firstFrame ?? 0;
  const sceneLength = scene ? Math.max(scene.lastFrame - sceneStart, 0) : 0;

  const percent = (value: number) =>
    `${(Math.min(Math.max(value, 0), duration) / duration) * 100}%`;

  /** The frame under the pointer, on the whole timeline. */
  const frameAt = (clientX: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    return Math.round(Math.min(Math.max(ratio, 0), 1) * duration);
  };

  const toSceneFrame = (global: number) =>
    Math.min(Math.max(global - sceneStart, 0), sceneLength);

  const startDrag = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: EditorItem,
    keyframe: {id: string; frame: number},
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({
      item: item.id,
      keyframe: keyframe.id,
      pointer: event.pointerId,
      startX: event.clientX,
      origin: keyframe.frame,
      frame: keyframe.frame,
      moved: false,
    });
  };

  const moveDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointer !== event.pointerId || !tracks.current) return;
    const moved =
      drag.moved || Math.abs(event.clientX - drag.startX) > DRAG_THRESHOLD;
    if (!moved) return;
    const track = tracks.current.querySelector<HTMLElement>(
      '[data-slot="keyframe-track"]',
    );
    if (!track) return;
    setDrag({
      ...drag,
      moved,
      frame: toSceneFrame(frameAt(event.clientX, track)),
    });
  };

  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    setDrag(null);
    if (event.type === 'pointercancel') return;
    if (drag.moved && drag.frame !== drag.origin) {
      store.moveKeyframe(drag.item, drag.keyframe, drag.frame);
    }
    onSelectKeyframe(drag.item, drag.keyframe);
    player.requestSeek(sceneStart + drag.frame);
  };

  const nudgeKeyframe = (
    event: React.KeyboardEvent<HTMLButtonElement>,
    item: EditorItem,
    keyframe: {id: string; frame: number},
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const step =
      (event.shiftKey ? 10 : 1) * (event.key === 'ArrowLeft' ? -1 : 1);
    const target = Math.min(Math.max(keyframe.frame + step, 0), sceneLength);
    store.moveKeyframe(item.id, keyframe.id, target);
    onSelectKeyframe(item.id, keyframe.id);
    player.requestSeek(sceneStart + target);
  };

  return (
    <div
      className="flex h-full flex-col gap-1 overflow-hidden py-2"
      data-slot="timeline"
    >
      <Row label="Scenes">
        <Ruler
          duration={duration}
          frame={frame}
          frameAt={frameAt}
          percent={percent}
          player={player}
          scene={scene}
          scenes={scenes}
        />
      </Row>
      <div
        className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
        ref={tracks}
      >
        {items.length === 0 ? (
          <p className="px-4 py-1 text-muted-foreground text-xs">
            Items you add to this scene get a row here. Press the diamond next
            to a field in the inspector to give it a keyframe.
          </p>
        ) : (
          items.map(item => (
            <Row
              key={item.id}
              label={item.name}
              onLabelClick={() => onSelect(item.id)}
              selected={item.id === selectedId}
            >
              <div
                className={cn(
                  'relative h-6 w-full cursor-pointer rounded-md',
                  item.id === selectedId ? 'bg-accent' : 'bg-muted/40',
                )}
                data-slot="keyframe-track"
                onPointerDown={event => {
                  if (event.button !== 0) return;
                  onSelect(item.id);
                  player.requestSeek(
                    frameAt(event.clientX, event.currentTarget),
                  );
                }}
              >
                <div
                  className="pointer-events-none absolute inset-y-0 rounded-md bg-primary/8"
                  style={{
                    left: percent(sceneStart),
                    width: `calc(${percent(sceneStart + sceneLength)} - ${percent(sceneStart)})`,
                  }}
                />
                <Playhead left={percent(frame)} />
                {(item.keyframes ?? []).map(keyframe => {
                  const dragged =
                    drag?.keyframe === keyframe.id ? drag.frame : null;
                  const at = dragged ?? keyframe.frame;
                  const isSelected = keyframe.id === selectedKeyframe;
                  return (
                    <button
                      aria-label={`Keyframe at frame ${at} of ${item.name}`}
                      aria-pressed={isSelected}
                      className={cn(
                        'absolute top-1/2 flex size-5 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing [&_svg]:size-3',
                        isSelected ? 'text-primary' : 'text-foreground/80',
                      )}
                      key={keyframe.id}
                      onKeyDown={event => nudgeKeyframe(event, item, keyframe)}
                      onPointerCancel={endDrag}
                      onPointerDown={event => startDrag(event, item, keyframe)}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      style={{left: percent(sceneStart + at)}}
                      title={`Frame ${at}`}
                      type="button"
                    >
                      <KeyframeIcon filled />
                    </button>
                  );
                })}
              </div>
            </Row>
          ))
        )}
      </div>
    </div>
  );
}

/** A label column and a track, so every track lines up with the ruler. */
function Row({
  label,
  selected,
  onLabelClick,
  children,
}: {
  label: string;
  selected?: boolean;
  onLabelClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="grid shrink-0 grid-cols-[8rem_1fr] items-center gap-2 px-4">
      {onLabelClick ? (
        <button
          className={cn(
            'cursor-pointer truncate text-start text-xs',
            selected ? 'font-medium text-foreground' : 'text-muted-foreground',
          )}
          onClick={onLabelClick}
          type="button"
        >
          {label}
        </button>
      ) : (
        <span className="truncate text-muted-foreground text-xs">{label}</span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Playhead({left}: {left: string}) {
  return (
    <div
      className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-primary"
      style={{left}}
    />
  );
}

/**
 * The scenes laid out over the whole animation. Clicking or dragging seeks,
 * and the arrow keys step a frame, or ten with Shift.
 */
function Ruler({
  player,
  scenes,
  scene,
  frame,
  duration,
  percent,
  frameAt,
}: {
  player: Player;
  scenes: Scene[];
  scene: Scene | null;
  frame: number;
  duration: number;
  percent: (value: number) => string;
  frameAt: (clientX: number, element: HTMLElement) => number;
}) {
  const seeking = useRef<number | null>(null);

  return (
    <div
      aria-label="Current frame"
      aria-valuemax={duration}
      aria-valuemin={0}
      aria-valuenow={frame}
      className="relative h-7 w-full cursor-pointer touch-none rounded-md bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      data-slot="timeline-ruler"
      onKeyDown={event => {
        const step = event.shiftKey ? 10 : 1;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const target = frame + (event.key === 'ArrowLeft' ? -step : step);
          player.requestSeek(Math.min(Math.max(target, 0), duration));
        } else if (event.key === 'Home') {
          event.preventDefault();
          player.requestSeek(0);
        } else if (event.key === 'End') {
          event.preventDefault();
          player.requestSeek(duration);
        }
      }}
      onPointerCancel={() => {
        seeking.current = null;
      }}
      onPointerDown={event => {
        if (event.button !== 0) return;
        seeking.current = event.pointerId;
        event.currentTarget.setPointerCapture(event.pointerId);
        player.requestSeek(frameAt(event.clientX, event.currentTarget));
      }}
      onPointerMove={event => {
        if (seeking.current !== event.pointerId) return;
        player.requestSeek(frameAt(event.clientX, event.currentTarget));
      }}
      onPointerUp={() => {
        seeking.current = null;
      }}
      role="slider"
      tabIndex={0}
    >
      {scenes.map(other => (
        <div
          className={cn(
            'pointer-events-none absolute inset-y-0.5 overflow-hidden truncate rounded-sm border px-1.5 text-[11px] leading-[22px]',
            other === scene
              ? 'border-primary/40 bg-primary/12 text-foreground'
              : 'border-border bg-background/40 text-muted-foreground',
          )}
          key={other.name}
          style={{
            left: percent(other.firstFrame),
            width: `calc(${percent(other.lastFrame)} - ${percent(other.firstFrame)})`,
          }}
        >
          {other.name}
        </div>
      ))}
      <Playhead left={percent(frame)} />
    </div>
  );
}
