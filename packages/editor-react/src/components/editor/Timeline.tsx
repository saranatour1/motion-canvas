import type { AudioData, Player, Project, Scene } from '@saranatour1/core';
import type React from 'react';
import {
  Fragment,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { analyzeSound } from '../../sound/analyze';
import { latestClipSound } from '../../sound/clipSound';
import { useClipSound } from '../../hooks/useClipSound';
import { useShown } from '../../hooks/useShown';
import { useSubscribableValue } from '../../hooks/useSubscribableValue';
import { type Cue, parseCues } from '../../items/captions';
import { playsSound, speedOf } from '../../items/sound';
import { takes } from '../../items/takes';
import {
  clipOf,
  clipStart,
  showsAt,
  withClipMoved,
  withClipTrimmed,
} from '../../items/clips';
import { transitionSeconds } from '../../items/codeTransitions';
import { knownCodeScenes, useCodeElements } from '../../items/codeShapes';
import type { EditorItem, ItemType } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';
import { SCRIPT_TYPE } from '../../items/script';
import { cn } from '../../lib/utils';
import {
  defaultTimelineTracks,
  type TimelineTracks,
  type TrackKind,
} from '../../timelineTracks';
import { Button } from '../ui/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import type { AgentMark } from './agents';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  CommentIcon,
  EyeOffIcon,
  KeyframeIcon,
  LayersIcon,
  MinusIcon,
  PlusIcon,
  ReviewIcon,
} from './icons';

/** How far, in pixels, a keyframe has to be dragged before it moves. */
const DRAG_THRESHOLD = 3;

/** The most bars a waveform is drawn with, when the timeline isn't zoomed. */
const WAVEFORM_COLUMNS = 1200;

/** The height of a track row before it is built, as its track draws it. */
const ROW_HEIGHT = { video: '4rem', other: '1.5rem' };

/** How far beyond the timeline's view rows are built, to be ready to scroll. */
const ROW_MARGIN = '200px';

/** How wide, in pixels, a clip has to be before its waveform is decoded. */
const WAVEFORM_MIN_WIDTH = 24;

const ZOOM_STEP = 1.5;
/** How far the timeline zooms in, as a multiple of the whole animation. */
const MAX_ZOOM = 64;

/** How close, in pixels, a dragged keyframe or clip end snaps to a beat. */
const SNAP_DISTANCE = 8;

/** The part of the animation the timeline shows, in frames. */
interface View {
  start: number;
  span: number;
}

/** The beats of each sound, found once per sound. */
const beatCache = new WeakMap<AudioData, number[]>();

/** Where the beats of a sound are, in seconds into it. */
function beatsOf(data: AudioData): number[] {
  let beats = beatCache.get(data);
  if (!beats) {
    beats =
      data.duration > 0 ? analyzeSound(data.peaks, data.duration).beats : [];
    beatCache.set(data, beats);
  }
  return beats;
}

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

/** Which part of a clip is being dragged. */
type ClipPart = 'start' | 'end' | 'move';

interface ClipDrag {
  item: string;
  part: ClipPart;
  pointer: number;
  startX: number;
  /** The item as it was when the drag started. */
  origin: EditorItem;
  /** The width of the track, in pixels, when the drag started. */
  width: number;
  moved: boolean;
}

/** How a kind of track is named and colored. */
interface TrackStyle {
  label: string;
  dot: string;
  track: string;
  selected: string;
  text: string;
  /** The bar that shows when an item is on screen. */
  clip: string;
}

const TRACKS: Record<TrackKind, TrackStyle> = {
  comments: {
    label: 'Comments',
    dot: 'bg-orange-500',
    track: 'bg-orange-500/10',
    selected: 'bg-orange-500/25',
    text: 'text-orange-600 dark:text-orange-400',
    clip: 'border-orange-500/70 bg-orange-500/30',
  },
  scenes: {
    label: 'Scenes',
    dot: 'bg-primary',
    track: 'bg-primary/8',
    selected: 'bg-primary/16',
    text: 'text-primary',
    clip: 'border-primary/60 bg-primary/20',
  },
  captions: {
    label: 'Captions',
    dot: 'bg-lime-500',
    track: 'bg-lime-500/10',
    selected: 'bg-lime-500/20',
    text: 'text-lime-700 dark:text-lime-300',
    clip: 'border-lime-500/70 bg-lime-500/30',
  },
  audio: {
    label: 'Audio',
    dot: 'bg-emerald-500',
    track: 'bg-emerald-500/10',
    selected: 'bg-emerald-500/20',
    text: 'text-emerald-600 dark:text-emerald-400',
    clip: 'border-emerald-500/60 bg-emerald-500/25',
  },
  shapes: {
    label: 'Shapes',
    dot: 'bg-sky-500',
    track: 'bg-sky-500/10',
    selected: 'bg-sky-500/25',
    text: 'text-sky-600 dark:text-sky-400',
    clip: 'border-sky-500/70 bg-sky-500/30',
  },
  text: {
    label: 'Text',
    dot: 'bg-amber-500',
    track: 'bg-amber-500/10',
    selected: 'bg-amber-500/25',
    text: 'text-amber-600 dark:text-amber-400',
    clip: 'border-amber-500/70 bg-amber-500/30',
  },
  images: {
    label: 'Images',
    dot: 'bg-violet-500',
    track: 'bg-violet-500/10',
    selected: 'bg-violet-500/25',
    text: 'text-violet-600 dark:text-violet-400',
    clip: 'border-violet-500/70 bg-violet-500/30',
  },
  video: {
    label: 'Video',
    dot: 'bg-rose-500',
    track: 'bg-rose-500/10',
    selected: 'bg-rose-500/25',
    text: 'text-rose-600 dark:text-rose-400',
    clip: 'border-rose-500/70 bg-rose-500/30',
  },
};

function labelOf(item: EditorItem, kind: TrackKind) {
  return kind === 'comments'
    ? String(item.values.text || item.values.name || item.name)
    : item.name;
}

/** The track an item goes on, from the node its type makes. */
function trackOf(type: ItemType | undefined): TrackKind {
  if (type?.annotation) return 'comments';
  if (type?.type === 'captions') return 'captions';
  switch (type?.node) {
    case 'Txt':
    case 'TextBox':
      return 'text';
    case 'Img':
      return 'images';
    case 'Video':
      return 'video';
    case 'Audio':
      return 'audio';
    default:
      return 'shapes';
  }
}

/** Adds a kind to a list, or takes it out. */
function setIn(list: TrackKind[], kind: TrackKind, included: boolean) {
  const rest = list.filter(other => other !== kind);
  return included ? [...rest, kind] : rest;
}

