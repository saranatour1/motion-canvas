import {
  MIN_VIDEO_SIDE,
  type VideoSize,
  videoSize,
} from '../../hooks/useVideoSize';
import type {Player, Project, Scene} from '@saranatour1/core';
import type React from 'react';
import {useEffect, useId, useRef, useState} from 'react';
import {
  type AutoZoomSensitivity,
  autoZoomSettings,
  planZooms,
} from '../../items/autoZoom';
import {sampleMotion} from '../../recording/motion';
import {fileTime, speedOf} from '../../items/sound';
import {
  sceneFrameOf,
  useSceneFrame,
  useSceneFrameView,
} from '../../hooks/useSceneFrame';
import {ease, easingOptions} from '../../items/easings';
import {
  clipOf,
  clipStart,
  withClipTrimmed,
  withoutClip,
} from '../../items/clips';
import {rippleDeleteAction} from '../../actions/builtin';
import {
  makeVertical,
  setZooms,
  styleRecording,
  zoomRecording,
} from '../../actions/recording';
import {
  type Region,
  type VerticalLayout,
  suggestedLayout,
} from '../../items/vertical';
import {useCodeError} from '../../items/itemCode';
import {
  hasKeyframes,
  isAnimated,
  keyframeAt,
  keysToKey,
  sortedKeyframes,
  valuesAt,
} from '../../items/keyframes';
import type {
  EasingName,
  EditorItem,
  ItemType,
  ItemValues,
} from '../../items/types';
import type {ItemsStore} from '../../items/useItems';
import {cn} from '../../lib/utils';
import type {EditorSettings} from '../../settings';
import {Button} from '../ui/button';
import {Input} from '../ui/input';
import {SegmentedControl, SegmentedControlItem} from '../ui/segmented-control';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  type SidebarCollapsible,
  type SidebarSide,
  useSidebar,
  useSidebarState,
} from '../ui/sidebar';
import {Switch} from '../ui/switch';
import {Tabs, TabsList, TabsPanel, TabsTab} from '../ui/tabs';
import {Toggle} from '../ui/toggle';
import {EffectsSection} from './EffectsSection';
import {FramesSection} from './FramesSection';
import {FontsSettings} from './FontsSettings';
import {
  FieldControl,
  FieldRow,
  fieldControl,
  type KeyState,
  NumberInput,
  Select,
} from './fields';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CodeIcon,
  CopyIcon,
  InspectIcon,
  KeyframeIcon,
  MotionIcon,
  SettingsIcon,
  SplitIcon,
  TrashIcon,
} from './icons';

export type InspectorTab = 'inspect' | 'motion' | 'code' | 'settings';

const selectItemHint =
  'Select an item in the layers list or on the canvas to edit it.';

/**
 * The selected item's properties, and the editor's and project's settings.
 */
export function InspectorSidebar({
  side,
  collapsible,
  tab,
  onTabChange,
  project,
  item,
  itemType,
  store,
  onSelect,
  player,
  scene,
  selectedKeyframe,
  onSelectKeyframe,
  settings,
  onSettingsChange,
  onVideoSizeChange,
  onSceneGrow,
  onReset,
  onConnect,
  targets = [],
  agents,
}: {
  /** The way to connect AI agents, shown in the settings. */
  agents?: React.ReactNode;
  side: SidebarSide;
  collapsible: SidebarCollapsible;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  project: Project;
  item: EditorItem | null;
  itemType: ItemType | null;
  store: ItemsStore;
  onSelect: (id: string | null) => void;
  player: Player | null;
  /** The scene that is playing, whose frames keyframes count. */
  scene: Scene | null;
  selectedKeyframe: string | null;
  onSelectKeyframe: (item: string, keyframe: string | null) => void;
  settings: EditorSettings;
  onSettingsChange: (change: Partial<EditorSettings>) => void;
  /** Gives the video a new size, in pixels. */
  onVideoSizeChange?: (size: VideoSize) => void;
  onSceneGrow?: (frames: number) => void;
  onReset: () => void;
  /** Adds a connector from one item to another. */
  onConnect?: (from: string, to: string) => void;
  /** The items of the scene that can be connected, by id. */
  targets?: {value: string; label: string}[];
}) {
  return (
    <Sidebar collapsible={collapsible} side={side}>
      <CollapsedRail onTabChange={onTabChange} side={side} tab={tab} />
      <ExpandedOnly>
        <Tabs
          className="min-h-0 flex-1 gap-0"
          onValueChange={value => onTabChange(value as InspectorTab)}
          value={tab}
        >
          <TabsList className="px-2" scrollable size="sm" variant="underline">
            <TabsTab value="inspect">Inspect</TabsTab>
            <TabsTab value="motion">Motion</TabsTab>
            <TabsTab value="code">Code</TabsTab>
            <TabsTab value="settings">Settings</TabsTab>
          </TabsList>
          <TabsPanel className="min-h-0 overflow-auto p-2" value="inspect">
            {item && itemType && player ? (
              <Inspector
                item={item}
                itemType={itemType}
                onConnect={onConnect}
                onSelect={onSelect}
                onSceneGrow={onSceneGrow}
                onVideoSizeChange={onVideoSizeChange}
                player={player}
                scene={scene}
                store={store}
                targets={targets}
              />
            ) : (
              <p className="px-2 py-1 text-muted-foreground text-xs">
                {selectItemHint}
              </p>
            )}
          </TabsPanel>
          <TabsPanel className="min-h-0 overflow-auto p-2" value="motion">
            {item && itemType && player ? (
              <MotionPanel
                item={item}
                itemType={itemType}
                onSelectKeyframe={onSelectKeyframe}
                player={player}
                scene={scene}
                selectedKeyframe={selectedKeyframe}
                store={store}
              />
            ) : (
              <>
                <p className="px-2 py-1 text-muted-foreground text-xs">
                  {selectItemHint} Its keyframes and easing are shown here.
                </p>
                <KeyframeExample />
              </>
            )}
          </TabsPanel>
          <TabsPanel className="min-h-0 overflow-auto p-2" value="code">
            {item && itemType ? (
              <CodePanel item={item} itemType={itemType} store={store} />
            ) : (
              <p className="px-2 py-1 text-muted-foreground text-xs">
                {selectItemHint} Code that runs on every frame goes here.
              </p>
            )}
          </TabsPanel>
          <TabsPanel className="min-h-0 overflow-auto p-2" value="settings">
            <SettingsPanel
              agents={agents}
              onChange={onSettingsChange}
              onVideoSizeChange={onVideoSizeChange}
              onReset={onReset}
              project={project}
              settings={settings}
            />
          </TabsPanel>
        </Tabs>
      </ExpandedOnly>
    </Sidebar>
  );
}

