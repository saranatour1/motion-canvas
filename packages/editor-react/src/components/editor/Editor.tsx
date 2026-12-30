import type { Project } from '@saranatour1/core';
import type React from 'react';
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Group,
  Panel,
  type PanelImperativeHandle,
  Separator,
  useDefaultLayout,
  usePanelRef,
} from 'react-resizable-panels';
import { useProjectFonts } from '../../fonts/useFonts';
import { usePrefersDark } from '../../hooks/useMediaQuery';
import { fitPreview, usePlayer } from '../../hooks/usePlayer';
import { fittedSceneLength, useSceneLength } from '../../hooks/useSceneLength';
import { useVideoSize } from '../../hooks/useVideoSize';
import {
  useClipboardShortcuts,
  useItemCommandShortcuts,
  usePlaybackShortcut,
  usePaletteKey,
  useSettingsKeys,
} from '../../hooks/useEditorShortcuts';
import { withGroupMates } from '../../items/groups';
import { type ItemCommands, ItemMenu } from './ItemMenu';
import {
  type Voiceover,
  VoiceRecorder,
  useVoiceRecording,
} from './VoiceRecorder';
import { useSceneItems } from '../../hooks/useSceneItems';
import { useScenes } from '../../hooks/useScenes';
import { useSoundLevels } from '../../hooks/useSoundLevels';
import { useVideoSound } from '../../hooks/useVideoSound';
import { sceneFrameOf } from '../../hooks/useSceneFrame';
import { clipOf, withClipTrimmed } from '../../items/clips';
import { defaultItemTypes } from '../../items/defaults';
import { valuesAt, withValuesAt } from '../../items/keyframes';
import {
  entriesContext,
  itemUnder,
  moveGroup,
  type SceneEntry,
  sceneEntries,
} from '../../items/graph';
import { canHoldItems } from '../../items/sceneItems';
import { freeSpot } from '../../items/placement';
import { sceneScript, scriptParts } from '../../items/script';
import { lineUpScriptAction } from '../../actions/script';
import type {
  EditorItem,
  ItemType,
  ItemValues,
  NodeLibrary,
} from '../../items/types';
import { type ItemsStore, useItems } from '../../items/useItems';
import { type Account, TopBar } from './TopBar';
import { type ProjectsMenu, ProjectsView, titleOf } from './ProjectsView';
import { BoardView } from './BoardView';
import type { TaskBoard } from '../../project/board';
import { builtinActions, rippleDeleteAction } from '../../actions/builtin';
import { addDiagramShape as addDiagramShapeAction } from '../../actions/diagram';
import { scribbleWipe } from '../../actions/sketch';
import {
  type EditorActions,
  EditorActionsContext,
} from '../../actions/context';
import type { EditorAction } from '../../actions/types';
import {
  type EditorSettings,
  defaultSettings,
  useEditorSettings,
} from '../../settings';
import {
  type ActivityEntry,
  type ActivityHistory,
  type AgentCheckpoints,
  type AgentStep,
  type MediaFile,
  type ProjectClips,
  type ProjectStore,
  type ProjectVersions,
  MediaFilesContext,
  type TranscribeItem,
  TranscribeContext,
  TranscriptsContext,
  type WatchTranscript,
  type UploadMedia,
  UploadMediaContext,
} from '../../project/store';
import type { TimelineTracks } from '../../timelineTracks';
import {
  SidebarInset,
  SidebarProvider,
  type SidebarSide,
  useSidebar,
} from '../ui/sidebar';
import {
  type DiagramShapeKind,
  type NextStep,
  SHAPE_PRESETS,
} from './diagramShapes';
import { type InspectorTab, InspectorSidebar } from './InspectorSidebar';
import { VersionTabs } from './VersionTabs';
import { useLastView } from '../../hooks/useLastView';
import { useVersionPoster } from '../../hooks/useVersionPoster';
import type { SettingsSection } from './SettingsView';
import { CommandPalette } from './CommandPalette';
import { editorCommands } from './commands';
import {
  PlaybackBar,
  PlaybackGroup,
  PlaybackOptions,
  PlaybackTime,
  PlaybackTransport,
} from './PlaybackBar';
import {
  type LibraryTab,
  ProjectSidebar,
  useLibraryTab,
} from './ProjectSidebar';
import {
  EmptySceneHint,
  QuickMediaDropHint,
  QuickMediaStatus,
  useQuickMedia,
} from './QuickMedia';
import { useAgentMarks } from './agents';
import { type LiveCursors, personColor } from './liveCursors';
import { AgentsButton } from './AgentsButton';
import { Timeline } from './Timeline';
import { Viewport } from './Viewport';

const Teleprompter = lazy(() =>
  import('./Teleprompter').then(module => ({ default: module.Teleprompter })),
);
const SettingsView = lazy(() =>
  import('./SettingsView').then(module => ({ default: module.SettingsView })),
);

const separator =
  'bg-border transition-colors hover:bg-ring data-[separator=active]:bg-ring';

const LAYOUT_KEY = 'motion-canvas-editor:layout';