/**
 * The timeline: the scenes, the project's audio and the items of the current
 * scene, each kind on its own color-coded track.
 *
 * @remarks
 * Clicking or dragging a track seeks. The Tracks menu shows or hides each kind
 * and the keyframes, and each track's header collapses it or moves it up or
 * down. Clicking a keyframe selects it and goes to its frame, and dragging it
 * moves it. Delete or Backspace removes the selected keyframe.
 *
 * Each item's row has a clip bar for when it shows. Dragging either end of
 * the bar trims the clip, and dragging its middle moves the clip, with its
 * keyframes.
 *
 * The zoom buttons, or Ctrl or Cmd with the wheel, zoom in, and Shift with the
 * wheel scrolls. Sounds show their beats, and a dragged keyframe, clip end or
 * whole clip snaps to the playhead, the scene's ends, the other clips' ends,
 * or the nearest beat or caption start, unless Alt is held. A line shows
 * where it snapped. With an item selected, S splits it at the playhead, and [ and ] (or Q
 * and W) trim its start or end to the playhead.
 */
export function Timeline({
  player,
  project,
  scenes,
  scene,
  store,
  itemTypes,
  tracks,
  onTracksChange,
  selectedId,
  selectedKeyframe,
  onSelect,
  onSelectKeyframe,
  onHover,
  agentMarks = [],
  collapsed = false,
  onCollapsedChange,
  transport,
  options,
}: {
  player: Player;
  project: Project;
  scenes: Scene[];
  /** The scene that is playing, whose items get rows. */
  scene: Scene | null;
  store: ItemsStore;
  itemTypes: ItemType[];
  tracks: TimelineTracks;
  onTracksChange: (change: Partial<TimelineTracks>) => void;
  selectedId: string | null;
  selectedKeyframe: string | null;
  onSelect: (id: string | null) => void;
  onSelectKeyframe: (item: string, keyframe: string | null) => void;
  /** Tells which item the pointer is over, so the canvas can outline it. */
  onHover?: (id: string | null) => void;
  /** Items agents are working on now, ringed in each agent's color. */
  agentMarks?: AgentMark[];
  /** Whether the timeline is folded down to its header. */
  collapsed?: boolean;
  /** Without it, the timeline has no button to fold it. */
  onCollapsedChange?: (collapsed: boolean) => void;
  transport?: React.ReactNode;
  options?: React.ReactNode;
}) {
  // The playheads follow the frame on their own, so the timeline doesn't
  // re-render on every frame of playback.
  const duration = Math.max(useSubscribableValue(player.onDurationChanged), 1);
  const [drag, setDrag] = useState<KeyframeDrag | null>(null);
  const clipDrag = useRef<ClipDrag | null>(null);
  /** Where a drag snapped, shown as a guide line on every row. */
  const [snapLine, setSnapLine] = useState<number | null>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const [tracksBox, setTracksBox] = useState<HTMLDivElement | null>(null);
  const markOf = (id: string) => agentMarks.find(mark => mark.id === id);
  const audio = useAudioData(player, project.audio);

  // The topmost item comes first, as in the layers list.
  const items = scene
    ? store.items
        .filter(item => item.scene === scene.name && item.type !== SCRIPT_TYPE)
        .reverse()
    : [];
  const kindOf = (item: EditorItem) =>
    trackOf(itemTypes.find(type => type.type === item.type));
  const itemsOf = (kind: TrackKind) =>
    items.filter(item => kindOf(item) === kind);
  const rowsOf = (list: EditorItem[]) => {
    const firsts = takes(items);
    const rows = new Map<string, EditorItem[]>();
    for (const item of list) {
      const first = playsSound(itemTypes.find(type => type.type === item.type))
        ? (firsts.get(item.id) ?? item.id)
        : item.id;
      rows.set(first, [...(rows.get(first) ?? []), item]);
    }
    return [...rows.values()].map(parts =>
      parts.sort((a, b) => clipStart(a) - clipStart(b)),
    );
  };
  const sceneStart = scene?.firstFrame ?? 0;
  const sceneLength = scene ? Math.max(scene.lastFrame - sceneStart, 0) : 0;
  const codes = useCodeElements();
  const codeScenes = items
    .filter(
      item =>
        !item.hidden &&
        itemTypes.find(type => type.type === item.type)?.sandboxed,
    )
    .flatMap(item => {
      const clip = clipOf(item, sceneLength);
      return knownCodeScenes(codes, item.id)
        .filter(code => clip.start + code.start < clip.end)
        .map((code, index) => ({
          key: `${item.id}:${code.at}`,
          name: code.name,
          first: sceneStart + clip.start + code.start,
          last: sceneStart + Math.min(clip.start + code.end, clip.end),
          transition:
            index > 0
              ? player.status.secondsToFrames(
                  transitionSeconds(code.transition),
                )
              : 0,
        }));
    });

  /** The kinds that have something to show. */
  const available = new Set<TrackKind>(['scenes']);
  if (audio && audio.duration > 0) available.add('audio');
  for (const item of items) available.add(kindOf(item));
  const shown = tracks.order.filter(
    kind => available.has(kind) && !tracks.hidden.includes(kind),
  );
  const hiddenCount = tracks.order.filter(
    kind => available.has(kind) && tracks.hidden.includes(kind),
  ).length;

  /** Moves a track above or below the next shown one. */
  const move = (kind: TrackKind, direction: -1 | 1) => {
    const neighbor = shown[shown.indexOf(kind) + direction];
    if (!neighbor) return;
    const order = tracks.order.filter(other => other !== kind);
    order.splice(order.indexOf(neighbor) + (direction > 0 ? 1 : 0), 0, kind);
    onTracksChange({ order });
  };

  // Zoomed in, the timeline shows `span` frames from `start`.
  const [zoom, setZoom] = useState(1);
  const [viewStart, setViewStart] = useState(0);
  const span = duration / zoom;
  const view: View = {
    start: Math.min(Math.max(viewStart, 0), Math.max(duration - span, 0)),
    span,
  };

  /** Zooms to `next`, keeping the frame `anchor` where it is. */
  const zoomTo = (next: number, anchor?: number) => {
    const clamped = Math.min(Math.max(next, 1), MAX_ZOOM);
    const at = anchor ?? view.start + view.span / 2;
    const ratio = (at - view.start) / view.span;
    const nextSpan = duration / clamped;
    setZoom(clamped);
    setViewStart(
      Math.min(Math.max(at - ratio * nextSpan, 0), duration - nextSpan),
    );
  };
  const zoomStep = (factor: number) => {
    const playhead = player.onFrameChanged.current;
    const shown = playhead >= view.start && playhead <= view.start + view.span;
    zoomTo(zoom * factor, shown ? playhead : undefined);
  };

  const percent = (value: number) =>
    `${((Math.min(Math.max(value, 0), duration) - view.start) / view.span) * 100}%`;

  /** The frame under the pointer, on the shown part of the timeline. */
  const frameAt = (clientX: number, element: HTMLElement) => {
    const rect = element.getBoundingClientRect();
    const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    return Math.round(view.start + Math.min(Math.max(ratio, 0), 1) * view.span);
  };

  // While playing zoomed in, the view turns the page when the playhead
  // leaves it.
  const turnPage = useEffectEvent((frame: number) => {
    if (view.span >= duration || player.onStateChanged.current.paused) return;
    if (frame < view.start || frame > view.start + view.span) {
      setViewStart(frame);
    }
  });
  useEffect(
    () => player.onFrameChanged.subscribe(frame => turnPage(frame)),
    [player],
  );

  // Ctrl or Cmd with the wheel zooms around the pointer; the wheel sideways,
  // or with Shift, scrolls a zoomed timeline.
  const wheel = useEffectEvent((event: WheelEvent, element: HTMLElement) => {
    const track = element.querySelector<HTMLElement>(
      '[data-slot="timeline-ruler"]',
    );
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const rect = track?.getBoundingClientRect();
      const anchor = rect
        ? view.start +
          ((event.clientX - rect.left) / Math.max(rect.width, 1)) * view.span
        : undefined;
      zoomTo(
        (view.span > 0 ? duration / view.span : 1) *
          Math.exp(-event.deltaY * 0.002),
        anchor,
      );
      return;
    }
    const sideways = event.shiftKey ? event.deltaY : event.deltaX;
    if (!sideways || view.span >= duration) return;
    event.preventDefault();
    const width = track?.getBoundingClientRect().width ?? 1;
    setViewStart(view.start + (sideways / Math.max(width, 1)) * view.span);
  });
  useEffect(() => {
    const element = tracksRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => wheel(event, element);
    element.addEventListener('wheel', onWheel, { passive: false });
    return () => element.removeEventListener('wheel', onWheel);
  }, []);

  /**
   * The frames of the current scene a dragged keyframe or clip snaps to: the
   * playhead, the scene's start and end, where the other items' clips start
   * and end, the beats of the project's audio and of the scene's videos, and
   * where its caption lines start. `except` is the item being dragged, whose
   * own clip isn't a target.
   */
  const snapFrames = (except?: string) => {
    const fps = player.status.fps;
    const frames: number[] = [player.status.frame - sceneStart, 0, sceneLength];
    for (const item of items) {
      if (item.id === except || !item.clip) continue;
      frames.push(item.clip.start, item.clip.end);
    }
    if (audio && audio.duration > 0) {
      const offset = project.meta.getFullPreviewSettings().audioOffset;
      for (const beat of beatsOf(audio)) {
        frames.push(Math.round((offset + beat) * fps) - sceneStart);
      }
    }
    for (const item of items) {
      const kind = kindOf(item);
      if (kind === 'captions') {
        for (const cue of parseCues(item.values.cues)) {
          frames.push(Math.round(cue.start * fps));
        }
      } else if (kind === 'video' && typeof item.values.src === 'string') {
        const sound = item.values.src ? latestClipSound(item.values.src) : null;
        if (!sound || sound.data.duration <= 0) continue;
        const clip = clipOf(item, sceneLength);
        const start = Number(item.values.start ?? 0);
        for (const beat of beatsOf(sound.data)) {
          const frame =
            clip.start + Math.round((sound.from + beat - start) * fps);
          if (frame >= clip.start && frame <= clip.end) frames.push(frame);
        }
      }
    }
    return frames.filter(frame => frame >= 0 && frame <= sceneLength);
  };

  /**
   * The nearest frame to snap to among `frames`, within a few pixels, and how
   * far away it is, or `null` when none is that close or Alt is held.
   */
  const snapTarget = (
    frames: number[],
    targets: number[],
    width: number,
    event: { altKey: boolean },
  ) => {
    if (event.altKey || width <= 0) return null;
    let best: { from: number; to: number } | null = null;
    let distance = (SNAP_DISTANCE / width) * view.span;
    for (const frame of frames) {
      for (const target of targets) {
        if (Math.abs(target - frame) <= distance) {
          best = { from: frame, to: target };
          distance = Math.abs(target - frame);
        }
      }
    }
    return best;
  };

  /**
   * `frame` moved to the playhead, a clip's edge, or the nearest beat or
   * caption start, within a few pixels, unless Alt is held. Shows a guide
   * line where it snapped.
   */
  const snapped = (
    frame: number,
    width: number,
    event: { altKey: boolean },
    except?: string,
  ) => {
    const target = snapTarget([frame], snapFrames(except), width, event);
    setSnapLine(target?.to ?? null);
    return target?.to ?? frame;
  };

  const toSceneFrame = (global: number) =>
    Math.min(Math.max(global - sceneStart, 0), sceneLength);

  const startDrag = (
    event: React.PointerEvent<HTMLButtonElement>,
    item: EditorItem,
    keyframe: { id: string; frame: number },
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
    if (!drag || drag.pointer !== event.pointerId || !tracksRef.current) {
      return;
    }
    const moved =
      drag.moved || Math.abs(event.clientX - drag.startX) > DRAG_THRESHOLD;
    if (!moved) return;
    const track = tracksRef.current.querySelector<HTMLElement>(
      '[data-slot="keyframe-track"]',
    );
    if (!track) return;
    setDrag({
      ...drag,
      moved,
      frame: snapped(
        toSceneFrame(frameAt(event.clientX, track)),
        track.getBoundingClientRect().width,
        event,
      ),
    });
  };

  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.pointer !== event.pointerId) return;
    setDrag(null);
    setSnapLine(null);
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
    keyframe: { id: string; frame: number },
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

  const typeOf = (item: EditorItem) =>
    itemTypes.find(type => type.type === item.type);

  /** Trims or moves a clip by some frames from where it was. */
  const changeClip = (item: EditorItem, part: ClipPart, frames: number) => {
    const clip = clipOf(item, sceneLength);
    const changed =
      part === 'move'
        ? withClipMoved(item, frames, sceneLength)
        : withClipTrimmed(
            item,
            typeOf(item),
            part,
            clip[part] + frames,
            sceneLength,
            value => player.status.framesToSeconds(value),
          );
    store.edit(item.id, () => changed, `clip:${item.id}`);
  };

  const startClipDrag = (
    event: React.PointerEvent<HTMLElement>,
    item: EditorItem,
    part: ClipPart,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    onSelect(item.id);
    const track = event.currentTarget.closest<HTMLElement>(
      '[data-slot="keyframe-track"]',
    );
    event.currentTarget.setPointerCapture(event.pointerId);
    clipDrag.current = {
      item: item.id,
      part,
      pointer: event.pointerId,
      startX: event.clientX,
      origin: item,
      width: track?.getBoundingClientRect().width ?? 0,
      moved: false,
    };
  };

  const moveClipDrag = (event: React.PointerEvent<HTMLElement>) => {
    const current = clipDrag.current;
    if (!current || current.pointer !== event.pointerId || !current.width) {
      return;
    }
    const distance = event.clientX - current.startX;
    if (!current.moved && Math.abs(distance) <= DRAG_THRESHOLD) return;
    current.moved = true;
    let frames = Math.round((distance * view.span) / current.width);
    const clip = clipOf(current.origin, sceneLength);
    if (current.part === 'move') {
      // Either end of a moved clip snaps, whichever is nearer a target.
      const target = snapTarget(
        [clip.start + frames, clip.end + frames],
        snapFrames(current.item),
        current.width,
        event,
      );
      setSnapLine(target?.to ?? null);
      if (target) frames += target.to - target.from;
    } else {
      // The end being dragged snaps, as keyframes do.
      const from = clip[current.part];
      frames =
        snapped(from + frames, current.width, event, current.item) - from;
    }
    changeClip(current.origin, current.part, frames);
  };

  const endClipDrag = (event: React.PointerEvent<HTMLElement>) => {
    const current = clipDrag.current;
    if (!current || current.pointer !== event.pointerId) return;
    clipDrag.current = null;
    setSnapLine(null);
    // Clicking the middle of a clip goes to that frame, as the track does.
    if (!current.moved && current.part === 'move') {
      const track = event.currentTarget.closest<HTMLElement>(
        '[data-slot="keyframe-track"]',
      );
      if (track) player.requestSeek(frameAt(event.clientX, track));
    }
  };

  /** The arrow keys move an end of a clip one frame, or ten with Shift. */
  const nudgeClip = (
    event: React.KeyboardEvent<HTMLElement>,
    item: EditorItem,
    part: ClipPart,
  ) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const step =
      (event.shiftKey ? 10 : 1) * (event.key === 'ArrowLeft' ? -1 : 1);
    changeClip(item, part, step);
  };

  const clipBar = (item: EditorItem, kind: TrackKind) => {
    const clip = clipOf(item, sceneLength);
    const text = kind === 'comments' ? labelOf(item, kind) : '';
    const handle = (part: 'start' | 'end') => (
      <button
        aria-label={`${part === 'start' ? 'Start' : 'End'} of ${item.name}`}
        className={cn(
          'absolute inset-y-0 w-2 cursor-ew-resize touch-none rounded-sm outline-none hover:bg-foreground/20 focus-visible:bg-foreground/20 focus-visible:ring-2 focus-visible:ring-ring',
          part === 'start' ? 'start-0' : 'end-0',
        )}
        onKeyDown={event => nudgeClip(event, item, part)}
        onPointerCancel={endClipDrag}
        onPointerDown={event => startClipDrag(event, item, part)}
        onPointerMove={moveClipDrag}
        onPointerUp={endClipDrag}
        title={`Frame ${clip[part]}`}
        type="button"
      />
    );
    const speed = speedOf(item.values);
    return (
      <div
        className={cn(
          'absolute inset-y-0.5 cursor-grab touch-none rounded-sm border active:cursor-grabbing',
          TRACKS[kind].clip,
          item.id === selectedId && 'ring-2 ring-primary',
        )}
        data-slot="clip"
        key={item.id}
        onPointerCancel={endClipDrag}
        onPointerDown={event => startClipDrag(event, item, 'move')}
        onPointerMove={moveClipDrag}
        onPointerUp={endClipDrag}
        style={{
          left: percent(sceneStart + clip.start),
          width: `calc(${percent(sceneStart + clip.end)} - ${percent(sceneStart + clip.start)})`,
        }}
        title={text || undefined}
      >
        {text && (
          <span
            className={cn(
              'pointer-events-none absolute inset-0 truncate px-2 text-[11px] leading-[18px]',
              TRACKS[kind].text,
            )}
          >
            {text}
          </span>
        )}
        {(kind === 'video' || kind === 'audio') &&
          typeof item.values.src === 'string' && (
            <ClipWaveform
              className={TRACKS[kind].text}
              detail={zoom}
              length={
                player.status.framesToSeconds(clip.end - clip.start) *
                speedOf(item.values)
              }
              source={item.values.src}
              start={Number(item.values.start ?? 0)}
            />
          )}
        {(kind === 'video' || kind === 'audio') && speed !== 1 && (
          <span className="pointer-events-none absolute top-0.5 left-2 rounded bg-black/70 px-1 text-[10px] text-white">
            {speed === 0 ? 'Still' : `${speed}×`}
          </span>
        )}
        {handle('start')}
        {handle('end')}
      </div>
    );
  };

  const commentType = itemTypes.find(type => type.type === 'comment');
  /** Adds a comment at the playhead, two seconds long, to type into. */
  const addComment = () => {
    if (!scene || !commentType) return;
    const length = Math.max(sceneLength, 1);
    const start = Math.min(
      Math.max(player.playback.frame - sceneStart, 0),
      length - 1,
    );
    const end = Math.min(start + player.status.secondsToFrames(2), length);
    const id = store.add(commentType, scene.name, 'front');
    store.update(id, { clip: { start, end: Math.max(end, start + 1) } });
    onSelect(id);
  };

  // What an agent handed back to look at, in timeline order.
  const reviews = items
    .filter(item => item.type === 'review')
    .sort(
      (a, b) => clipOf(a, sceneLength).start - clipOf(b, sceneLength).start,
    );
  /** Plays the next place to look at after the playhead, from its start. */
  const lookAtNext = () => {
    if (reviews.length === 0) return;
    const now = player.playback.frame - sceneStart;
    const current = reviews.findIndex(item => item.id === selectedId);
    const next =
      current >= 0
        ? reviews[(current + 1) % reviews.length]
        : (reviews.find(item => clipOf(item, sceneLength).start > now) ??
          reviews[0]);
    onSelect(next.id);
    player.requestSeek(sceneStart + clipOf(next, sceneLength).start);
    player.togglePlayback(true);
  };

  const seekOnTrack = (event: React.PointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    player.requestSeek(frameAt(event.clientX, event.currentTarget));
  };

  const sceneSpan = (
    <div
      className="pointer-events-none absolute inset-y-0 rounded-md bg-foreground/5"
      style={{
        left: percent(sceneStart),
        width: `calc(${percent(sceneStart + sceneLength)} - ${percent(sceneStart)})`,
      }}
    />
  );

  const itemRow = (parts: EditorItem[], kind: TrackKind) => {
    const item = parts.find(part => part.id === selectedId) ?? parts[0];
    return (
      <Row
        indent
        key={parts[0].id}
        label={labelOf(item, kind)}
        mark={markOf(item.id)}
        onHover={hovered => onHover?.(hovered ? item.id : null)}
        onLabelClick={() => {
          onSelect(item.id);
          // An item can only be seen while its clip plays, so picking it
          // outside its clip goes to where it starts.
          if (!showsAt(item, player.playback.frame - sceneStart)) {
            player.requestSeek(sceneStart + clipOf(item, sceneLength).start);
          }
        }}
        selected={item.id === selectedId}
      >
        <div
          className={cn(
            'relative w-full cursor-pointer overflow-hidden rounded-md',
            // Videos are taller, to show their sound.
            kind === 'video' ? 'h-16' : 'h-6',
            item.id === selectedId ? TRACKS[kind].selected : TRACKS[kind].track,
          )}
          style={
            markOf(item.id)
              ? { boxShadow: `0 0 0 2px ${markOf(item.id)!.color}` }
              : undefined
          }
          data-slot="keyframe-track"
          onPointerDown={event => {
            if (event.button !== 0) return;
            const frame =
              frameAt(event.clientX, event.currentTarget) - sceneStart;
            onSelect((parts.find(part => showsAt(part, frame)) ?? item).id);
            seekOnTrack(event);
          }}
        >
          {sceneSpan}
          {kind === 'captions' ? (
            <CueBlocks
              className={TRACKS.captions.clip}
              cues={parseCues(item.values.cues)}
              fps={player.status.fps}
              onSeek={frame => {
                onSelect(item.id);
                player.requestSeek(sceneStart + frame);
              }}
              percent={frame => percent(sceneStart + frame)}
            />
          ) : (
            parts.map(part => clipBar(part, kind))
          )}
          <Playhead player={player} view={view} />
          {snapLine !== null && (
            <div
              className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-primary"
              data-slot="snap-line"
              style={{ left: percent(sceneStart + snapLine) }}
            />
          )}
          {tracks.keyframes &&
            parts.flatMap(item =>
              (item.keyframes ?? []).map(keyframe => {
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
                    style={{ left: percent(sceneStart + at) }}
                    title={`Frame ${at}`}
                    type="button"
                  >
                    <KeyframeIcon filled />
                  </button>
                );
              }),
            )}
        </div>
      </Row>
    );
  };

  /**
   * A strip with every keyframe of a track, so a collapsed track still shows
   * where things happen.
   */
  const keyframeStrip = (kind: TrackKind) => {
    const frames = itemsOf(kind).flatMap(item =>
      (item.keyframes ?? []).map(keyframe => keyframe.frame),
    );
    return (
      <div
        className={cn(
          'relative h-3 w-full cursor-pointer overflow-hidden rounded-md',
          TRACKS[kind].track,
        )}
        onPointerDown={seekOnTrack}
      >
        {sceneSpan}
        {tracks.keyframes &&
          [...new Set(frames)].map(at => (
            <div
              className={cn(
                'pointer-events-none absolute inset-y-0.5 w-0.5 -translate-x-1/2 rounded-full',
                TRACKS[kind].dot,
              )}
              key={at}
              style={{ left: percent(sceneStart + at) }}
            />
          ))}
        <Playhead player={player} view={view} />
      </div>
    );
  };

  const content = (kind: TrackKind, collapsed: boolean) => {
    switch (kind) {
      case 'scenes':
        return (
          <Ruler
            compact={collapsed}
            duration={duration}
            frameAt={frameAt}
            percent={percent}
            player={player}
            codeScenes={codeScenes}
            scene={scene}
            scenes={scenes}
            view={view}
          />
        );
      case 'audio': {
        // Without the project's own sound, the track holds audio items.
        if (!audio) return keyframeStrip(kind);
        const start = player.status.secondsToFrames(
          project.meta.getFullPreviewSettings().audioOffset,
        );
        const end = start + player.status.secondsToFrames(audio.duration);
        return (
          <div
            className={cn(
              'relative w-full cursor-pointer overflow-hidden rounded-md',
              collapsed ? 'h-3' : 'h-14',
              TRACKS.audio.track,
            )}
            onPointerDown={seekOnTrack}
          >
            <Waveform
              beats={!collapsed}
              className={TRACKS.audio.text}
              data={audio}
              detail={zoom}
              left={percent(start)}
              width={`calc(${percent(end)} - ${percent(start)})`}
            />
            <Playhead player={player} view={view} />
          </div>
        );
      }
      default:
        return keyframeStrip(kind);
    }
  };

  return (
    <div
      className="flex h-full select-none flex-col gap-1 overflow-hidden py-2"
      data-slot="timeline"
    >
      <div className="@container grid shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-2 px-4">
        <div className="flex min-w-0 items-center gap-2 overflow-hidden">
          {onCollapsedChange && (
            <Button
              aria-expanded={!collapsed}
              aria-label={collapsed ? 'Show the timeline' : 'Fold the timeline'}
              className="-ms-2"
              onClick={() => onCollapsedChange(!collapsed)}
              size="icon-xs"
              title={collapsed ? 'Show the timeline' : 'Fold the timeline'}
              variant="ghost"
            >
              <ChevronDownIcon
                className={cn(
                  'transition-transform',
                  collapsed && 'rotate-180',
                )}
              />
            </Button>
          )}
          {scenes.length > 1 && (
            <SegmentedControl aria-label="Scenes" role="group" size="sm">
              {scenes.map(other => {
                const current = other.name === scene?.name;
                return (
                  <SegmentedControlItem
                    aria-pressed={current}
                    data-pressed={current ? '' : undefined}
                    key={other.name}
                    onClick={() => player.requestSeek(other.firstFrame)}
                  >
                    {other.name}
                  </SegmentedControlItem>
                );
              })}
            </SegmentedControl>
          )}
          <TracksMenu
            available={available}
            onChange={onTracksChange}
            tracks={tracks}
          />
          {hiddenCount > 0 && (
            <span className="text-muted-foreground text-xs @max-4xl:hidden">
              {hiddenCount} hidden
            </span>
          )}
          {commentType && scene && (
            <Button
              aria-label="Comment"
              onClick={addComment}
              size="xs"
              title="Add a comment at the playhead, for you or an agent to act on"
              variant="ghost"
            >
              <CommentIcon />
              <span className="@max-4xl:hidden">Comment</span>
            </Button>
          )}
          {reviews.length > 0 && (
            <Button
              onClick={lookAtNext}
              size="xs"
              title="Play the next place an agent asked you to look at"
              variant="outline"
            >
              <ReviewIcon />
              {reviews.length} to look at
            </Button>
          )}
        </div>
        <div className="flex items-center justify-center gap-3">
          {transport}
        </div>
        <div className="flex min-w-0 items-center justify-end gap-2">
          <div
            className="flex items-center gap-0.5 @max-xl:hidden"
            title="Zoom with Ctrl or Cmd and the wheel; scroll with Shift and the wheel"
          >
            <Button
              aria-label="Zoom out"
              onClick={() => zoomStep(1 / ZOOM_STEP)}
              size="icon-xs"
              variant="ghost"
            >
              <MinusIcon />
            </Button>
            <span className="w-10 text-center text-muted-foreground text-xs tabular-nums @max-4xl:hidden">
              {new Intl.NumberFormat(undefined, {
                maximumFractionDigits: 1,
              }).format(zoom)}
              x
            </span>
            <Button
              aria-label="Zoom in"
              onClick={() => zoomStep(ZOOM_STEP)}
              size="icon-xs"
              variant="ghost"
            >
              <PlusIcon />
            </Button>
            <Button
              className={cn(
                zoom > 1 ? undefined : 'invisible',
                '@max-4xl:hidden',
              )}
              onClick={() => zoomTo(1)}
              size="xs"
              variant="ghost"
            >
              Fit
            </Button>
          </div>
          {options}
        </div>
      </div>
      <div
        className="scroll-fade flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto"
        hidden={collapsed}
        ref={element => {
          tracksRef.current = element;
          setTracksBox(element);
        }}
      >
        {shown.map((kind, index) => {
          const collapsed = tracks.collapsed.includes(kind);
          const groupItems = kind === 'scenes' ? null : itemsOf(kind);
          return (
            <div className="flex shrink-0 flex-col gap-1" key={kind}>
              <TrackHeader
                collapsed={collapsed}
                count={groupItems ? rowsOf(groupItems).length : undefined}
                isFirst={index === 0}
                isLast={index === shown.length - 1}
                kind={kind}
                onHide={() =>
                  onTracksChange({ hidden: setIn(tracks.hidden, kind, true) })
                }
                onMove={direction => move(kind, direction)}
                onToggle={() =>
                  onTracksChange({
                    collapsed: setIn(tracks.collapsed, kind, !collapsed),
                  })
                }
              >
                {content(kind, collapsed)}
              </TrackHeader>
              {!collapsed &&
                groupItems &&
                rowsOf(groupItems).map(parts => (
                  <LazyRow
                    height={
                      kind === 'video' ? ROW_HEIGHT.video : ROW_HEIGHT.other
                    }
                    key={parts[0].id}
                    root={tracksBox}
                  >
                    {itemRow(parts, kind)}
                  </LazyRow>
                ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A track row that is only built once it scrolls near the timeline's view,
 * so a project with many items opens without drawing rows no one sees. Until
 * then it keeps the row's height, so the scrollbar stays true.
 */
function LazyRow({
  height,
  root,
  children,
}: {
  height: string;
  root: HTMLElement | null;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const near = useShown(box, 0, { root, margin: ROW_MARGIN });
  const [seen, setSeen] = useState(false);
  if (near && !seen) setSeen(true);
  return (
    <div className="shrink-0" ref={box} style={seen ? undefined : { height }}>
      {seen && children}
    </div>
  );
}

/** The menu that shows or hides each kind of track, and the keyframes. */
function TracksMenu({
  tracks,
  available,
  onChange,
}: {
  tracks: TimelineTracks;
  available: Set<TrackKind>;
  onChange: (change: Partial<TimelineTracks>) => void;
}) {
  return (
    <Menu>
      <MenuTrigger
        aria-label="Tracks"
        render={<Button size="xs" variant="ghost" />}
      >
        <LayersIcon />
        <span className="@max-4xl:hidden">Tracks</span>
      </MenuTrigger>
      <MenuPopup>
        {tracks.order.map(kind => (
          <MenuCheckboxItem
            checked={!tracks.hidden.includes(kind)}
            key={kind}
            onCheckedChange={checked =>
              onChange({ hidden: setIn(tracks.hidden, kind, !checked) })
            }
          >
            <span className={cn('size-2 rounded-full', TRACKS[kind].dot)} />
            {TRACKS[kind].label}
            {!available.has(kind) && (
              <span className="ms-auto ps-3 text-muted-foreground text-xs">
                None yet
              </span>
            )}
          </MenuCheckboxItem>
        ))}
        <MenuSeparator />
        <MenuCheckboxItem
          checked={tracks.keyframes}
          onCheckedChange={keyframes => onChange({ keyframes })}
        >
          Keyframes
        </MenuCheckboxItem>
        <MenuSeparator />
        <MenuItem onClick={() => onChange(defaultTimelineTracks)}>
          Reset tracks
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/**
 * A track's name, with buttons to collapse it, move it and hide it, and the
 * track itself beside it.
 */
function TrackHeader({
  kind,
  count,
  collapsed,
  isFirst,
  isLast,
  onToggle,
  onMove,
  onHide,
  children,
}: {
  kind: TrackKind;
  /** How many items the track holds, for item tracks. */
  count?: number;
  collapsed: boolean;
  isFirst: boolean;
  isLast: boolean;
  onToggle: () => void;
  onMove: (direction: -1 | 1) => void;
  onHide: () => void;
  children: React.ReactNode;
}) {
  const { label, dot } = TRACKS[kind];
  return (
    <div className="grid shrink-0 grid-cols-[10rem_1fr] items-center gap-2 px-4">
      <div className="group/track relative flex min-w-0 items-center">
        <button
          aria-expanded={!collapsed}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 rounded-sm text-start font-medium text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={onToggle}
          title={collapsed ? `Expand ${label}` : `Collapse ${label}`}
          type="button"
        >
          <ChevronDownIcon
            className={cn(
              'size-3 shrink-0 text-muted-foreground transition-transform',
              collapsed && '-rotate-90',
            )}
          />
          <span className={cn('size-2 shrink-0 rounded-full', dot)} />
          <span className="truncate">{label}</span>
          {count !== undefined && (
            <span className="text-muted-foreground tabular-nums">{count}</span>
          )}
        </button>
        <div className="absolute inset-y-0 end-0 flex items-center bg-background opacity-0 transition-opacity focus-within:opacity-100 group-hover/track:opacity-100">
          <Button
            aria-label={`Move ${label} up`}
            className={cn(isFirst && 'invisible')}
            onClick={() => onMove(-1)}
            size="icon-xs"
            title="Move up"
            variant="ghost"
          >
            <ArrowUpIcon />
          </Button>
          <Button
            aria-label={`Move ${label} down`}
            className={cn(isLast && 'invisible')}
            onClick={() => onMove(1)}
            size="icon-xs"
            title="Move down"
            variant="ghost"
          >
            <ArrowDownIcon />
          </Button>
          <Button
            aria-label={`Hide ${label}`}
            onClick={onHide}
            size="icon-xs"
            title="Hide, and show it again from Tracks"
            variant="ghost"
          >
            <EyeOffIcon />
          </Button>
        </div>
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** A label column and a track, so every track lines up with the ruler. */
function Row({
  label,
  mark,
  selected,
  indent,
  onLabelClick,
  onHover,
  children,
}: {
  label: string;
  mark?: AgentMark;
  selected?: boolean;
  /** Called as the pointer enters and leaves the row. */
  onHover?: (hovered: boolean) => void;
  /** Sets the label in, under its track's header. */
  indent?: boolean;
  onLabelClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="grid shrink-0 grid-cols-[10rem_1fr] items-center gap-2 px-4"
      onPointerEnter={onHover && (() => onHover(true))}
      onPointerLeave={onHover && (() => onHover(false))}
    >
      {onLabelClick ? (
        <button
          className={cn(
            'cursor-pointer truncate rounded-sm py-0.5 pe-1 text-start text-xs hover:text-foreground',
            indent && 'ps-4.5',
            selected
              ? 'bg-accent font-medium text-foreground'
              : 'text-muted-foreground',
          )}
          onClick={onLabelClick}
          type="button"
        >
          {mark && (
            <span
              className="me-1.5 inline-block size-2 rounded-full align-middle"
              style={{ background: mark.color }}
              title={`${mark.label} is working on this`}
            />
          )}
          {label}
        </button>
      ) : (
        <span
          className={cn(
            'truncate text-muted-foreground text-xs',
            indent && 'ps-4.5',
          )}
        >
          {label}
        </span>
      )}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * The line at the current frame. It moves itself as the frame changes,
 * instead of re-rendering, because it changes on every frame of playback.
 */
function Playhead({ player, view }: { player: Player; view: View }) {
  const line = useRef<HTMLDivElement>(null);
  const { start, span } = view;
  useLayoutEffect(
    () =>
      player.onFrameChanged.subscribe(frame => {
        const ratio = (frame - start) / span;
        if (line.current) {
          line.current.style.left = `${ratio * 100}%`;
          line.current.style.display = ratio < 0 || ratio > 1 ? 'none' : '';
        }
      }),
    [player, start, span],
  );
  return (
    <div
      className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-primary"
      ref={line}
    />
  );
}

/** The waveform data of the project's audio, once it has loaded. */
function useAudioData(player: Player, source: string | undefined) {
  const resource = useMemo(
    () => (source ? player.audioResources.get(source) : null),
    [player, source],
  );
  const subscribe = useCallback(
    (onChange: () => void) =>
      resource ? resource.onData.subscribe(onChange, false) : () => {},
    [resource],
  );
  return useSyncExternalStore(
    subscribe,
    () => resource?.onData.current ?? null,
    () => null,
  );
}

/** The lines of a captions item, each a block from its start to its end. */
function CueBlocks({
  cues,
  fps,
  percent,
  onSeek,
  className,
}: {
  cues: Cue[];
  fps: number;
  percent: (frame: number) => string;
  onSeek: (frame: number) => void;
  className: string;
}) {
  return cues.map((cue, index) => {
    const start = Math.round(cue.start * fps);
    const end = Math.round(cue.end * fps);
    return (
      <button
        className={cn(
          'absolute inset-y-0.5 min-w-1 overflow-hidden rounded-sm border px-1 text-start text-[10px] leading-4 outline-none focus-visible:ring-2 focus-visible:ring-ring',
          className,
        )}
        key={`${index}-${cue.start}`}
        onClick={() => onSeek(start)}
        // Keeps the track under it from seeking to where it was pressed.
        onPointerDown={event => event.stopPropagation()}
        style={{
          left: percent(start),
          width: `calc(${percent(end)} - ${percent(start)})`,
        }}
        title={cue.text}
        type="button"
      >
        <span className="block truncate">{cue.text}</span>
      </button>
    );
  });
}

/**
 * The sound of a video or audio item inside its clip: the part of the file's
 * waveform from where the clip starts in it, for as long as the clip lasts.
 */
function ClipWaveform({
  source,
  start,
  length,
  detail,
  className,
}: {
  /** How far the timeline is zoomed in, for how many bars to draw. */
  detail: number;
  source: string;
  /** Where the clip starts in the file, in seconds. */
  start: number;
  /** How long the clip lasts, in seconds. */
  length: number;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const shown = useShown(box, WAVEFORM_MIN_WIDTH);
  const sound = useClipSound(source, start, start + length, shown);
  const drawn = sound && sound.data.duration > 0 && length > 0;
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-sm"
      ref={box}
    >
      {drawn && (
        <Waveform
          beats
          className={cn('opacity-80', className)}
          data={sound.data}
          detail={detail}
          left={`${((sound.from - start) / length) * 100}%`}
          width={`${(sound.data.duration / length) * 100}%`}
        />
      )}
    </div>
  );
}

/** The outline of a waveform, in columns with values from -1 to 1. */
function waveformPath({ peaks, absoluteMax }: AudioData, detail: number) {
  const samples = Math.floor(peaks.length / 2);
  const step = Math.max(Math.ceil(samples / (WAVEFORM_COLUMNS * detail)), 1);
  const scale = absoluteMax > 0 ? 1 / absoluteMax : 1;
  const top: string[] = [];
  const bottom: string[] = [];
  for (let column = 0; column * step < samples; column++) {
    let low = 0;
    let high = 0;
    const end = Math.min(samples, (column + 1) * step);
    // Core stores each sample as its maximum, then its minimum.
    for (let sample = column * step; sample < end; sample++) {
      high = Math.max(high, peaks[sample * 2]);
      low = Math.min(low, peaks[sample * 2 + 1]);
    }
    top.push(`${column},${(-high * scale).toFixed(3)}`);
    bottom.push(`${column},${(-low * scale).toFixed(3)}`);
  }
  return {
    path: top.length ? `M${[...top, ...bottom.reverse()].join('L')}Z` : '',
    columns: Math.max(top.length - 1, 1),
  };
}

function Waveform({
  data,
  left,
  width,
  detail = 1,
  beats,
  className,
}: {
  data: AudioData;
  left: string;
  width: string;
  /** How far the timeline is zoomed in, for how many bars to draw. */
  detail?: number;
  /** Whether to mark the sound's beats. */
  beats?: boolean;
  className?: string;
}) {
  // More bars only at each doubling of the zoom, so zooming stays smooth.
  const level = 2 ** Math.floor(Math.log2(Math.max(detail, 1)));
  const { path, columns } = useMemo(
    () => waveformPath(data, level),
    [data, level],
  );
  const marks = useMemo(() => (beats ? beatsOf(data) : []), [data, beats]);
  return (
    <svg
      aria-hidden="true"
      className={cn('pointer-events-none absolute inset-y-0 h-full', className)}
      preserveAspectRatio="none"
      style={{ left, width }}
      viewBox={`0 -1 ${columns} 2`}
    >
      <path d={path} fill="currentColor" />
      {marks.map(beat => {
        const x = (beat / data.duration) * columns;
        return (
          <line
            data-slot="beat"
            key={beat}
            className="stroke-foreground/40"
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
            x1={x}
            x2={x}
            y1={-1}
            y2={1}
          />
        );
      })}
    </svg>
  );
}

/**
 * The scenes laid out over the whole animation. Clicking or dragging seeks,
 * and the arrow keys step a frame, or ten with Shift.
 */
interface Block {
  key: string;
  name: string;
  first: number;
  last: number;
  /** How many frames at its start the block's transition takes. */
  transition: number;
}

function Ruler({
  player,
  scenes,
  codeScenes,
  scene,
  duration,
  compact,
  percent,
  frameAt,
  view,
}: {
  player: Player;
  scenes: Scene[];
  /** The scenes scene code plays, shown in place of the project's scenes. */
  codeScenes: Block[];
  scene: Scene | null;
  duration: number;
  view: View;
  /** A thin ruler without the scene names, for a collapsed track. */
  compact?: boolean;
  percent: (value: number) => string;
  frameAt: (clientX: number, element: HTMLElement) => number;
}) {
  const seeking = useRef<number | null>(null);
  const ruler = useRef<HTMLDivElement>(null);
  const seconds = useSecondsFormat();

  // The current frame is set on the slider directly, as the playhead is.
  useLayoutEffect(
    () =>
      player.onFrameChanged.subscribe(frame => {
        ruler.current?.setAttribute('aria-valuenow', String(frame));
      }),
    [player],
  );

  return (
    <div
      aria-label="Current frame"
      aria-valuemax={duration}
      aria-valuemin={0}
      className={cn(
        'relative w-full cursor-pointer touch-none overflow-hidden rounded-md bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        compact ? 'h-3' : 'h-11',
      )}
      data-slot="timeline-ruler"
      onKeyDown={event => {
        const step = event.shiftKey ? 10 : 1;
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const target =
            player.onFrameChanged.current +
            (event.key === 'ArrowLeft' ? -step : step);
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
      ref={ruler}
      role="slider"
      tabIndex={0}
    >
      {(codeScenes.length > 0
        ? codeScenes.map(block => ({ ...block, current: true }))
        : scenes.length > 1
          ? scenes.map(other => ({
              key: other.name,
              name: other.name,
              first: other.firstFrame,
              last: other.lastFrame,
              transition: 0,
              current: other === scene,
            }))
          : []
      ).map(block => (
        <Fragment key={block.key}>
          <div
            className={cn(
              'pointer-events-none absolute overflow-hidden truncate rounded-sm border px-1.5 text-[11px] leading-[22px]',
              compact ? 'inset-y-px' : 'top-4 bottom-0.5',
              block.current
                ? 'border-primary/40 bg-primary/12 text-foreground'
                : 'border-border bg-background/40 text-muted-foreground',
            )}
            style={{
              left: percent(Math.max(block.first, view.start)),
              width: `calc(${percent(block.last)} - ${percent(Math.max(block.first, view.start))})`,
            }}
          >
            {!compact && (
              <>
                {block.name}
                <span className="ms-1.5 text-muted-foreground tabular-nums">
                  {seconds.format(
                    player.status.framesToSeconds(block.last - block.first),
                  )}
                </span>
              </>
            )}
          </div>
          {block.transition > 0 && (
            <div
              className={cn(
                'pointer-events-none absolute rounded-s-sm bg-linear-to-r from-primary/40 to-transparent',
                compact ? 'inset-y-px' : 'top-4 bottom-0.5',
              )}
              style={{
                left: percent(block.first),
                width: `calc(${percent(Math.min(block.first + block.transition, block.last))} - ${percent(block.first)})`,
              }}
            />
          )}
        </Fragment>
      ))}
      {!compact && (
        <TimeTicks fps={player.status.fps} percent={percent} view={view} />
      )}
      <Playhead player={player} view={view} />
    </div>
  );
}

/** Formats a length in seconds, such as 5s or 2.5s. */
function useSecondsFormat() {
  return useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        style: 'unit',
        unit: 'second',
        unitDisplay: 'narrow',
        maximumFractionDigits: 2,
      }),
    [],
  );
}

/** The steps, in seconds, that the time marks on the ruler can be apart. */
const TICK_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

/** About how many time marks fit across the shown part of the timeline. */
const TICKS_SHOWN = 8;

/**
 * Marks along the top of the ruler at whole steps of seconds, so the length
 * of the scenes, and where each frame is, can be read off the timeline.
 */
function TimeTicks({
  fps,
  view,
  percent,
}: {
  fps: number;
  view: View;
  percent: (value: number) => string;
}) {
  const seconds = useSecondsFormat();
  const shown = view.span / fps;
  const step =
    TICK_STEPS.find(candidate => shown / candidate <= TICKS_SHOWN) ??
    TICK_STEPS[TICK_STEPS.length - 1];
  const first = Math.ceil(view.start / fps / step);
  const last = Math.floor((view.start + view.span) / fps / step);
  const ticks: number[] = [];
  for (let index = first; index <= last; index++) ticks.push(index * step);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-4"
      data-slot="timeline-ticks"
    >
      {ticks.map(time => (
        <div
          className="absolute inset-y-0 flex items-start border-border border-s ps-1 text-[10px] text-muted-foreground leading-none tabular-nums"
          key={time}
          style={{ left: percent(time * fps) }}
        >
          {seconds.format(Math.round(time * 100) / 100)}
        </div>
      ))}
    </div>
  );
}