function ExpandedOnly({children}: {children: React.ReactNode}) {
  const {collapsed} = useSidebarState();
  return collapsed ? null : children;
}

/** Icon buttons that open the sidebar on a tab, while it is collapsed. */
function CollapsedRail({
  side,
  tab,
  onTabChange,
}: {
  side: SidebarSide;
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
}) {
  const {collapsed} = useSidebarState();
  const {setOpen} = useSidebar();
  if (!collapsed) return null;

  const open = (next: InspectorTab) => {
    onTabChange(next);
    setOpen(side, true);
  };

  return (
    <SidebarContent className="py-2">
      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={tab === 'inspect'}
            onClick={() => open('inspect')}
            tooltip="Inspect"
          >
            <InspectIcon />
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={tab === 'motion'}
            onClick={() => open('motion')}
            tooltip="Motion"
          >
            <MotionIcon />
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={tab === 'code'}
            onClick={() => open('code')}
            tooltip="Code"
          >
            <CodeIcon />
          </SidebarMenuButton>
        </SidebarMenuItem>
        <SidebarMenuItem>
          <SidebarMenuButton
            isActive={tab === 'settings'}
            onClick={() => open('settings')}
            tooltip="Settings"
          >
            <SettingsIcon />
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarContent>
  );
}

function Inspector({
  item,
  itemType,
  store,
  onSelect,
  onConnect,
  onVideoSizeChange,
  onSceneGrow,
  player,
  scene,
  targets,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
  onSelect: (id: string | null) => void;
  onConnect?: (from: string, to: string) => void;
  /** Changes the video size, such as to 9:16 when a video is made vertical. */
  onVideoSizeChange?: (size: VideoSize) => void;
  onSceneGrow?: (frames: number) => void;
  player: Player;
  scene: Scene | null;
  targets: {value: string; label: string}[];
}) {
  const nameId = useId();
  const connectId = useId();
  // A connector joins other items, so it can't be connected itself.
  const joins = itemType.fields.some(field => field.type === 'item');
  // A comment is a note on the timeline: it has no layer, look or motion.
  const note = itemType.annotation === true;
  const others = targets.filter(target => target.value !== item.id);
  // An item without keyframes looks the same on every frame, so the panel
  // only follows the playhead for an item that moves. Changes made here read
  // the frame when they happen.
  const moves = hasKeyframes(item);
  const frame = useSceneFrameView(player, scene, current =>
    moves ? current : 0,
  );
  const frameNow = () => sceneFrameOf(player, scene);
  const values = valuesAt(item, itemType, frame);
  const here = keyframeAt(item, frame);
  const keyState = (key: string): KeyState =>
    here && key in here.values
      ? 'keyed'
      : isAnimated(item, key)
        ? 'animated'
        : 'static';
  const groups = new Map<string, typeof itemType.fields>();
  for (const field of itemType.fields) {
    if (field.shown && !field.shown(values)) continue;
    const group = field.group ?? 'Properties';
    groups.set(group, [...(groups.get(group) ?? []), field]);
  }

  return (
    <div className="flex flex-col">
      <Section title={itemType.label}>
        <FieldRow htmlFor={nameId} label="Name">
          <Input
            id={nameId}
            onChange={event =>
              store.update(item.id, {
                name: (event.currentTarget as HTMLInputElement).value,
              })
            }
            size="sm"
            value={item.name}
          />
        </FieldRow>
        {!note && (
          <FieldRow label="Layer">
            <Select
              onChange={layer => store.update(item.id, {layer})}
              options={[
                {value: 'front', label: 'In front of the scene'},
                {value: 'back', label: 'Behind the scene'},
              ]}
              value={item.layer}
            />
          </FieldRow>
        )}
        {!note && (
          <FieldRow label="Visible">
            <Switch
              checked={!item.hidden}
              onCheckedChange={visible =>
                store.update(item.id, {hidden: !visible})
              }
            />
          </FieldRow>
        )}
        {onConnect && !note && !joins && others.length > 0 && (
          <FieldRow htmlFor={connectId} label="Connect to">
            <Select
              id={connectId}
              onChange={to => {
                if (to) onConnect(item.id, to);
              }}
              options={[{value: '', label: 'Pick an item'}, ...others]}
              value=""
            />
          </FieldRow>
        )}
      </Section>
      {[...groups].map(([group, fields]) => (
        <Section key={group} title={group}>
          {fields.map(field => (
            <FieldControl
              field={field}
              items={others}
              key={field.key}
              keyframe={
                // Which items a connector joins doesn't animate, nor does a
                // comment.
                field.type === 'item' || note
                  ? undefined
                  : {
                      state: keyState(field.key),
                      onToggle: () =>
                        store.toggleKey(
                          item.id,
                          field.key,
                          frameNow(),
                          values[field.key],
                        ),
                    }
              }
              onChange={value =>
                store.setValues(item.id, {[field.key]: value}, frameNow())
              }
              value={values[field.key]}
            />
          ))}
          {group === 'Crop' && (
            <p className="text-muted-foreground text-xs">
              Or crop on the canvas: double-click the picture, or press C, then
              drag its sides or corners. Enter when done.
            </p>
          )}
        </Section>
      ))}
      {item.type === 'video' && (
        <Section title="Frames">
          <FramesSection
            item={item}
            items={store.items}
            onSceneGrow={onSceneGrow}
            onSelect={onSelect}
            player={player}
            scene={scene}
          />
        </Section>
      )}
      {item.type === 'video' && (
        <Section title="Screen recording">
          <RecordingSection
            fps={player.status.fps}
            item={item}
            now={() => player.status.framesToSeconds(frameNow())}
            onFocus={(focusX, focusY) =>
              store.setValues(item.id, {focusX, focusY}, frameNow())
            }
            player={player}
            scene={scene}
            store={store}
            values={values}
          />
        </Section>
      )}
      {item.type === 'video' && (
        <Section title="Vertical video">
          <VerticalSection
            fps={player.status.fps}
            item={item}
            onVideoSizeChange={onVideoSizeChange}
            scene={scene}
            store={store}
            values={values}
          />
        </Section>
      )}
      {!note && itemType.node !== 'Audio' && (
        <Section title="Effects">
          <EffectsSection
            fps={player.status.fps}
            item={item}
            keyState={keyState}
            onChange={(key, value) =>
              store.setValues(item.id, {[key]: value}, frameNow())
            }
            onToggleKey={(key, value) =>
              store.toggleKey(item.id, key, frameNow(), value)
            }
            store={store}
            values={values}
          />
        </Section>
      )}
      <TimingSection
        item={item}
        itemType={itemType}
        onSelect={onSelect}
        player={player}
        scene={scene}
        store={store}
      />
      <div className="flex flex-wrap gap-1 px-2 py-3">
        {!note && (
          <>
            <Button
              onClick={() => store.move(item.id, 1)}
              size="sm"
              title="Bring forward"
              variant="outline"
            >
              <ArrowUpIcon />
              Forward
            </Button>
            <Button
              onClick={() => store.move(item.id, -1)}
              size="sm"
              title="Send backward"
              variant="outline"
            >
              <ArrowDownIcon />
              Backward
            </Button>
            <Button
              onClick={() => onSelect(store.duplicate(item.id))}
              size="sm"
              variant="outline"
            >
              <CopyIcon />
              Duplicate
            </Button>
          </>
        )}
        <Button
          onClick={() => {
            store.remove(item.id);
            onSelect(null);
          }}
          size="sm"
          variant="destructive-outline"
        >
          <TrashIcon />
          {note ? 'Done' : 'Delete'}
        </Button>
      </div>
    </div>
  );
}