export interface EditorProps {
  project: Project;
  /**
   * The node classes of the project's own 2D library, by name. Without them
   * items can't be added to scenes.
   */
  library?: NodeLibrary;
  /** The kinds of items that can be added. Defaults to `defaultItemTypes`. */
  itemTypes?: ItemType[];
  /**
   * The project variable the scenes take their length from, in seconds. When
   * it's given, the timeline has a field to change the length.
   */
  sceneLengthVariable?: string;
  /**
   * Where projects are saved besides the browser. Without it, items are kept
   * in this browser only.
   */
  projectStore?: ProjectStore;
  /**
   * Uploads a file picked for an image or a video and resolves to its URL.
   * Without it, those items take a URL only.
   */
  uploadMedia?: UploadMedia;
  /**
   * Transcribes a video or audio item into captions. Without it, captions
   * are typed or imported, and voiceovers aren't transcribed.
   */
  transcribe?: TranscribeItem;
  transcripts?: WatchTranscript;
  /** Who is signed in. With it, their picture opens a menu to sign out. */
  account?: Account;
  /** Shown in the settings as the way to connect AI agents. */
  agents?: React.ReactNode;
  /** Sharing the project with other people, in the top bar beside Export. */
  share?: React.ReactNode;
  /**
   * Shows the project without letting it change, for someone who joined to
   * watch. Edits are refused and the controls that make them are hidden.
   */
  readOnly?: boolean;
  /** Other people's cursors on the canvas, and where to send the person's own. */
  cursors?: LiveCursors;
  /** Called with the scene and the item the person is looking at, as they change. */
  onLook?: (look: { scene?: string; item?: string }) => void;
  /**
   * The name the items are saved under, when it isn't the project's own
   * name, so one compiled project can hold many of the person's projects.
   */
  projectName?: string;
  /**
   * The person's other projects, for the menu on the project's name that
   * opens one or starts a new one. Without it, the name is plain text.
   */
  projects?: ProjectsMenu;
  /**
   * Actions to offer besides the built-in ones (`builtinActions`), for
   * example from an extension. UI inside the editor, such as a command
   * palette, lists and runs them with `useEditorActions`.
   */
  actions?: EditorAction[];
  /**
   * The files of the media library, such as everything the person uploaded,
   * or `undefined` while they load or when the host keeps no list. Files
   * uploaded in the library are shown either way.
   */
  media?: MediaFile[];
  /** Deletes a file from the media library for good. Without it, files can't be deleted. */
  deleteMedia?: (file: MediaFile) => Promise<unknown>;
  /**
   * The project's saved changes for the Activity tab, newest first, with the
   * AI app and tool behind each agent's change. `null` while they load;
   * without it, the tab is hidden.
   */
  activity?: ActivityEntry[] | null;
  /** Agents' tool calls on the project as they happen, newest first, each an evlog wide event, for the Activity tab. */
  agentSteps?: AgentStep[];
  /** Shows what each logged change did and takes the project back to it. */
  history?: ActivityHistory;
  /**
   * The jobs agents split into checkpoints, shown in the Activity tab as
   * each is ticked off.
   */
  checkpoints?: AgentCheckpoints;
  /**
   * The person's board of issues for their videos, opened from the Activity
   * tab and the command palette. This video's open issues show in the tab.
   */
  board?: TaskBoard;
  /**
   * The clips agents suggested from the project, for the Clips tab, where
   * the person opens, approves or rejects each. Without it, the tab is hidden.
   */
  clips?: ProjectClips;
  /**
   * The original video and its versions, for the tabs over the canvas and
   * the media library. Without it, both are hidden.
   */
  versions?: ProjectVersions;
}

/** The space between a diagram step and the next. */
const STEP_GAP = 120;
/** How far a new item steps aside from one already in its place. */
const CASCADE = 60;

function areaOf(type: ItemType, values: ItemValues) {
  const bounds = type.bounds?.(values) ?? { width: 200, height: 200 };
  const scale = Number(values.scale ?? 1);
  return { width: bounds.width * scale, height: bounds.height * scale };
}

/**
 * The editor layout: a bar across the top, a sidebar on each side of the
 * viewport and its playback bar, and the timeline across the whole width at
 * the bottom.
 *
 * @remarks
 * The left sidebar lists the scenes, the items that can be added to the
 * current scene and the items in it. The right one edits the selected item
 * and the editor's settings. Both can be resized, collapsed and swapped, and
 * the layout, the settings and the items are saved in the browser.
 */
