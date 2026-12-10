import type {Project} from '@saranatour1/core';
import type React from 'react';
import {useCallback, useEffect, useState} from 'react';
import {
  Group,
  Panel,
  Separator,
  useDefaultLayout,
  usePanelRef,
} from 'react-resizable-panels';
import {useProjectFonts} from '../../fonts/useFonts';
import {usePrefersDark} from '../../hooks/useMediaQuery';
import {usePlayer} from '../../hooks/usePlayer';
import {useSceneLength} from '../../hooks/useSceneLength';
import {useSceneItems} from '../../hooks/useSceneItems';
import {useScenes} from '../../hooks/useScenes';
import {sceneFrameOf} from '../../hooks/useSceneFrame';
import {defaultItemTypes} from '../../items/defaults';
import {valuesAt} from '../../items/keyframes';
import {
  entriesContext,
  moveGroup,
  type SceneEntry,
  sceneEntries,
} from '../../items/graph';
import {canHoldItems} from '../../items/sceneItems';
import type {
  EditorItem,
  ItemType,
  ItemValues,
  NodeLibrary,
} from '../../items/types';
import {type ItemsStore, useItems} from '../../items/useItems';
import {
  type EditorSettings,
  defaultSettings,
  useEditorSettings,
} from '../../settings';
import {
  type ProjectStore,
  type UploadMedia,
  UploadMediaContext,
} from '../../project/store';
import type {TimelineTracks} from '../../timelineTracks';
import {Button} from '../ui/button';
import {
  SidebarInset,
  SidebarProvider,
  type SidebarSide,
  SidebarTrigger,
  useSidebar,
} from '../ui/sidebar';
import {LeftPanelIcon, RedoIcon, RightPanelIcon, UndoIcon} from './icons';
import {type InspectorTab, InspectorSidebar} from './InspectorSidebar';
import {PlaybackBar} from './PlaybackBar';
import {ProjectSidebar} from './ProjectSidebar';
import {ThemeSwitch} from './ThemeSwitch';
import {Timeline} from './Timeline';
import {Viewport} from './Viewport';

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
  /** Shown beside the project name, such as who is signed in. */
  account?: React.ReactNode;
}