/**
 * A button that makes a video look like a product demo: centered with room
 * around it, rounded, with a soft shadow, on a backdrop.
 */
function RecordingSection({
  item,
  values,
  store,
  scene,
  fps,
  now,
  onFocus,
  player,
}: {
  item: EditorItem;
  values: ItemValues;
  store: ItemsStore;
  scene: Scene | null;
  fps: number;
  /** The playhead, in seconds into the item's scene. */
  now: () => number;
  /** Sets the point to zoom into, in percent of the picture. */
  onFocus: (focusX: number, focusY: number) => void;
  player: Player;
}) {
  // The picker shows the frame at the playhead, a few times a second while
  // it plays.
  const step = Math.max(1, Math.round(fps / 4));
  const frame = useSceneFrameView(
    player,
    scene,
    current => Math.floor(current / step) * step,
  );
  const shownAt = player.status.framesToSeconds(
    Math.max(0, frame - clipStart(item)),
  );
  const zoomIn = () =>
    store.run(
      zoomRecording,
      {
        id: item.id,
        // It starts zooming in at the playhead.
        time: now() + 0.6,
        transition: 0.6,
        zoom: Number(values.zoom) > 1 ? Number(values.zoom) : 2,
        focusX: Number(values.focusX ?? 50),
        focusY: Number(values.focusY ?? 50),
      },
      {fps},
    );
  const style = (aspect?: number) => {
    const size = scene?.getSize();
    store.run(
      styleRecording,
      {
        id: item.id,
        sceneWidth: size?.x,
        sceneHeight: size?.y,
        aspect,
      },
      {
        fps,
        label: type => (type === 'backdrop' ? 'Backdrop' : undefined),
      },
    );
  };
  // The video's own shape, so a tall or 16:10 recording fits too.
  const onClick = () => {
    probeAspect(typeof values.src === 'string' ? values.src : '').then(style);
  };

  return (
    <div className="flex flex-col gap-2 px-2 py-1">
      <p className="text-muted-foreground text-xs">
        Centers the video with room around it, rounds its corners, adds a soft
        shadow and puts a backdrop behind it.
      </p>
      <Button onClick={onClick} size="sm" variant="outline">
        Style as a product demo
      </Button>
      <p className="text-muted-foreground text-xs">
        Click the spot to zoom into, then zoom in there at the playhead for 2
        seconds and back out.
      </p>
      {typeof values.src === 'string' && values.src && (
        <FocusPicker
          onPick={onFocus}
          src={values.src}
          time={fileTime(values, shownAt)}
          values={values}
        />
      )}
      <Button onClick={zoomIn} size="sm" variant="outline">
        Zoom in at playhead
      </Button>
      <AutoZoom
        fps={fps}
        item={item}
        sceneFrames={
          scene ? Math.max(scene.lastFrame - scene.firstFrame, 1) : 0
        }
        store={store}
        values={values}
      />
    </div>
  );
}

function cropRegion(values: ItemValues) {
  const share = (key: string) =>
    Math.min(Math.max(Number(values[key] ?? 0) || 0, 0), 100) / 100;
  const x = share('cropLeft');
  const y = share('cropTop');
  return {
    x,
    y,
    width: Math.max(1 - x - share('cropRight'), 0.01),
    height: Math.max(1 - y - share('cropBottom'), 0.01),
  };
}

const AUTO_ZOOM_LEVELS: {
  value: AutoZoomSensitivity;
  label: string;
  hint: string;
}[] = [
  {
    value: 'calm',
    label: 'Calm',
    hint: 'Few, slow zooms on the clearest movement',
  },
  {
    value: 'balanced',
    label: 'Balanced',
    hint: 'Zooms on clear movement, with a pause between them',
  },
  {value: 'lively', label: 'Lively', hint: 'Quick zooms on smaller movement'},
];

/**
 * Finds where a screen recording moves, such as the cursor or typing, and
 * zooms in there and back out on its own. It replaces the video's zooms.
 */