export function Editor({
  project,
  library,
  itemTypes = defaultItemTypes,
  sceneLengthVariable,
  projectStore,
  uploadMedia,
  transcribe,
  transcripts,
  account,
  agents,
  share,
  readOnly = false,
  cursors,
  onLook,
  actions,
  media,
  deleteMedia,
  projectName,
  projects,
  activity,
  agentSteps,
  history,
  checkpoints,
  board,
  clips,
  versions,
}: EditorProps) {
  const name = projectName ?? project.name;
  const handle = usePlayer(project);
  const player = handle?.player ?? null;
  const [sceneSeconds, setSceneSeconds] = useSceneLength(
    player,
    project,
    sceneLengthVariable,
    name,
  );
  const [, setVideoSize] = useVideoSize(handle, project, name, projectStore);
  const [settings, setSettings] = useEditorSettings();
  const store = useItems(name, projectStore, readOnly);
  const itemsSaved = store.saved;
  const transcribeHere = useMemo(
    () =>
      transcribe
        ? async (item: string, fps: number) => {
            await itemsSaved();
            return transcribe(name, item, fps);
          }
        : null,
    [transcribe, name, itemsSaved],
  );
  const runItems = store.run;

  const fittedProject = useRef<string | null>(null);
  useEffect(() => {
    if (!player || !sceneLengthVariable || sceneSeconds !== null) return;
    if (store.sync === 'loading' || fittedProject.current === name) return;
    fittedProject.current = name;
    const end = Math.max(0, ...store.items.map(item => item.clip?.end ?? 0));
    if (end <= 0) return;
    setSceneSeconds(fittedSceneLength(player.status.framesToSeconds(end)));
  }, [
    player,
    sceneLengthVariable,
    sceneSeconds,
    name,
    store.sync,
    store.items,
    setSceneSeconds,
  ]);
  const growScene = (frames: number) => {
    if (!player || !sceneLengthVariable) return;
    const seconds = Math.ceil(player.status.framesToSeconds(frames) * 10) / 10;
    if (sceneSeconds === null || seconds > sceneSeconds) {
      setSceneSeconds(seconds);
    }
  };
  const editorActions = useMemo<EditorActions>(() => {
    const list = [...builtinActions, ...(actions ?? [])];
    return {
      actions: list,
      run(name, args) {
        const action = list.find(candidate => candidate.name === name);
        if (!action) throw new Error(`There is no action named ${name}.`);
        return runItems(action, args, {
          label: type => itemTypes.find(item => item.type === type)?.label,
          itemType: type => itemTypes.find(item => item.type === type),
          fps: player?.status.fps ?? 60,
          sceneLength: name => {
            const scene = player?.playback.onScenesRecalculated.current.find(
              each => each.name === name,
            );
            return scene && scene.lastFrame - scene.firstFrame;
          },
        });
      },
    };
  }, [actions, runItems, itemTypes, player]);
  useProjectFonts(name);
  const sceneItems = useSceneItems(player, library, store.items, itemTypes);
  const { scenes, current } = useScenes(player);
  // The last selected item is the main one, shown in the inspector.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  /** The item the pointer is over in the layers list or the timeline. */
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const stepMarks = useAgentMarks(agentSteps, store.items, checkpoints?.list);
  const agentMarks = [
    ...stepMarks,
    ...(cursors?.others ?? []).flatMap(cursor =>
      cursor.item && store.items.some(item => item.id === cursor.item)
        ? [
            {
              id: cursor.item,
              color: personColor(cursor.id).hex,
              label: cursor.name,
            },
          ]
        : [],
    ),
  ];
  const [tab, setTab] = useState<InspectorTab>('inspect');
  const [settingsSection, setSettingsSection] =
    useState<SettingsSection | null>(null);
  const closeSettings = useCallback(() => setSettingsSection(null), []);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const closeProjects = useCallback(() => setProjectsOpen(false), []);
  const [boardOpen, setBoardOpen] = useState<{ focus?: string } | null>(null);
  const closeBoard = useCallback(() => setBoardOpen(null), []);
  const [libraryTab, setLibraryTab] = useLibraryTab();

  const changeSettings = useCallback(
    (change: Partial<EditorSettings>) =>
      setSettings(previous => ({ ...previous, ...change })),
    [setSettings],
  );

  const changeTracks = useCallback(
    (change: Partial<TimelineTracks>) =>
      setSettings(previous => ({
        ...previous,
        timelineTracks: { ...previous.timelineTracks, ...change },
      })),
    [setSettings],
  );

  const prefersDark = usePrefersDark();
  const dark =
    settings.theme === 'system' ? prefersDark : settings.theme === 'dark';
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
  }, [dark]);

  // Items belong to a scene, so only an item of the current scene can stay
  // selected.
  const selectedHere = withGroupMates(store.items, selectedIds).filter(id =>
    store.items.some(item => item.id === id && item.scene === current?.name),
  );
  const selectedId = selectedHere.at(-1) ?? null;
  const selected = store.items.find(item => item.id === selectedId) ?? null;
  const lookingAt = selected?.name;
  const lookingAtScene = scenes.length > 1 ? current?.name : undefined;
  useEffect(() => {
    onLook?.({
      ...(lookingAtScene === undefined ? {} : { scene: lookingAtScene }),
      ...(lookingAt === undefined ? {} : { item: lookingAt }),
    });
  }, [onLook, lookingAtScene, lookingAt]);
  const selectedType = selected
    ? (itemTypes.find(type => type.type === selected.type) ?? null)
    : null;

  const [keyframeId, setKeyframeId] = useState<string | null>(null);
  // Only a keyframe of the selected item can stay selected.
  const ownKeyframe = selected?.keyframes?.find(({ id }) => id === keyframeId);
  const selectedKeyframe = ownKeyframe?.id ?? null;

  const selectMany = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    setKeyframeId(null);
  }, []);

  const select = useCallback(
    (id: string | null) => selectMany(id ? [id] : []),
    [selectMany],
  );

  const restoreSelection = useCallback(
    (ids: string[]) => {
      if (ids.length > 0) selectMany(ids);
      return ids;
    },
    [selectMany],
  );

  const loaded = store.sync !== 'loading';
  const itemIds = useMemo(
    () => store.items.map(item => item.id),
    [store.items],
  );
  useLastView(name, player, loaded, itemIds, selectedIds, selectMany);
  useVersionPoster(name, store.items, loaded, versions);

  const selectKeyframe = useCallback((id: string, keyframe: string | null) => {
    setSelectedIds([id]);
    setKeyframeId(keyframe);
    if (keyframe) setTab('motion');
  }, []);

  /** The current scene's frame, which keyframes count by. */
  const sceneFrame = useCallback(
    () => (player ? sceneFrameOf(player, current) : 0),
    [player, current],
  );

  /** An item's values at the current frame, with its keyframes applied. */
  const currentValues = useCallback(
    (item: EditorItem) =>
      valuesAt(
        item,
        itemTypes.find(type => type.type === item.type),
        sceneFrame(),
      ),
    [itemTypes, sceneFrame],
  );

  const canAddItems: true | string = readOnly
    ? 'You joined to watch, so this video can’t be changed here.'
    : !library
      ? 'This project was loaded without its node library, so items can’t be added.'
      : current && !canHoldItems(current)
        ? 'Items can only be added to 2D scenes.'
        : true;

  /** The items of the current scene, for fields that pick another item. */
  const sceneItemsHere = store.items.filter(
    item => item.scene === current?.name,
  );
  const connectorType =
    itemTypes.find(type => type.type === 'connector') ?? null;
  /** Whether items of a type join others, so they have no place of their own. */
  const joinsItems = (type: string) =>
    itemTypes
      .find(other => other.type === type)
      ?.fields.some(field => field.type === 'item') ?? false;

  const addItem = (type: ItemType, given: ItemValues = {}) => {
    if (!current) return;
    // A new connector starts from the selected item to the newest other one.
    const ends = type.fields.filter(field => field.type === 'item');
    const values: ItemValues = { ...given };
    if (ends.length >= 2 && selected && !joinsItems(selected.type)) {
      const other = sceneItemsHere
        .filter(item => item.id !== selected.id && !joinsItems(item.type))
        .at(-1);
      values[ends[0].key] = selected.id;
      if (other) values[ends[1].key] = other.id;
    }
    if (
      !joinsItems(type.type) &&
      type.fields.some(field => field.key === 'x') &&
      given.x === undefined &&
      given.y === undefined
    ) {
      const entries = sceneEntries(
        store.items,
        itemTypes,
        current.name,
        currentValues,
      ).filter(entry => !joinsItems(entry.type.type));
      const start = {
        x: Number(type.defaults.x ?? 0),
        y: Number(type.defaults.y ?? 0),
      };
      const frame = project.meta.shared.size.get();
      const shownArea = (id: string) => {
        const box = sceneItems?.itemBox(id);
        if (!box) return null;
        const scale = Math.hypot(box.toScene.a, box.toScene.b);
        return { width: box.width * scale, height: box.height * scale };
      };
      const spot = freeSpot(
        entries.map(entry => ({
          x: Number(entry.values.x ?? 0),
          y: Number(entry.values.y ?? 0),
          ...areaOf(entry.type, entry.values),
          ...shownArea(entry.item.id),
        })),
        areaOf(type, { ...type.defaults, ...values }),
        { width: frame.x, height: frame.y },
        start,
      ) ?? {
        x: start.x + CASCADE * (entries.length % 8),
        y: start.y + CASCADE * (entries.length % 8),
      };
      values.x = spot.x;
      values.y = spot.y;
    }
    const id = store.add(
      type,
      current.name,
      type.background ? 'back' : settings.newItemLayer,
      values,
    );
    select(id);
    return id;
  };

  const shapeType = itemTypes.find(type => type.type === 'shape') ?? null;

  /**
   * Adds a labeled shape for a diagram. With an item selected, the shape
   * goes after it, below or to its right, joined to it by an arrow, so a
   * diagram is built one step at a time.
   */
  const addDiagramShape = (shape: DiagramShapeKind, next: NextStep) => {
    if (!current || !shapeType) return;
    const values: ItemValues = {
      ...shapeType.defaults,
      ...SHAPE_PRESETS[shape],
    };
    const width = Number(values.width);
    const height = Number(values.height);
    const entries = sceneEntries(
      store.items,
      itemTypes,
      current.name,
      currentValues,
    );
    const after = entries.find(
      entry => entry.item.id === selected?.id && !joinsItems(entry.type.type),
    );
    // A first shape starts near the top, or the left, so the steps after it
    // have room on the canvas.
    const canvas = project.meta.shared.size.get();
    let x = next === 'down' ? 0 : -canvas.x / 2 + STEP_GAP + width / 2;
    let y = next === 'down' ? -canvas.y / 2 + STEP_GAP / 2 + height / 2 : 0;
    if (after) {
      const scale = Math.abs(Number(after.values.scale ?? 1));
      const bounds = after.type.bounds?.(after.values) ?? {
        width: 0,
        height: 0,
      };
      x = Number(after.values.x ?? 0);
      y = Number(after.values.y ?? 0);
      const down = y + (bounds.height * scale) / 2 + STEP_GAP + height / 2;
      const right = x + (bounds.width * scale) / 2 + STEP_GAP + width / 2;
      const fitsDown = down + height / 2 <= canvas.y / 2;
      const fitsRight = right + width / 2 <= canvas.x / 2;
      if (fitsDown && (next === 'down' || !fitsRight)) {
        y = down;
      } else if (fitsRight) {
        x = right;
      } else {
        const spot = freeSpot(
          entries
            .filter(entry => !joinsItems(entry.type.type))
            .map(entry => ({
              x: Number(entry.values.x ?? 0),
              y: Number(entry.values.y ?? 0),
              ...areaOf(entry.type, entry.values),
            })),
          { width, height },
          { width: canvas.x, height: canvas.y },
          { x, y: down },
        );
        x = spot?.x ?? x;
        y = spot?.y ?? down;
      }
    }
    // Step aside from shapes already there, as a branch does.
    for (
      let tries = 0;
      tries < 12 && itemUnder(entries, { x, y }, entry => entry === after);
      tries++
    ) {
      if (next === 'down') x += width + STEP_GAP / 2;
      else y += height + STEP_GAP / 2;
    }
    const id = crypto.randomUUID();
    runItems(
      addDiagramShapeAction,
      {
        scene: current.name,
        id,
        values: { ...values, x: Math.round(x), y: Math.round(y) },
        layer: settings.newItemLayer,
        ...(after ? { from: after.item.id } : {}),
      },
      {
        label: type => itemTypes.find(item => item.type === type)?.label,
        fps: 60,
      },
    );
    select(id);
  };

  /** Adds an image, a video or a sound from the media library. */
  const addMedia = (file: MediaFile) => {
    const kind = file.type.startsWith('video/')
      ? 'video'
      : file.type.startsWith('audio/')
        ? 'audio'
        : 'image';
    const type = itemTypes.find(other => other.type === kind);
    if (!type) return;
    const id = addItem(type, { src: file.url });
    if (id && kind !== 'image') fitSceneToVideo(id, file.url, kind === 'video');
  };

  /**
   * Adds a recorded voiceover as an audio item, from the frame its recording
   * started at, growing the scene to fit it, and transcribes it into captions
   * when asked. Resolves once the captions are written and the voiceover is
   * lined up with the scene's speaker notes.
   */
  const addVoiceover = async (voiceover: Voiceover) => {
    const type = itemTypes.find(other => other.type === 'audio');
    if (!type || !current || !player) return;
    const id = store.add(type, current.name, settings.newItemLayer, {
      src: voiceover.url,
    });
    const length = Math.max(current.lastFrame - current.firstFrame, 1);
    const start = Math.min(voiceover.frame, length - 1);
    const recorded =
      start + Math.max(1, player.status.secondsToFrames(voiceover.seconds));
    const end = sceneLengthVariable ? recorded : Math.min(recorded, length);
    growScene(end);
    store.update(id, {
      name: voiceover.name.replace(/\.\w+$/, ''),
      clip: { start, end },
    });
    select(id);
    const scene = current.name;
    const cuesNow = () =>
      store
        .latest()
        .find(item => item.type === 'captions' && item.scene === scene)?.values
        .cues;
    const before = cuesNow();
    let failed: unknown = null;
    if (voiceover.transcribe && transcribeHere) {
      try {
        await transcribeHere(id, player.status.fps);
        for (let waited = 0; cuesNow() === before && waited < 10_000;) {
          await new Promise(resolve => setTimeout(resolve, 250));
          waited += 250;
        }
      } catch (thrown) {
        failed = thrown;
      }
    }
    const notes = sceneScript(store.latest(), scene);
    if (scriptParts(String(notes?.values.text ?? '')).length > 0) {
      editorActions.run(lineUpScriptAction.name, {
        id,
        marks: voiceover.marks,
      });
    }
    if (failed) throw failed;
  };

  const recording = useVoiceRecording({
    player,
    scene: current,
    upload: uploadMedia,
    canTranscribe: transcribeHere !== null,
    onDone: addVoiceover,
  });
  const script = current ? sceneScript(store.items, current.name) : undefined;
  const [reading, setReading] = useState<{
    part: number;
    paused: boolean;
  } | null>(null);

  /**
   * Once a new video's length is known, makes the scene at least that long,
   * where the editor sets the scene's length, and ends the video's clip where
   * the video ends, so the timeline shows where it stops. A sound, such as
   * music, leaves the scene as it is (`grow` false), and only ends early when
   * it is shorter than the scene.
   */
  const fitSceneToVideo = (id: string, src: string, grow = true) => {
    if (!player || !current) return;
    const scene = current;
    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.addEventListener(
      'loadedmetadata',
      () => {
        const seconds = probe.duration;
        probe.removeAttribute('src');
        probe.load();
        if (!Number.isFinite(seconds) || seconds <= 0) return;
        const sceneLength = player.status.framesToSeconds(
          Math.max(scene.lastFrame - scene.firstFrame, 0),
        );
        if (!grow && seconds >= sceneLength) return;
        if (grow && sceneLengthVariable && seconds > sceneLength) {
          // Rounded up to a tenth, so the last frame of the video shows.
          setSceneSeconds(Math.ceil(seconds * 10) / 10);
        }
        store.update(id, {
          clip: { start: 0, end: player.status.secondsToFrames(seconds) },
        });
      },
      { once: true },
    );
    probe.src = src;
  };

  /** The shown items of the current scene, with their current values. */
  const entries = useCallback(
    () => sceneEntries(store.items, itemTypes, current?.name, currentValues),
    [store.items, itemTypes, current, currentValues],
  );

  /** Adds an arrow drawn on the canvas. */
  const drawArrow = (values: ItemValues) => {
    if (!current || !connectorType) return;
    select(
      store.add(connectorType, current.name, settings.newItemLayer, values),
    );
  };

  const sketchType = itemTypes.find(type => type.type === 'sketch') ?? null;

  const addScribbleWipe = () => {
    if (!current || !player) return;
    const fps = player.status.fps;
    const length = current.lastFrame - current.firstFrame;
    const frame = sceneFrame();
    const index = scenes.indexOf(current);
    const next = scenes[index + 1];
    const across =
      next !== undefined && canHoldItems(next) && length - frame < fps / 2;
    const size = project.meta.shared.size.get();
    runItems(
      scribbleWipe,
      {
        scene: current.name,
        time: (across ? length : frame) / fps,
        width: size.x,
        height: size.y,
        ...(across ? { nextScene: next.name } : {}),
      },
      { fps },
    );
  };
  const addSketchItem = (values: ItemValues) => {
    if (!current || !sketchType) return;
    select(store.add(sketchType, current.name, settings.newItemLayer, values));
  };

  /** Adds a connector from the selected item to another one. */
  const connect = (from: string, to: string) => {
    if (!current || !connectorType) return;
    select(
      store.add(connectorType, current.name, settings.newItemLayer, {
        from,
        to,
      }),
    );
  };

  const currentLength = current
    ? Math.max(current.lastFrame - current.firstFrame, 1)
    : 1;
  const trimContext = useMemo(
    () =>
      player
        ? {
            itemTypes,
            sceneLength: currentLength,
            framesToSeconds: (frames: number) =>
              player.status.framesToSeconds(frames),
          }
        : null,
    [player, itemTypes, currentLength],
  );
  useItemShortcuts({
    selectedIds: selectedHere,
    entries,
    selectedKeyframe,
    store,
    select,
    selectKeyframe,
    sceneFrame,
    trim: trimContext,
  });
  const undoable = useMemo(
    () => ({
      ...store,
      undo: () => restoreSelection(store.undo()),
      redo: () => restoreSelection(store.redo()),
    }),
    [store, restoreSelection],
  );
  useHistoryShortcuts(undoable);
  useFixedPage();
  usePlaybackShortcut(player);
  useClipboardShortcuts({
    store,
    selectedIds: selectedHere,
    scene: current?.name ?? null,
    selectMany,
  });
  useSettingsKeys(shortcuts =>
    setSettingsSection(open =>
      shortcuts ? 'Shortcuts' : open ? null : 'Appearance',
    ),
  );
  const selectedItems = store.items.filter(item =>
    selectedHere.includes(item.id),
  );
  const itemCommands: ItemCommands = {
    available: command => {
      if (command === 'group') {
        return (
          new Set(selectedItems.map(item => item.group ?? item.id)).size > 1
        );
      }
      if (command === 'ungroup') return selectedItems.some(item => item.group);
      return selectedItems.length > 0;
    },
    run: command =>
      command === 'group' || command === 'ungroup'
        ? editorActions.run(`item.${command}`, { items: selectedHere })
        : editorActions.run('item.arrange', {
            items: selectedHere,
            to: command,
          }),
  };
  useItemCommandShortcuts(itemCommands);
  usePaletteKey(() => setPaletteOpen(open => !open));
  const openLibraryTab = (tab: LibraryTab) => {
    setLibraryTab(tab);
    const side = settings.swapSidebars ? 'right' : 'left';
    changeSettings({ sidebars: { ...settings.sidebars, [side]: true } });
  };
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const openAddMenu = () => {
    const side = settings.swapSidebars ? 'right' : 'left';
    changeSettings({ sidebars: { ...settings.sidebars, [side]: true } });
    setAddMenuOpen(true);
  };
  const commands = paletteOpen
    ? editorCommands({
        player,
        undo: undoable.undo,
        redo: undoable.redo,
        settings,
        onSettingsChange: changeSettings,
        openSettings: setSettingsSection,
        agents: agents !== undefined,
        libraryTabs: [
          'media',
          'layers',
          'words',
          ...(clips ? (['clips'] as const) : []),
          ...(activity === undefined ? [] : (['activity'] as const)),
        ],
        onLibraryTab: openLibraryTab,
        openBoard: board ? () => setBoardOpen({}) : undefined,
        itemTypes: canAddItems === true ? itemTypes : [],
        onAdd: type => addItem(type),
        items: sceneItemsHere,
        onSelect: select,
        itemCommands,
      })
    : [];
  useVideoSound(player, current, store.items, itemTypes);
  useSoundLevels(player, store.items);

  const resetAll = () => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(LAYOUT_KEY)) localStorage.removeItem(key);
    }
    setSettings(defaultSettings);
    window.location.reload();
  };

  const quickMedia = useQuickMedia({
    upload: uploadMedia ?? null,
    canAdd: canAddItems,
    onAdd: addMedia,
  });

  const renderProjectSidebar = (side: SidebarSide) => (
    <ProjectSidebar
      addMenuOpen={addMenuOpen}
      onAddMenuOpenChange={setAddMenuOpen}
      activity={activity}
      steps={agentSteps}
      history={history}
      checkpoints={checkpoints}
      board={
        board && {
          board,
          video: titleOf(projects, name),
          onOpen: focus => setBoardOpen(focus ? { focus } : {}),
        }
      }
      clips={clips}
      versions={versions}
      projectName={name}
      canAddItems={canAddItems}
      collapsible={settings.collapseTo}
      currentScene={current}
      itemTypes={itemTypes}
      mediaFiles={media}
      onDeleteMedia={deleteMedia}
      onAdd={type => addItem(type)}
      onAddMedia={addMedia}
      onAddDiagramShape={shapeType ? addDiagramShape : undefined}
      onScribbleWipe={sketchType ? addScribbleWipe : undefined}
      onTabChange={setLibraryTab}
      onReadThrough={() => setReading({ part: 0, paused: false })}
      tab={libraryTab}
      onHover={setHoveredId}
      itemCommands={itemCommands}
      onSelect={select}
      onSelectMany={selectMany}
      player={player}
      project={project}
      scenes={scenes}
      selectedId={selected?.id ?? null}
      selectedIds={selectedHere}
      side={side}
      store={store}
    />
  );
  const renderInspectorSidebar = (side: SidebarSide) => (
    <InspectorSidebar
      readOnly={readOnly}
      collapsible={settings.collapseTo}
      item={selected}
      itemType={selectedType}
      onConnect={connectorType ? connect : undefined}
      targets={sceneItemsHere
        .filter(item => !joinsItems(item.type))
        .map(item => ({ value: item.id, label: item.name }))}
      onSelect={select}
      onSelectKeyframe={selectKeyframe}
      onVideoSizeChange={setVideoSize}
      sceneLength={
        sceneLengthVariable
          ? { seconds: sceneSeconds, onChange: setSceneSeconds }
          : undefined
      }
      onSceneGrow={growScene}
      onTabChange={setTab}
      player={player}
      project={project}
      scene={current}
      selectedKeyframe={selectedKeyframe}
      side={side}
      store={store}
      tab={tab}
    />
  );

  const showOnCanvas = (changes: { id: string; values: ItemValues }[]) => {
    if (!sceneItems) return;
    const frame = sceneFrame();
    const byId = new Map(changes.map(change => [change.id, change.values]));
    sceneItems.setItems(
      store.items.map(item => {
        const values = byId.get(item.id);
        return values
          ? withValuesAt(item, values, frame, () => crypto.randomUUID())
          : item;
      }),
    );
  };

  const viewport = handle && (
    <Viewport
      currentValues={currentValues}
      cursors={
        cursors && {
          others: cursors.others,
          onMove: at =>
            cursors.onMove(
              at && (selectedId === null ? at : { ...at, item: selectedId }),
            ),
        }
      }
      readOnly={readOnly}
      itemTypes={itemTypes}
      items={store.items}
      onChange={changes => store.setMany(changes, sceneFrame())}
      onPreview={showOnCanvas}
      onShown={pixels => fitPreview(project, pixels)}
      onDrawArrow={
        connectorType && canAddItems === true ? drawArrow : undefined
      }
      onSketch={sketchType && canAddItems === true ? addSketchItem : undefined}
      onResize={(id, values) => store.setValues(id, values, sceneFrame())}
      onSelect={select}
      onSelectMany={selectMany}
      player={handle.player}
      sceneItems={sceneItems}
      sceneName={current?.name}
      agentMarks={agentMarks}
      hoveredId={hoveredId}
      selectedIds={selectedHere}
      settings={settings}
      stage={handle.stage}
      typeOf={item => itemTypes.find(type => type.type === item.type)}
    />
  );

  const timeline = handle && (
    <Timeline
      agentMarks={agentMarks}
      options={
        <PlaybackGroup>
          <PlaybackOptions
            onSizeChange={setVideoSize}
            player={handle.player}
            project={project}
          />
        </PlaybackGroup>
      }
      transport={
        <PlaybackGroup>
          <PlaybackTransport player={handle.player} />
          <PlaybackTime player={handle.player} />
        </PlaybackGroup>
      }
      itemTypes={itemTypes}
      onHover={setHoveredId}
      onSelect={select}
      onSelectKeyframe={selectKeyframe}
      onTracksChange={changeTracks}
      player={handle.player}
      project={project}
      scene={current}
      scenes={scenes}
      selectedId={selected?.id ?? null}
      selectedKeyframe={selectedKeyframe}
      store={store}
      collapsed={settings.timelineCollapsed}
      onCollapsedChange={timelineCollapsed =>
        changeSettings({ timelineCollapsed })
      }
      tracks={settings.timelineTracks}
    />
  );

  const fullPage =
    settingsSection !== null ||
    (projects && projectsOpen) ||
    (board && boardOpen);
  const topBar = (
    <TopBar
      account={account}
      activity={
        activity !== undefined && (
          <AgentsButton
            onOpen={() =>
              openLibraryTab(libraryTab === 'activity' ? 'media' : 'activity')
            }
            open={libraryTab === 'activity'}
            steps={agentSteps}
          />
        )
      }
      onSearch={() => setPaletteOpen(true)}
      onShowProjects={() => {
        setSettingsSection(null);
        setBoardOpen(null);
        setProjectsOpen(true);
      }}
      onSettingsOpenChange={open =>
        setSettingsSection(open ? 'Appearance' : null)
      }
      settingsOpen={settingsSection !== null}
      record={
        uploadMedia &&
        player &&
        canAddItems === true && (
          <VoiceRecorder recording={recording} scene={current} />
        )
      }
      onThemeChange={theme => changeSettings({ theme })}
      theme={settings.theme}
      itemTypes={itemTypes}
      library={library}
      project={project}
      projectName={name}
      projects={projects}
      sceneName={scenes.length > 1 ? current?.name : undefined}
      share={share}
      readOnly={readOnly}
      page={Boolean(fullPage)}
      store={undoable}
    />
  );

  const canvas = (
    <div className="relative h-full min-h-0 flex-1">
      <ItemMenu commands={itemCommands}>{viewport}</ItemMenu>
      {script &&
        (recording.live ? (
          <Suspense>
            <Teleprompter
              listen
              onPartChange={recording.showPart}
              part={recording.part}
              paused={recording.state === 'paused'}
              text={String(script.values.text ?? '')}
            />
          </Suspense>
        ) : (
          reading && (
            <Suspense>
              <Teleprompter
                listen={false}
                onClose={() => setReading(null)}
                onPartChange={part => setReading({ ...reading, part })}
                onTogglePause={() =>
                  setReading({ ...reading, paused: !reading.paused })
                }
                part={reading.part}
                paused={reading.paused}
                text={String(script.values.text ?? '')}
              />
            </Suspense>
          )
        ))}
      {canAddItems === true && sceneItemsHere.length === 0 && (
        <EmptySceneHint
          onAddElement={openAddMenu}
          onUseAgent={
            agents === undefined
              ? undefined
              : () => setSettingsSection('AI agents')
          }
          onUpload={quickMedia.sendAll}
        />
      )}
    </div>
  );

  const workspace = (
    <MainLayout
      center={
        <SidebarInset>
          {!fullPage && topBar}
          {!fullPage && versions && (
            <VersionTabs current={name} versions={versions} />
          )}
          {settings.showTimeline && timeline ? (
            <div className="min-h-0 flex-1">
              <WorkspaceLayout
                bottom={timeline}
                collapsed={settings.timelineCollapsed}
                onCollapsedChange={timelineCollapsed =>
                  changeSettings({ timelineCollapsed })
                }
                top={canvas}
              />
            </div>
          ) : (
            <>
              {canvas}
              {handle && (
                <PlaybackBar
                  onSizeChange={setVideoSize}
                  player={handle.player}
                  project={project}
                />
              )}
            </>
          )}
        </SidebarInset>
      }
      collapseTo={settings.collapseTo}
      // Keyed so that the panels are set up again for the new size of a
      // collapsed sidebar.
      key={settings.collapseTo}
      left={
        settings.swapSidebars
          ? renderInspectorSidebar('left')
          : renderProjectSidebar('left')
      }
      right={
        settings.swapSidebars
          ? renderProjectSidebar('right')
          : renderInspectorSidebar('right')
      }
    />
  );

  return (
    <EditorActionsContext.Provider value={editorActions}>
      <UploadMediaContext.Provider value={uploadMedia ?? null}>
        <MediaFilesContext.Provider value={media}>
          <TranscribeContext.Provider value={transcribeHere}>
            <TranscriptsContext.Provider value={transcripts ?? null}>
              <SidebarProvider
                onOpenChange={sidebars => changeSettings({ sidebars })}
                open={settings.sidebars}
              >
                <div
                  className="relative flex h-dvh w-full flex-col overflow-hidden bg-background text-foreground"
                  {...quickMedia.dropTarget}
                >
                  {fullPage && topBar}
                  <CommandPalette
                    commands={commands}
                    onOpenChange={setPaletteOpen}
                    open={paletteOpen}
                  />
                  <div className="relative min-h-0 flex-1">
                    {projects && projectsOpen && (
                      <ProjectsView
                        current={name}
                        onClose={closeProjects}
                        projects={projects}
                      />
                    )}
                    {board && boardOpen && (
                      <BoardView
                        board={board}
                        focus={boardOpen.focus}
                        onClose={closeBoard}
                      />
                    )}
                    {settingsSection && (
                      <Suspense>
                        <SettingsView
                          agents={agents}
                          onChange={changeSettings}
                          onClose={closeSettings}
                          onReset={resetAll}
                          onSectionChange={setSettingsSection}
                          section={settingsSection}
                          settings={settings}
                        />
                      </Suspense>
                    )}
                    {workspace}
                  </div>
                  {quickMedia.dragging && (
                    <QuickMediaDropHint canAdd={canAddItems} />
                  )}
                  <QuickMediaStatus
                    onDismiss={quickMedia.dismiss}
                    onRetry={quickMedia.retry}
                    pending={quickMedia.pending}
                  />
                </div>
              </SidebarProvider>
            </TranscriptsContext.Provider>
          </TranscribeContext.Provider>
        </MediaFilesContext.Provider>
      </UploadMediaContext.Provider>
    </EditorActionsContext.Provider>
  );
}