/**
 * The editor layout: a sidebar on each side, the viewport, and the playback
 * bar and timeline under it.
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
  account,
}: EditorProps) {
  const handle = usePlayer(project);
  const player = handle?.player ?? null;
  const [sceneSeconds, setSceneSeconds] = useSceneLength(
    player,
    project,
    sceneLengthVariable,
  );
  const [settings, setSettings] = useEditorSettings();
  const store = useItems(project.name, projectStore);
  useProjectFonts(project.name);
  const sceneItems = useSceneItems(player, library, store.items, itemTypes);
  const {scenes, current} = useScenes(player);
  // The last selected item is the main one, shown in the inspector.
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [tab, setTab] = useState<InspectorTab>('inspect');

  const changeSettings = useCallback(
    (change: Partial<EditorSettings>) =>
      setSettings(previous => ({...previous, ...change})),
    [setSettings],
  );

  const changeTracks = useCallback(
    (change: Partial<TimelineTracks>) =>
      setSettings(previous => ({
        ...previous,
        timelineTracks: {...previous.timelineTracks, ...change},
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
  const selectedHere = selectedIds.filter(id =>
    store.items.some(item => item.id === id && item.scene === current?.name),
  );
  const selectedId = selectedHere.at(-1) ?? null;
  const selected = store.items.find(item => item.id === selectedId) ?? null;
  const selectedType = selected
    ? (itemTypes.find(type => type.type === selected.type) ?? null)
    : null;

  const [keyframeId, setKeyframeId] = useState<string | null>(null);
  // Only a keyframe of the selected item can stay selected.
  const ownKeyframe = selected?.keyframes?.find(({id}) => id === keyframeId);
  const selectedKeyframe = ownKeyframe?.id ?? null;

  const selectMany = useCallback((ids: string[]) => {
    setSelectedIds(ids);
    setKeyframeId(null);
    // Stay on Motion when it is open, so its tools follow the selection.
    if (ids.length > 0) {
      setTab(open => (open === 'settings' ? 'inspect' : open));
    }
  }, []);

  const select = useCallback(
    (id: string | null) => selectMany(id ? [id] : []),
    [selectMany],
  );

  const selectKeyframe = useCallback((id: string, keyframe: string | null) => {
    setSelectedIds([id]);
    setKeyframeId(keyframe);
    if (keyframe) setTab('motion');
    else setTab(open => (open === 'settings' ? 'inspect' : open));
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

  const canAddItems: true | string = !library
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

  const addItem = (type: ItemType) => {
    if (!current) return;
    // A new connector starts from the selected item to the newest other one.
    const ends = type.fields.filter(field => field.type === 'item');
    const values: ItemValues = {};
    if (ends.length >= 2 && selected && !joinsItems(selected.type)) {
      const other = sceneItemsHere
        .filter(item => item.id !== selected.id && !joinsItems(item.type))
        .at(-1);
      values[ends[0].key] = selected.id;
      if (other) values[ends[1].key] = other.id;
    }
    select(store.add(type, current.name, settings.newItemLayer, values));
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

  /** Adds a connector from the selected item to another one. */
  const connect = (from: string, to: string) => {
    if (!current || !connectorType) return;
    select(
      store.add(connectorType, current.name, settings.newItemLayer, {from, to}),
    );
  };

  useItemShortcuts({
    selectedIds: selectedHere,
    entries,
    selectedKeyframe,
    store,
    select,
    selectKeyframe,
    sceneFrame,
  });
  useHistoryShortcuts(store);

  const resetAll = () => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(LAYOUT_KEY)) localStorage.removeItem(key);
    }
    setSettings(defaultSettings);
    window.location.reload();
  };

  const renderProjectSidebar = (side: SidebarSide) => (
    <ProjectSidebar
      account={account}
      canAddItems={canAddItems}
      collapsible={settings.collapseTo}
      currentScene={current}
      itemTypes={itemTypes}
      onAdd={addItem}
      onSelect={select}
      player={player}
      project={project}
      scenes={scenes}
      selectedId={selected?.id ?? null}
      side={side}
      store={store}
    />
  );
  const renderInspectorSidebar = (side: SidebarSide) => (
    <InspectorSidebar
      collapsible={settings.collapseTo}
      item={selected}
      itemType={selectedType}
      onConnect={connectorType ? connect : undefined}
      targets={sceneItemsHere
        .filter(item => !joinsItems(item.type))
        .map(item => ({value: item.id, label: item.name}))}
      onReset={resetAll}
      onSelect={select}
      onSelectKeyframe={selectKeyframe}
      onSettingsChange={changeSettings}
      onTabChange={setTab}
      player={player}
      project={project}
      scene={current}
      selectedKeyframe={selectedKeyframe}
      settings={settings}
      side={side}
      store={store}
      tab={tab}
    />
  );

  const viewport = handle && (
    <Viewport
      currentValues={currentValues}
      itemTypes={itemTypes}
      items={store.items}
      onChange={changes => store.setMany(changes, sceneFrame())}
      onDrawArrow={
        connectorType && canAddItems === true ? drawArrow : undefined
      }
      onResize={(id, values) => store.setValues(id, values, sceneFrame())}
      onSelect={select}
      onSelectMany={selectMany}
      player={handle.player}
      sceneItems={sceneItems}
      sceneName={current?.name}
      selectedIds={selectedHere}
      settings={settings}
      stage={handle.stage}
      typeOf={item => itemTypes.find(type => type.type === item.type)}
    />
  );

  const playback = handle && (
    <div className="flex h-full flex-col">
      <PlaybackBar player={handle.player} />
      {settings.showTimeline && (
        <div className="min-h-0 flex-1">
          <Timeline
            itemTypes={itemTypes}
            onSelect={select}
            onSelectKeyframe={selectKeyframe}
            onTracksChange={changeTracks}
            player={handle.player}
            project={project}
            scene={current}
            sceneLength={
              sceneLengthVariable
                ? {seconds: sceneSeconds, onChange: setSceneSeconds}
                : undefined
            }
            scenes={scenes}
            selectedId={selected?.id ?? null}
            selectedKeyframe={selectedKeyframe}
            store={store}
            tracks={settings.timelineTracks}
          />
        </div>
      )}
    </div>
  );

  return (
    <UploadMediaContext.Provider value={uploadMedia ?? null}>
      <SidebarProvider
        onOpenChange={sidebars => changeSettings({sidebars})}
        open={settings.sidebars}
      >
        <div className="h-dvh w-full bg-background text-foreground">
          <MainLayout
            center={
              <SidebarInset>
                <header className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
                  <SidebarTrigger side="left">
                    <LeftPanelIcon />
                  </SidebarTrigger>
                  <nav
                    aria-label="Project and scene"
                    className="flex min-w-0 items-center gap-1.5 px-1.5 text-sm"
                  >
                    <span className="truncate text-muted-foreground">
                      {project.name}
                    </span>
                    {current && (
                      <>
                        <span
                          aria-hidden="true"
                          className="text-muted-foreground/48"
                        >
                          /
                        </span>
                        <span className="truncate font-medium">
                          {current.name}
                        </span>
                      </>
                    )}
                  </nav>
                  <span
                    aria-hidden="true"
                    className="mx-1 h-5 w-px bg-border"
                  />
                  <Button
                    aria-label="Undo"
                    className={store.canUndo ? undefined : 'opacity-50'}
                    onClick={store.undo}
                    size="icon-sm"
                    title={`Undo (${MOD_KEY}+Z)`}
                    variant="ghost"
                  >
                    <UndoIcon />
                  </Button>
                  <Button
                    aria-label="Redo"
                    className={store.canRedo ? undefined : 'opacity-50'}
                    onClick={store.redo}
                    size="icon-sm"
                    title={`Redo (${MOD_KEY}+Shift+Z)`}
                    variant="ghost"
                  >
                    <RedoIcon />
                  </Button>
                  <div className="min-w-0 flex-1" />
                  <ThemeSwitch
                    onChange={theme => changeSettings({theme})}
                    value={settings.theme}
                  />
                  <span
                    aria-hidden="true"
                    className="mx-1 h-5 w-px bg-border"
                  />
                  <SidebarTrigger side="right">
                    <RightPanelIcon />
                  </SidebarTrigger>
                </header>
                <div className="min-h-0 flex-1">
                  {settings.showTimeline ? (
                    <CenterLayout bottom={playback} top={viewport} />
                  ) : (
                    <div className="flex h-full flex-col">
                      <div className="min-h-0 flex-1">{viewport}</div>
                      {playback}
                    </div>
                  )}
                </div>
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
        </div>
      </SidebarProvider>
    </UploadMediaContext.Provider>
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
  const {open, setOpen} = useSidebar();
  const panel = usePanelRef();
  const isOpen = open[side];

  useEffect(() => {
    const current = panel.current;
    if (!current) return;
    if (isOpen && current.isCollapsed()) current.expand();
    if (!isOpen && !current.isCollapsed()) current.collapse();
  }, [isOpen, panel]);

  return (
    <Panel
      collapsedSize={collapseTo === 'icon' ? 48 : 0}
      collapsible
      defaultSize="20"
      id={side}
      maxSize="45"
      minSize={220}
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

function CenterLayout({
  top,
  bottom,
}: {
  top: React.ReactNode;
  bottom: React.ReactNode;
}) {
  const layout = useDefaultLayout({
    id: `${LAYOUT_KEY}:center`,
    storage: localStorage,
  });

  return (
    <Group
      defaultLayout={layout.defaultLayout}
      onLayoutChanged={layout.onLayoutChanged}
      orientation="vertical"
    >
      <Panel defaultSize="75" id="viewport" minSize={160}>
        {top}
      </Panel>
      <Separator className={`h-px ${separator}`} />
      <Panel id="playback" minSize={96}>
        {bottom}
      </Panel>
    </Group>
  );
}

/** The modifier key that shortcuts use, as the keyboard labels it. */
const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const MOD_KEY = /Mac|iPhone|iPad/.test(userAgent) ? 'Cmd' : 'Ctrl';

/**
 * Ctrl+Z (Cmd+Z on a Mac) undoes the last change to the items, and
 * Ctrl+Shift+Z or Ctrl+Y redoes it. While a text field has focus, the field
 * keeps its own undo.
 */
function useHistoryShortcuts(store: ItemsStore) {
  const {undo, redo} = store;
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
 * no keyframe is selected. The arrow keys nudge the selected items (ten pixels
 * with Shift), keying the position when it moves, and arrows move their free
 * ends. Escape clears the keyframe
 * selection, then the item selection. None of these act while a field has
 * focus.
 */
function useItemShortcuts({
  selectedIds,
  entries,
  selectedKeyframe,
  store,
  select,
  selectKeyframe,
  sceneFrame,
}: {
  selectedIds: string[];
  entries: () => SceneEntry[];
  selectedKeyframe: string | null;
  store: ItemsStore;
  select: (id: string | null) => void;
  selectKeyframe: (id: string, keyframe: string | null) => void;
  sceneFrame: () => number;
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

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        if (selectedKeyframe) {
          store.removeKeyframe(selectedId, selectedKeyframe);
          selectKeyframe(selectedId, null);
        } else {
          store.removeMany(selectedIds);
          select(null);
        }
      } else if (event.key === 'Escape') {
        if (selectedKeyframe) selectKeyframe(selectedId, null);
        else select(null);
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
  ]);
}