function AutoZoom({
  item,
  values,
  store,
  fps,
  sceneFrames,
}: {
  item: EditorItem;
  values: ItemValues;
  store: ItemsStore;
  fps: number;
  /** How long the scene is, in frames, for a video without a clip. */
  sceneFrames: number;
}) {
  const [status, setStatus] = useState('');
  const [running, setRunning] = useState<AbortController | null>(null);
  const [sensitivity, setSensitivity] =
    useState<AutoZoomSensitivity>('balanced');
  const [perMinute, setPerMinute] = useState(
    autoZoomSettings('balanced').maxPerMinute,
  );
  const src = typeof values.src === 'string' ? values.src : '';
  const pick = (next: AutoZoomSensitivity) => {
    setSensitivity(next);
    setPerMinute(autoZoomSettings(next).maxPerMinute);
  };

  const run = async () => {
    if (running) {
      running.abort();
      return;
    }
    const speed = speedOf(values);
    if (!src || speed === 0) {
      setStatus('Auto zoom needs a playing video.');
      return;
    }
    const start = Number(values.start ?? 0) || 0;
    const clip = clipOf(item, sceneFrames);
    const shownFrames = clip.end - clip.start;
    const from = start;
    const to = start + (shownFrames / fps) * speed;
    const offset = clipStart(item) / fps;
    const controller = new AbortController();
    setRunning(controller);
    setStatus('Looking for movement…');
    try {
      const samples = await sampleMotion(src, {
        from,
        to,
        region: cropRegion(values),
        signal: controller.signal,
        onProgress: done =>
          setStatus(`Looking for movement… ${Math.round(done * 100)}%`),
      });
      // Zooms are planned in the file's seconds and keyed in the scene's.
      const zooms = planZooms(samples, {
        sensitivity,
        maxPerMinute: perMinute,
      }).map(zoom => ({
        ...zoom,
        time: offset + (zoom.time - start) / speed,
        hold: zoom.hold / speed,
      }));
      store.run(setZooms, {id: item.id, zooms}, {fps});
      setStatus(
        zooms.length === 0
          ? 'No movement in one place was found, so there are no zooms.'
          : `Added ${zooms.length} zoom${zooms.length === 1 ? '' : 's'}. Undo takes them off.`,
      );
    } catch (error) {
      setStatus(
        controller.signal.aborted
          ? 'Stopped.'
          : `Auto zoom failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      setRunning(null);
    }
  };

  return (
    <>
      <p className="text-muted-foreground text-xs">
        Or let it find where the cursor and the screen move, and zoom in there
        on its own. This replaces the video's zooms. Parts that move all the
        time, such as a webcam or a chat, are left out, and so is anything the
        crop hides.
      </p>
      <SegmentedControl
        aria-label="How often to zoom"
        className="w-full"
        role="group"
        size="sm"
      >
        {AUTO_ZOOM_LEVELS.map(option => {
          const pressed = sensitivity === option.value;
          return (
            <SegmentedControlItem
              aria-pressed={pressed}
              className="flex-1"
              data-pressed={pressed ? '' : undefined}
              key={option.value}
              onClick={() => pick(option.value)}
              title={option.hint}
            >
              {option.label}
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
      <label className="flex items-center justify-between gap-2 text-muted-foreground text-xs">
        At most, zooms a minute
        <Input
          className="w-16"
          max={20}
          min={1}
          onChange={event => {
            const next = Math.round(Number(event.target.value));
            if (Number.isFinite(next)) {
              setPerMinute(Math.min(Math.max(next, 1), 20));
            }
          }}
          size="sm"
          type="number"
          value={perMinute}
        />
      </label>
      <Button onClick={run} size="sm" variant="outline">
        {running ? 'Stop' : 'Auto zoom'}
      </Button>
      {status && (
        <p aria-live="polite" className="text-muted-foreground text-xs">
          {status}
        </p>
      )}
    </>
  );
}

/**
 * The video's frame at the playhead, to click the point to zoom into. The
 * point is kept in percent of what the item's crop leaves.
 */
function FocusPicker({
  src,
  time,
  values,
  onPick,
}: {
  src: string;
  time: number;
  values: ItemValues;
  onPick: (focusX: number, focusY: number) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = video.current;
    if (element && Number.isFinite(time)) {
      element.currentTime = Math.max(0, time);
    }
  }, [time]);
  const {x: left, y: top, width, height} = cropRegion(values);
  const focusX = Number(values.focusX ?? 50);
  const focusY = Number(values.focusY ?? 50);
  const percent = (value: number) =>
    Math.round(Math.min(Math.max(value, 0), 1) * 100);

  return (
    <div
      className="relative cursor-crosshair overflow-hidden rounded-md border"
      onPointerDown={event => {
        const box = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - box.left) / box.width;
        const y = (event.clientY - box.top) / box.height;
        onPick(percent((x - left) / width), percent((y - top) / height));
      }}
      title="Click the point to zoom into"
    >
      <video
        className="pointer-events-none block w-full"
        crossOrigin="anonymous"
        muted
        playsInline
        preload="metadata"
        ref={video}
        src={src}
      />
      <span
        className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-primary shadow"
        style={{
          left: `${(left + (width * focusX) / 100) * 100}%`,
          top: `${(top + (height * focusY) / 100) * 100}%`,
        }}
      />
    </div>
  );
}

/** A video's width over its height, read from the file, or `undefined`. */
function probeAspect(src: string): Promise<number | undefined> {
  return new Promise(resolve => {
    if (!src) {
      resolve(undefined);
      return;
    }
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.crossOrigin = 'anonymous';
    const done = (aspect?: number) => {
      probe.removeAttribute('src');
      probe.load();
      resolve(aspect);
    };
    probe.addEventListener(
      'loadedmetadata',
      () =>
        done(
          probe.videoWidth && probe.videoHeight
            ? probe.videoWidth / probe.videoHeight
            : undefined,
        ),
      {once: true},
    );
    probe.addEventListener('error', () => done(), {once: true});
    probe.src = src;
  });
}

const layoutOptions: {value: VerticalLayout | 'auto'; label: string}[] = [
  {value: 'auto', label: 'Auto'},
  {value: 'split', label: 'Stack two speakers'},
  {value: 'fill', label: 'Fill the frame'},
  {value: 'fit', label: 'Keep it whole'},
];

/**
 * Turns a wide video into a 9:16 one: drag a box over the part to keep, such
 * as the speakers without the chat beside them, and it is cropped, laid out
 * in the vertical frame, and the captions are centered across it.
 */
function VerticalSection({
  item,
  values,
  store,
  scene,
  fps,
  onVideoSizeChange,
}: {
  item: EditorItem;
  values: ItemValues;
  store: ItemsStore;
  scene: Scene | null;
  fps: number;
  onVideoSizeChange?: (size: VideoSize) => void;
}) {
  const src = typeof values.src === 'string' ? values.src : '';
  const [region, setRegion] = useState<Region>({
    x: 0,
    y: 0,
    width: 100,
    height: 100,
  });
  const [layout, setLayout] = useState<VerticalLayout | 'auto'>('auto');
  const [aspect, setAspect] = useState<number>();
  useEffect(() => {
    let live = true;
    probeAspect(src).then(found => {
      if (live) setAspect(found);
    });
    return () => {
      live = false;
    };
  }, [src]);
  const shape = aspect ?? 16 / 9;
  const chosen = layout === 'auto' ? suggestedLayout(region, shape) : layout;

  const apply = () => {
    const current = scene?.getSize();
    // A frame already taller than wide is kept; a wide one becomes 9:16.
    const size =
      current && current.y > current.x
        ? {width: current.x, height: current.y}
        : {width: 1080, height: 1920};
    onVideoSizeChange?.(size);
    store.run(
      makeVertical,
      {
        id: item.id,
        region,
        layout: chosen,
        sceneWidth: size.width,
        sceneHeight: size.height,
        aspect: shape,
      },
      {
        fps,
        label: type => (type === 'backdrop' ? 'Backdrop' : undefined),
      },
    );
  };

  return (
    <div className="flex flex-col gap-2 px-2 py-1">
      <p className="text-muted-foreground text-xs">
        Drag a box over the part to keep, such as the speakers without the chat
        beside them. The rest is cropped, the video becomes 9:16 and the
        captions are centered across it.
      </p>
      {src && (
        <RegionPicker
          aspect={shape}
          onChange={setRegion}
          region={region}
          split={chosen === 'split'}
          src={src}
          time={Number(values.start ?? 0) || 0}
        />
      )}
      <FieldRow label="Layout">
        <Select
          onChange={value => setLayout(value as VerticalLayout | 'auto')}
          options={layoutOptions}
          value={layout}
        />
      </FieldRow>
      <Button onClick={apply} size="sm" variant="outline">
        Make vertical
      </Button>
    </div>
  );
}

/**
 * The video's frame, to drag a box over the part to keep. The box is kept in
 * percent of the whole picture. With `split`, a line shows where it is cut
 * into the two halves that get stacked.
 */
function RegionPicker({
  src,
  time,
  aspect,
  region,
  split,
  onChange,
}: {
  src: string;
  time: number;
  aspect: number;
  region: Region;
  split: boolean;
  onChange: (region: Region) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const from = useRef<{x: number; y: number} | null>(null);
  useEffect(() => {
    const element = video.current;
    if (element && Number.isFinite(time)) {
      element.currentTime = Math.max(0, time);
    }
  }, [time]);
  const point = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(Math.max(value * 100, 0), 100);
    return {
      x: clamp((event.clientX - box.left) / box.width),
      y: clamp((event.clientY - box.top) / box.height),
    };
  };
  const drag = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = from.current;
    if (!start) return;
    const end = point(event);
    const width = Math.abs(end.x - start.x);
    const height = Math.abs(end.y - start.y);
    // A click without a drag leaves the box as it was.
    if (width < 2 || height < 2) return;
    const round = (value: number) => Math.round(value * 10) / 10;
    onChange({
      x: round(Math.min(start.x, end.x)),
      y: round(Math.min(start.y, end.y)),
      width: round(width),
      height: round(height),
    });
  };

  return (
    <div
      className="relative cursor-crosshair touch-none select-none overflow-hidden rounded-md border"
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = point(event);
      }}
      onPointerMove={drag}
      onPointerUp={event => {
        drag(event);
        from.current = null;
      }}
      style={{aspectRatio: String(aspect)}}
      title="Drag over the part to keep"
    >
      <video
        className="pointer-events-none block size-full object-cover"
        crossOrigin="anonymous"
        muted
        playsInline
        preload="metadata"
        ref={video}
        src={src}
      />
      <span
        className="pointer-events-none absolute border-2 border-white shadow-[0_0_0_9999px_rgb(0_0_0/0.55)]"
        style={{
          left: `${region.x}%`,
          top: `${region.y}%`,
          width: `${region.width}%`,
          height: `${region.height}%`,
        }}
      >
        {split && (
          <span className="absolute inset-y-0 left-1/2 border-white border-l-2 border-dashed" />
        )}
      </span>
    </div>
  );
}

/**
 * When the item shows: the start and end of its clip, a button that splits
 * the clip at the playhead, one that shows the item for the whole scene and
 * one that deletes it and closes the gap it leaves.
 */
function TimingSection({
  item,
  itemType,
  store,
  player,
  scene,
  onSelect,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
  player: Player;
  scene: Scene | null;
  onSelect: (id: string | null) => void;
}) {
  const startId = useId();
  const endId = useId();
  const sceneLength = scene
    ? Math.max(scene.lastFrame - scene.firstFrame, 1)
    : 1;
  const clip = clipOf(item, sceneLength);
  const toSeconds = (frames: number) => player.status.framesToSeconds(frames);
  const setEdge = (edge: 'start' | 'end', seconds: number) =>
    store.edit(
      item.id,
      current =>
        withClipTrimmed(
          current,
          itemType,
          edge,
          player.status.secondsToFrames(seconds),
          sceneLength,
          toSeconds,
        ),
      `clip:${item.id}`,
    );
  // Only whether the playhead is inside the clip is shown, so the section
  // re-renders when that changes, not on every frame.
  const inside = useSceneFrameView(
    player,
    scene,
    frame => frame > clip.start && frame < clip.end,
  );

  return (
    <Section title="Timing">
      <FieldRow htmlFor={startId} label="Shows from (s)">
        <NumberInput
          id={startId}
          min={0}
          onChange={value => setEdge('start', value)}
          step={0.1}
          value={toSeconds(clip.start)}
        />
      </FieldRow>
      <FieldRow htmlFor={endId} label="Until (s)">
        <NumberInput
          id={endId}
          min={0}
          onChange={value => setEdge('end', value)}
          step={0.1}
          value={toSeconds(clip.end)}
        />
      </FieldRow>
      <div className="flex flex-wrap gap-1">
        <Button
          onClick={() => {
            const copy = store.split(
              item.id,
              itemType,
              sceneFrameOf(player, scene),
              sceneLength,
              toSeconds,
            );
            if (copy) onSelect(copy);
          }}
          size="sm"
          title={
            inside
              ? 'Cut the clip in two at the playhead (S). [ and ] trim to the playhead.'
              : 'Move the playhead inside the clip to split it'
          }
          variant="outline"
        >
          <SplitIcon />
          Split at playhead
        </Button>
        {item.clip && (
          <Button
            onClick={() => store.edit(item.id, withoutClip, `clip:${item.id}`)}
            size="sm"
            variant="outline"
          >
            Show for whole scene
          </Button>
        )}
        {item.clip && (
          <Button
            onClick={() => {
              store.run(
                rippleDeleteAction,
                {items: [item.id]},
                {fps: player.status.fps},
              );
              onSelect(null);
            }}
            size="sm"
            title="Delete this clip and move the clips after it back to close the gap (Shift+Delete)"
            variant="outline"
          >
            Delete and close gap
          </Button>
        )}
      </div>
    </Section>
  );
}

/** The Motion tab: the selected item's keyframes and how it moves between them. */
function MotionPanel({
  item,
  itemType,
  store,
  player,
  scene,
  selectedKeyframe,
  onSelectKeyframe,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
  player: Player;
  scene: Scene | null;
  selectedKeyframe: string | null;
  onSelectKeyframe: (item: string, keyframe: string | null) => void;
}) {
  const frame = useSceneFrame(player, scene);
  const values = valuesAt(item, itemType, frame);
  const seek = (target: number) =>
    player.requestSeek((scene?.firstFrame ?? 0) + target);

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
          <itemType.icon />
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium text-sm">{item.name}</p>
          <p className="text-muted-foreground text-xs">{itemType.label}</p>
        </div>
      </div>
      <MotionSection
        frame={frame}
        item={item}
        itemType={itemType}
        onSeek={seek}
        onSelectKeyframe={onSelectKeyframe}
        selectedKeyframe={selectedKeyframe}
        store={store}
        values={values}
      />
      <KeyframeList
        frame={frame}
        item={item}
        onSeek={seek}
        onSelectKeyframe={onSelectKeyframe}
        selectedKeyframe={selectedKeyframe}
      />
      {!hasKeyframes(item) && <KeyframeExample />}
    </div>
  );
}

/** Every keyframe of the item, in order. Picking one goes to its frame. */
function KeyframeList({
  item,
  frame,
  selectedKeyframe,
  onSelectKeyframe,
  onSeek,
}: {
  item: EditorItem;
  frame: number;
  selectedKeyframe: string | null;
  onSelectKeyframe: (item: string, keyframe: string | null) => void;
  onSeek: (frame: number) => void;
}) {
  const keyframes = sortedKeyframes(item);
  if (keyframes.length === 0) return null;
  const labels = new Map(easingOptions.map(({value, label}) => [value, label]));

  return (
    <Section title="Keyframes">
      <ul className="-mx-1 flex flex-col">
        {keyframes.map((keyframe, index) => {
          const active =
            keyframe.id === selectedKeyframe ||
            (!selectedKeyframe && keyframe.frame === frame);
          const count = Object.keys(keyframe.values).length;
          return (
            <li key={keyframe.id}>
              <button
                aria-current={active ? 'true' : undefined}
                className="flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 text-left text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring aria-[current=true]:bg-accent"
                onClick={() => {
                  onSelectKeyframe(item.id, keyframe.id);
                  onSeek(keyframe.frame);
                }}
                type="button"
              >
                <KeyframeIcon
                  className="size-3.5 shrink-0 text-primary"
                  filled={active}
                />
                <span className="w-16 shrink-0 font-medium tabular-nums">
                  Frame {keyframe.frame}
                </span>
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  {index === 0
                    ? 'Start'
                    : (labels.get(keyframe.easing) ?? keyframe.easing)}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {count === 1 ? '1 field' : `${count} fields`}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}

/** The keyframes of the example in {@link KeyframeExample}. */
const exampleKeyframes: {
  frame: number;
  easing: EasingName | null;
  sets: string;
}[] = [
  {frame: 0, easing: null, sets: 'X −300'},
  {frame: 30, easing: 'easeInOutCubic', sets: 'X 0, Scale 1.5'},
  {frame: 60, easing: 'easeOutBack', sets: 'X 300, Scale 1'},
];

/**
 * What keyframes look like, shown until an item has keyframes of its own.
 * It only shows an example and changes nothing.
 */
function KeyframeExample() {
  const labels = new Map(easingOptions.map(({value, label}) => [value, label]));
  const last = exampleKeyframes[exampleKeyframes.length - 1].frame;
  const x = (frame: number) => 12 + (frame / last) * 176;

  return (
    <Section title="Example">
      <figure className="flex flex-col gap-2 rounded-lg border border-dashed p-2">
        <p className="text-muted-foreground text-xs">
          A circle that slides right and grows on the way would have these
          keyframes:
        </p>
        <svg
          aria-label="Three keyframes on a track, at frames 0, 30 and 60"
          className="h-12 w-full text-primary"
          role="img"
          viewBox="0 0 200 48"
        >
          <path
            className="text-border"
            d="M12 18H188"
            stroke="currentColor"
            strokeWidth="2"
          />
          {exampleKeyframes.map(({frame}) => (
            <g key={frame}>
              <path d={`M${x(frame)} 11l7 7-7 7-7-7z`} fill="currentColor" />
              <text
                className="fill-muted-foreground"
                fontSize="9"
                textAnchor="middle"
                x={x(frame)}
                y="42"
              >
                {frame}
              </text>
            </g>
          ))}
        </svg>
        <ul className="flex flex-col">
          {exampleKeyframes.map(({frame, easing, sets}) => (
            <li
              className="flex items-center gap-2 px-1 py-1 text-xs"
              key={frame}
            >
              <KeyframeIcon className="size-3.5 shrink-0 text-primary" />
              <span className="w-16 shrink-0 font-medium tabular-nums">
                Frame {frame}
              </span>
              <span className="w-20 shrink-0 truncate text-muted-foreground">
                {easing ? labels.get(easing) : 'Start'}
              </span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {sets}
              </span>
            </li>
          ))}
        </ul>
        <EasingCurve easing="easeOutBack" label="Overshoot" />
        <figcaption className="text-muted-foreground text-xs">
          Each keyframe sets values at a frame. Between two keyframes the item
          moves, and the later keyframe's easing shapes the move: Overshoot,
          drawn above, goes past the end and settles back.
        </figcaption>
      </figure>
    </Section>
  );
}

/** A small drawing of how an easing moves, from the start at the bottom left. */
function EasingCurve({easing, label}: {easing: EasingName; label: string}) {
  const steps = 48;
  // Values run from 0 to 1, with room for easings that overshoot.
  const y = (value: number) => 80 - value * 60;
  const points = Array.from({length: steps + 1}, (_, index) => {
    const progress = index / steps;
    return `${(8 + progress * 184).toFixed(1)},${y(ease(easing, progress)).toFixed(1)}`;
  });

  return (
    <svg
      aria-label={`${label} easing curve`}
      className="h-24 w-full rounded-lg border bg-muted/48 text-primary"
      preserveAspectRatio="none"
      role="img"
      viewBox="0 0 200 100"
    >
      <path
        className="text-border"
        d={`M8 ${y(0)}H192M8 ${y(1)}H192`}
        stroke="currentColor"
        strokeDasharray="3 3"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        fill="none"
        points={points.join(' ')}
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/**
 * Adds keyframes, and edits the selected keyframe, or the one at the current
 * frame when none is selected.
 */
function MotionSection({
  item,
  itemType,
  store,
  frame,
  values,
  selectedKeyframe,
  onSelectKeyframe,
  onSeek,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
  frame: number;
  values: ItemValues;
  selectedKeyframe: string | null;
  onSelectKeyframe: (item: string, keyframe: string | null) => void;
  onSeek: (frame: number) => void;
}) {
  const frameId = useId();
  const easingId = useId();
  const keyframes = item.keyframes ?? [];
  const focused =
    keyframes.find(keyframe => keyframe.id === selectedKeyframe) ??
    keyframeAt(item, frame);

  const addKeyframe = () => {
    const keyed: ItemValues = {};
    for (const key of keysToKey(item, itemType)) keyed[key] = values[key];
    store.addKeyframe(item.id, keyed, frame);
  };

  return (
    <Section title="Motion">
      <div className="flex items-center gap-2">
        <Button onClick={addKeyframe} size="sm" variant="outline">
          <KeyframeIcon />
          Add keyframe
        </Button>
        <span className="text-muted-foreground text-xs tabular-nums">
          Frame {frame} of this scene
        </span>
      </div>
      {focused ? (
        <>
          <FieldRow htmlFor={frameId} label="Keyframe at">
            <NumberInput
              id={frameId}
              min={0}
              onChange={target => {
                store.moveKeyframe(item.id, focused.id, target);
                onSelectKeyframe(item.id, focused.id);
                onSeek(Math.max(0, Math.round(target)));
              }}
              step={1}
              value={focused.frame}
            />
            <span className="text-muted-foreground text-xs">frame</span>
          </FieldRow>
          <div className="flex flex-col gap-2">
            <span className="text-muted-foreground text-xs" id={easingId}>
              Easing in
            </span>
            <EasingCurve
              easing={focused.easing}
              label={
                easingOptions.find(({value}) => value === focused.easing)
                  ?.label ?? focused.easing
              }
            />
            <div
              aria-labelledby={easingId}
              className="grid grid-cols-2 gap-1"
              role="group"
            >
              {easingOptions.map(option => (
                <Toggle
                  className="justify-start text-xs sm:text-xs"
                  key={option.value}
                  onPressedChange={() =>
                    store.setEasing(item.id, focused.id, option.value)
                  }
                  pressed={focused.easing === option.value}
                  size="sm"
                  variant="outline"
                >
                  {option.label}
                </Toggle>
              ))}
            </div>
          </div>
          <p className="text-muted-foreground text-xs">
            Sets {Object.keys(focused.values).length} of the fields. The easing
            shapes the move from the keyframe before this one.
          </p>
          <div className="flex flex-wrap gap-1">
            <Button
              onClick={() => {
                store.removeKeyframe(item.id, focused.id);
                onSelectKeyframe(item.id, null);
              }}
              size="sm"
              variant="destructive-outline"
            >
              <TrashIcon />
              Delete keyframe
            </Button>
          </div>
        </>
      ) : (
        <p className="text-muted-foreground text-xs">
          {hasKeyframes(item)
            ? 'No keyframe at this frame. Change a moving field to add one, or pick a keyframe on the timeline.'
            : 'Press Add keyframe or a diamond next to a field, then go to another frame and change the value. The item moves between the two.'}
        </p>
      )}
      {hasKeyframes(item) && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground text-xs">
            {keyframes.length === 1
              ? '1 keyframe'
              : `${keyframes.length} keyframes`}
          </span>
          <Button
            onClick={() => {
              store.clearMotion(item.id, itemType, frame);
              onSelectKeyframe(item.id, null);
            }}
            size="sm"
            variant="ghost"
          >
            Remove all motion
          </Button>
        </div>
      )}
    </Section>
  );
}

/** The Code tab: the selected item's own code, and the error it last gave. */
function CodePanel({
  item,
  itemType,
  store,
}: {
  item: EditorItem;
  itemType: ItemType;
  store: ItemsStore;
}) {
  const hintId = useId();
  const error = useCodeError(item.id);
  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-2 px-2 pt-1 pb-2">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md border bg-muted text-muted-foreground">
          <itemType.icon />
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium text-sm">{item.name}</p>
          <p className="text-muted-foreground text-xs">{itemType.label}</p>
        </div>
      </div>
      <Section title="Code">
        <textarea
          aria-describedby={hintId}
          aria-label="Code"
          className={cn(
            fieldControl,
            'min-h-40 resize-y py-1.5 font-mono text-xs sm:text-xs',
          )}
          onChange={event =>
            store.update(item.id, {code: event.currentTarget.value})
          }
          placeholder="node.rotation(time * 90);"
          spellCheck={false}
          value={item.code ?? ''}
        />
        <p className="text-muted-foreground text-xs" id={hintId}>
          Runs before every frame. Use node, time in seconds, frame and values.
        </p>
        {error && (
          <p className="text-destructive-foreground text-xs" role="alert">
            {error}
          </p>
        )}
      </Section>
    </div>
  );
}

function SettingsPanel({
  settings,
  onChange,
  onVideoSizeChange,
  onReset,
  project,
  agents,
}: {
  /** The way to connect AI agents, from the host. */
  agents?: React.ReactNode;
  settings: EditorSettings;
  onChange: (change: Partial<EditorSettings>) => void;
  onVideoSizeChange?: (size: VideoSize) => void;
  onReset: () => void;
  project: Project;
}) {
  const preview = project.meta.getFullPreviewSettings();
  const rendering = project.meta.getFullRenderingSettings();
  const widthId = useId();
  const heightId = useId();

  return (
    <div className="flex flex-col">
      {agents && <Section title="AI agents">{agents}</Section>}
      <Section title="Appearance">
        <FieldRow label="Theme">
          <Select
            onChange={theme => onChange({theme})}
            options={[
              {value: 'system', label: 'System'},
              {value: 'dark', label: 'Dark'},
              {value: 'light', label: 'Light'},
            ]}
            value={settings.theme}
          />
        </FieldRow>
        <FieldRow label="Canvas backdrop">
          <Select
            onChange={viewportBackground => onChange({viewportBackground})}
            options={[
              {value: 'system', label: 'System'},
              {value: 'dark', label: 'Dark'},
              {value: 'light', label: 'Light'},
              {value: 'checker', label: 'Checkerboard'},
            ]}
            value={settings.viewportBackground}
          />
        </FieldRow>
        <ToggleRow
          checked={settings.showTimeline}
          label="Timeline"
          onChange={showTimeline => onChange({showTimeline})}
        />
      </Section>
      <Section title="Layout">
        <FieldRow label="Closed sidebars">
          <Select
            onChange={collapseTo => onChange({collapseTo})}
            options={[
              {value: 'icon', label: 'Show icons'},
              {value: 'offcanvas', label: 'Hide fully'},
            ]}
            value={settings.collapseTo}
          />
        </FieldRow>
        <ToggleRow
          checked={settings.swapSidebars}
          label="Swap sides"
          onChange={swapSidebars => onChange({swapSidebars})}
        />
        <p className="text-muted-foreground text-xs">
          Ctrl+B opens and closes the left sidebar, and Alt+Ctrl+B the right
          one. Drag the edges to resize them.
        </p>
      </Section>
      <Section title="Fonts">
        <FontsSettings />
      </Section>
      <Section title="Items">
        <FieldRow label="New items go">
          <Select
            onChange={newItemLayer => onChange({newItemLayer})}
            options={[
              {value: 'front', label: 'In front'},
              {value: 'back', label: 'Behind'},
            ]}
            value={settings.newItemLayer}
          />
        </FieldRow>
        <FieldRow label="Snap when dragging">
          <NumberInput
            min={0}
            onChange={snap => onChange({snap})}
            step={1}
            value={settings.snap}
          />
          <span className="text-muted-foreground text-xs">px</span>
        </FieldRow>
        <ToggleRow
          checked={settings.showSelection}
          label="Outline the selection"
          onChange={showSelection => onChange({showSelection})}
        />
      </Section>
      <Section title="Video">
        {onVideoSizeChange && (
          <>
            <FieldRow htmlFor={widthId} label="Width">
              <NumberInput
                id={widthId}
                min={MIN_VIDEO_SIDE}
                onChange={width =>
                  onVideoSizeChange(videoSize(width, preview.size.height))
                }
                step={2}
                value={preview.size.width}
              />
              <span className="text-muted-foreground text-xs">px</span>
            </FieldRow>
            <FieldRow htmlFor={heightId} label="Height">
              <NumberInput
                id={heightId}
                min={MIN_VIDEO_SIDE}
                onChange={height =>
                  onVideoSizeChange(videoSize(preview.size.width, height))
                }
                step={2}
                value={preview.size.height}
              />
              <span className="text-muted-foreground text-xs">px</span>
            </FieldRow>
          </>
        )}
        <ReadOnlyRows
          rows={[
            ...(onVideoSizeChange
              ? []
              : ([
                  ['Size', `${preview.size.width} × ${preview.size.height}`],
                ] as [string, string][])),
            ['Preview fps', String(preview.fps)],
            ['Preview scale', String(preview.resolutionScale)],
          ]}
        />
      </Section>
      <Section title="Rendering">
        <ReadOnlyRows
          rows={[
            ['Rendering fps', String(rendering.fps)],
            ['Rendering scale', String(rendering.resolutionScale)],
            ['Exporter', rendering.exporter.name],
          ]}
        />
      </Section>
      <div className="px-2 py-3">
        <Button onClick={onReset} size="sm" variant="outline">
          Reset layout and settings
        </Button>
      </div>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <SidebarGroup className="px-0 py-1.5">
      <SidebarGroupLabel>{title}</SidebarGroupLabel>
      <SidebarGroupContent className="flex flex-col gap-2 px-2">
        {children}
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <FieldRow htmlFor={id} label={label}>
      <Switch checked={checked} id={id} onCheckedChange={onChange} />
    </FieldRow>
  );
}

function ReadOnlyRows({rows}: {rows: [string, string][]}) {
  return (
    <dl className="grid grid-cols-[minmax(4.5rem,38%)_1fr] gap-x-2 gap-y-1 text-xs">
      {rows.map(([label, value]) => (
        <div className="contents" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="font-mono tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