function MainLayout({
  left,
  center,
  right,
  collapseTo,
}: {
  left: React.ReactNode;
  center: React.ReactNode;
  right: React.ReactNode;
  collapseTo: EditorSettings['collapseTo'];
}) {
  const layout = useDefaultLayout({
    id: `${LAYOUT_KEY}:main`,
    storage: localStorage,
  });

  return (
    <Group
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
      orientation="horizontal"
    >
      <SidebarPanel collapseTo={collapseTo} side="left">
        {left}
      </SidebarPanel>
      <Separator className={`w-px ${separator}`} />
      <Panel id="center" minSize={320}>
        {center}
      </Panel>
      <Separator className={`w-px ${separator}`} />
      <SidebarPanel collapseTo={collapseTo} side="right">
        {right}
      </SidebarPanel>
    </Group>
  );
}

const SIDEBAR_SIZE = 288;
const SIDEBAR_MIN = 220;
const TIMELINE_SIZE = 208;
const TIMELINE_MIN = 96;

function expandFully(panel: PanelImperativeHandle, size: number, min: number) {
  panel.expand();
  if (panel.getSize().inPixels <= min + 1) panel.resize(size);
}

/**
 * A resizable panel for a sidebar, which collapses to an icon rail, or out of
 * sight, when the sidebar closes. Dragging it closed closes the sidebar.
 */
