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
import {usePlayer} from '../../hooks/usePlayer';
import {useSceneItems} from '../../hooks/useSceneItems';
import {useScenes} from '../../hooks/useScenes';
import {defaultItemTypes} from '../../items/defaults';
import {canHoldItems} from '../../items/sceneItems';
import type {ItemType, NodeLibrary} from '../../items/types';
import {type ItemsStore, useItems} from '../../items/useItems';
import {
  type EditorSettings,
  defaultSettings,
  useEditorSettings,
} from '../../settings';
import {
  SidebarInset,
  SidebarProvider,
  type SidebarSide,
  SidebarTrigger,
  useSidebar,
} from '../ui/sidebar';
import {LeftPanelIcon, RightPanelIcon} from './icons';
import {type InspectorTab, InspectorSidebar} from './InspectorSidebar';
import {PlaybackBar} from './PlaybackBar';
import {ProjectSidebar} from './ProjectSidebar';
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
}: EditorProps) {
  const handle = usePlayer(project);
  const player = handle?.player ?? null;
  const [settings, setSettings] = useEditorSettings();
  const store = useItems(project.name);
  const sceneItems = useSceneItems(player, library, store.items, itemTypes);
  const {scenes, current} = useScenes(player);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<InspectorTab>('inspect');

  const changeSettings = useCallback(
    (change: Partial<EditorSettings>) =>
      setSettings(previous => ({...previous, ...change})),
    [setSettings],
  );

  useEffect(() => {
    document.documentElement.classList.toggle(
      'dark',
      settings.theme === 'dark',
    );
  }, [settings.theme]);

  // Items belong to a scene, so only an item of the current scene can stay
  // selected.
  const selected =
    store.items.find(
      item => item.id === selectedId && item.scene === current?.name,
    ) ?? null;
  const selectedType = selected
    ? (itemTypes.find(type => type.type === selected.type) ?? null)
    : null;

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) setTab('inspect');
  }, []);

  const canAddItems: true | string = !library
    ? 'This project was loaded without its node library, so items can’t be added.'
    : current && !canHoldItems(current)
      ? 'Items can only be added to 2D scenes.'
      : true;

  const addItem = (type: ItemType) => {
    if (!current) return;
    select(store.add(type, current.name, settings.newItemLayer));
  };

  useItemShortcuts(selected?.id ?? null, store, select);

  const resetAll = () => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(LAYOUT_KEY)) localStorage.removeItem(key);
    }
    setSettings(defaultSettings);
    window.location.reload();
  };

  const renderProjectSidebar = (side: SidebarSide) => (
    <ProjectSidebar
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
      onReset={resetAll}
      onSelect={select}
      onSettingsChange={changeSettings}
      onTabChange={setTab}
      project={project}
      settings={settings}
      side={side}
      store={store}
      tab={tab}
    />
  );

  const viewport = handle && (
    <Viewport
      items={store.items}
      onMove={(id, position) => store.setValues(id, position)}
      onSelect={select}
      player={handle.player}
      sceneItems={sceneItems}
      selectedId={selected?.id ?? null}
      settings={settings}
      stage={handle.stage}
    />
  );

  const playback = handle && (
    <div className="flex h-full flex-col">
      <PlaybackBar player={handle.player} />
      {settings.showTimeline && <Timeline player={handle.player} />}
    </div>
  );

  return (
    <SidebarProvider
      onOpenChange={sidebars => changeSettings({sidebars})}
      open={settings.sidebars}
    >
      <div className="h-dvh w-full bg-background text-foreground">
        <MainLayout
          center={
            <SidebarInset>
              <header className="flex h-10 shrink-0 items-center gap-2 border-b px-2">
                <SidebarTrigger side="left">
                  <LeftPanelIcon />
                </SidebarTrigger>
                <span className="min-w-0 flex-1 truncate text-center text-muted-foreground text-xs">
                  {current?.name ?? project.name}
                </span>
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

/**
 * Delete or Backspace removes the selected item, the arrow keys nudge it (ten
 * pixels with Shift) and Escape clears the selection, unless a field has
 * focus.
 */
function useItemShortcuts(
  selectedId: string | null,
  store: ItemsStore,
  select: (id: string | null) => void,
) {
  useEffect(() => {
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
        store.remove(selectedId);
        select(null);
      } else if (event.key === 'Escape') {
        select(null);
      } else if (event.key in nudges) {
        event.preventDefault();
        const item = store.items.find(other => other.id === selectedId);
        if (!item) return;
        const [dx, dy] = nudges[event.key];
        store.setValues(selectedId, {
          x: Number(item.values.x ?? 0) + dx,
          y: Number(item.values.y ?? 0) + dy,
        });
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedId, store, select]);
}