function SidebarPanel({
  side,
  collapseTo,
  children,
}: {
  side: SidebarSide;
  collapseTo: EditorSettings['collapseTo'];
  children: React.ReactNode;
}) {
  const { open, setOpen } = useSidebar();
  const panel = usePanelRef();
  const isOpen = open[side];

  useEffect(() => {
    const current = panel.current;
    if (!current) return;
    if (isOpen && current.isCollapsed()) {
      expandFully(current, SIDEBAR_SIZE, SIDEBAR_MIN);
    }
    if (!isOpen && !current.isCollapsed()) current.collapse();
  }, [isOpen, panel]);

  return (
    <Panel
      collapsedSize={collapseTo === 'icon' ? 48 : 0}
      collapsible
      defaultSize={SIDEBAR_SIZE}
      id={side}
      maxSize="45"
      minSize={SIDEBAR_MIN}
      onResize={() => {
        const current = panel.current;
        if (current) setOpen(side, !current.isCollapsed());
      }}
      panelRef={panel}
    >
      {children}
    </Panel>
  );
}

/** The height, in pixels, of the timeline's header, which stays when folded. */
const TIMELINE_HEADER = 44;

/**
 * The canvas on top and the timeline under it, between the sidebars.
 */
function WorkspaceLayout({
  top,
  bottom,
  collapsed,
  onCollapsedChange,
}: {
  top: React.ReactNode;
  bottom: React.ReactNode;
  /** Whether the timeline is folded down to its header. */
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
}) {
  const layout = useDefaultLayout({
    id: `${LAYOUT_KEY}:workspace`,
    storage: localStorage,
  });
  const panel = usePanelRef();

  useEffect(() => {
    const current = panel.current;
    if (!current) return;
    if (collapsed && !current.isCollapsed()) current.collapse();
    if (!collapsed && current.isCollapsed()) {
      expandFully(current, TIMELINE_SIZE, TIMELINE_MIN);
    }
  }, [collapsed, panel]);

  return (
    <Group
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
      orientation="vertical"
    >
      <Panel id="workspace" minSize={240}>
        {top}
      </Panel>
      <Separator className={`h-px ${separator}`} />
      <Panel
        // Folded, the timeline keeps its header with the button to open it.
        collapsedSize={TIMELINE_HEADER}
        collapsible
        defaultSize={TIMELINE_SIZE}
        id="timeline"
        minSize={TIMELINE_MIN}
        onResize={() => {
          const current = panel.current;
          // Dragging the timeline closed folds it too.
          if (current && current.isCollapsed() !== collapsed) {
            onCollapsedChange(current.isCollapsed());
          }
        }}
        panelRef={panel}
      >
        {bottom}
      </Panel>
    </Group>
  );
}

/**
 * Ctrl+Z (Cmd+Z on a Mac) undoes the last change to the items, and
 * Ctrl+Shift+Z or Ctrl+Y redoes it. While a text field has focus, the field
 * keeps its own undo.
 */
function useFixedPage() {
  useEffect(() => {
    const roots = [document.documentElement, document.body];
    const before = roots.map(({ style }) => [
      style.overflow,
      style.overscrollBehavior,
    ]);
    for (const { style } of roots) {
      style.overflow = 'hidden';
      style.overscrollBehavior = 'none';
    }
    return () => {
      roots.forEach(({ style }, index) => {
        [style.overflow, style.overscrollBehavior] = before[index];
      });
    };
  }, []);
}

function useHistoryShortcuts(store: ItemsStore) {
  const { undo, redo } = store;
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (
        target?.closest('input, textarea, select, [contenteditable="true"]')
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === 'z') {
        event.preventDefault();
        if (event.shiftKey) redo();
        else undo();
      } else if (key === 'y' && event.ctrlKey) {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undo, redo]);
}

/**
 * Delete or Backspace removes the selected keyframe, or the selected items when
 * no keyframe is selected; with Shift, the clips after them move back to
 * close the gap. The arrow keys nudge the selected items (ten pixels with
 * Shift), keying the position when it moves, and arrows move their free
 * ends. Escape clears the keyframe selection, then the item selection. For
 * fast trimming, S splits the selected clips at the playhead, and [ or Q cuts
 * off the part before the playhead, ] or W the part after it. None of these
 * act while a field has focus.
 */
function useItemShortcuts({
  selectedIds,
  entries,
  selectedKeyframe,
  store,
  select,
  selectKeyframe,
  sceneFrame,
  trim,
}: {
  selectedIds: string[];
  entries: () => SceneEntry[];
  selectedKeyframe: string | null;
  store: ItemsStore;
  select: (id: string | null) => void;
  selectKeyframe: (id: string, keyframe: string | null) => void;
  sceneFrame: () => number;
  /** What trimming at the playhead needs, or `null` without a player. */
  trim: {
    itemTypes: ItemType[];
    sceneLength: number;
    framesToSeconds: (frames: number) => number;
  } | null;
}) {
  useEffect(() => {
    const selectedId = selectedIds.at(-1);
    if (!selectedId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'input, textarea, select, [role="tab"], [role="slider"], [role="menuitem"], [contenteditable="true"]',
        ) ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey
      ) {
        return;
      }

      const step = event.shiftKey ? 10 : 1;
      const nudges: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };

      const key = event.key.toLowerCase();
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        if (selectedKeyframe) {
          store.removeKeyframe(selectedId, selectedKeyframe);
          selectKeyframe(selectedId, null);
        } else if (event.shiftKey) {
          // Shift closes the gap: later clips move back to fill it.
          store.run(
            rippleDeleteAction,
            { items: selectedIds },
            { fps: trim ? 1 / trim.framesToSeconds(1) : 60 },
          );
          select(null);
        } else {
          store.removeMany(selectedIds);
          select(null);
        }
      } else if (event.key === 'Escape') {
        if (selectedKeyframe) selectKeyframe(selectedId, null);
        else select(null);
      } else if (trim && (key === 's' || key in TRIM_KEYS)) {
        event.preventDefault();
        const frame = sceneFrame();
        const typeOf = (item: EditorItem) =>
          trim.itemTypes.find(type => type.type === item.type);
        if (key === 's') {
          let copy: string | null = null;
          for (const id of selectedIds) {
            const item = store.items.find(other => other.id === id);
            if (!item) continue;
            copy =
              store.split(
                id,
                typeOf(item),
                frame,
                trim.sceneLength,
                trim.framesToSeconds,
              ) ?? copy;
          }
          // The part after the cut is selected, ready to trim or delete.
          if (copy) select(copy);
        } else {
          const edge = TRIM_KEYS[key];
          for (const id of selectedIds) {
            store.edit(
              id,
              item => {
                const clip = clipOf(item, trim.sceneLength);
                // Only a playhead inside the clip trims it.
                if (frame <= clip.start || frame >= clip.end) return item;
                return withClipTrimmed(
                  item,
                  typeOf(item),
                  edge,
                  frame,
                  trim.sceneLength,
                  trim.framesToSeconds,
                );
              },
              `clip:${id}`,
            );
          }
        }
      } else if (event.key in nudges) {
        event.preventDefault();
        const [dx, dy] = nudges[event.key];
        const here = entries();
        store.setMany(
          moveGroup(here, selectedIds, dx, dy, entriesContext(here)),
          sceneFrame(),
        );
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    selectedIds,
    entries,
    selectedKeyframe,
    store,
    select,
    selectKeyframe,
    sceneFrame,
    trim,
  ]);
}

/** The keys that trim the selected clips to the playhead, and which end. */
const TRIM_KEYS: Record<string, 'start' | 'end'> = {
  '[': 'start',
  q: 'start',
  ']': 'end',
  w: 'end',
};
