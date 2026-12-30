import type { Player, Project, Scene } from '@saranatour1/core';
import type React from 'react';
import type { VideoBoard } from './ActivityPanel';
import { Fragment, Suspense, lazy, useState } from 'react';
import { usePersistentState } from '../../hooks/usePersistentState';
import type { ItemsStore } from '../../items/useItems';
import {
  type ActivityEntry,
  type ActivityHistory,
  type AgentCheckpoints,
  type AgentStep,
  type MediaFile,
  type ProjectClips,
  type ProjectVersions,
  useUploadMedia,
} from '../../project/store';
import { toggledSelection } from '../../items/groups';
import type { EditorItem, ItemType } from '../../items/types';
import { cn } from '../../lib/utils';
import { Input } from '../ui/input';
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  type SidebarCollapsible,
  type SidebarSide,
  useSidebar,
  useSidebarState,
} from '../ui/sidebar';
import { Tabs, TabsList, TabsPanel, TabsTab } from '../ui/tabs';
import { type ItemCommands, ItemMenu } from './ItemMenu';
import {
  EyeIcon,
  EyeOffIcon,
  CaptionsIcon,
  GroupIcon,
  LayersIcon,
  MediaIcon,
  ScenesIcon,
  TrashIcon,
} from './icons';
import { ClipsPanel } from './ClipsPanel';
import { CaptionsPanel } from './CaptionsPanel';
import { TranscriptPanel } from './TranscriptPanel';
import { AddMenu } from './AddMenu';
import type { DiagramShapeKind, NextStep } from './diagramShapes';
import { MediaPanel } from './MediaPanel';
import { NotesPanel } from './NotesPanel';

const ActivityPanel = lazy(() =>
  import('./ActivityPanel').then(module => ({ default: module.ActivityPanel })),
);

const libraryPanel = 'scroll-fade min-h-0 flex-1 overflow-auto';
const wordsHeading = 'px-4 pt-3 font-medium text-muted-foreground text-xs';

export type LibraryTab =
  | 'media'
  | 'layers'
  | 'words'
  | 'transcript'
  | 'activity'
  | 'clips';

const isLibraryTab = (value: unknown): value is LibraryTab =>
  value === 'media' ||
  value === 'layers' ||
  value === 'words' ||
  value === 'transcript' ||
  value === 'activity' ||
  value === 'clips';

const OLD_TABS: Record<string, LibraryTab> = {
  elements: 'layers',
  captions: 'words',
  notes: 'words',
};

export function useLibraryTab() {
  return usePersistentState<LibraryTab>(
    'motion-canvas-editor:library-tab',
    'media',
    stored =>
      isLibraryTab(stored)
        ? stored
        : typeof stored === 'string'
          ? (OLD_TABS[stored] ?? null)
          : null,
  );
}

/**
 * The library: tabs for the media to add, the items that can be added to the
 * current scene, and the project's scenes with the items already in the scene.
 * Collapsed to icons, it shows the scenes, the items to add and the layers
 * in one column, and a button that opens the media.
 */
export function ProjectSidebar({
  side,
  tab,
  onTabChange,
  collapsible,
  project,
  player,
  scenes,
  currentScene,
  canAddItems,
  itemTypes,
  store,
  selectedId,
  selectedIds,
  onSelect,
  onSelectMany,
  itemCommands,
  onHover,
  onAdd,
  mediaFiles,
  onAddMedia,
  onDeleteMedia,
  onAddDiagramShape,
  onScribbleWipe,
  addMenuOpen,
  onAddMenuOpenChange,
  activity,
  steps,
  history,
  checkpoints,
  board,
  clips,
  versions,
  projectName,
  onReadThrough,
}: {
  side: SidebarSide;
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  collapsible: SidebarCollapsible;
  project: Project;
  player: Player | null;
  scenes: Scene[];
  currentScene: Scene | null;
  /** Why items can't be added, or `true` when they can. */
  canAddItems: true | string;
  itemTypes: ItemType[];
  store: ItemsStore;
  selectedId: string | null;
  selectedIds: string[];
  onSelect: (id: string | null) => void;
  onSelectMany: (ids: string[]) => void;
  itemCommands: ItemCommands;
  /** Tells which layer the pointer is over, so the canvas can outline it. */
  onHover?: (id: string | null) => void;
  onAdd: (type: ItemType) => void;
  /** The media library's files, or `undefined` without a host list. */
  mediaFiles: MediaFile[] | undefined;
  onAddMedia: (file: MediaFile) => void;
  onDeleteMedia?: (file: MediaFile) => Promise<unknown>;
  /** Adds a diagram shape, after the selected item when there is one. */
  onAddDiagramShape?: (shape: DiagramShapeKind, next: NextStep) => void;
  onScribbleWipe?: () => void;
  addMenuOpen: boolean;
  onAddMenuOpenChange: (open: boolean) => void;
  /**
   * The project's saved changes, newest first, `null` while they load, or
   * `undefined` when the host keeps no log, which hides the Activity tab.
   */
  activity?: ActivityEntry[] | null;
  history?: ActivityHistory;
  /** Agents' tool calls as they happen, newest first. */
  steps?: AgentStep[];
  /** Agents' jobs split into checkpoints, shown above the activity log. */
  checkpoints?: AgentCheckpoints;
  /** The board's issues for this video, above the agents. */
  board?: VideoBoard;
  /** The clips agents suggested; without it, the Clips tab is hidden. */
  clips?: ProjectClips;
  /** The versions of this video, shown first in the media library. */
  versions?: ProjectVersions;
  /** The open project's name. */
  projectName: string;
  onReadThrough?: () => void;
}) {
  const uploadMedia = useUploadMedia();
  const { collapsed } = useSidebarState();
  // The item whose name is being edited in the layers list.
  const [renaming, setRenaming] = useState<string | null>(null);
  const rename = (id: string, name: string) => {
    setRenaming(null);
    const label = name.trim();
    if (label !== '') store.update(id, { name: label });
  };
  const typeMap = new Map(itemTypes.map(type => [type.type, type]));
  // The topmost item comes first, as in a layers panel.
  // Comments live on the timeline, not among the layers.
  const layers = store.items
    .filter(
      item =>
        item.scene === currentScene?.name &&
        !typeMap.get(item.type)?.annotation,
    )
    .reverse();

  const sceneList = scenes.length > 0 ? scenes : project.scenes;
  const scenesGroup = (
    <SidebarGroup>
      <SidebarGroupLabel>Scenes</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {sceneList.map((scene, index) => (
            <SidebarMenuItem key={scene.name}>
              <SidebarMenuButton
                isActive={scene.name === currentScene?.name}
                onClick={() => {
                  if (player && 'firstFrame' in scene) {
                    player.requestSeek(scene.firstFrame);
                  }
                }}
                tooltip={`Go to ${scene.name}`}
              >
                <ScenesIcon />
                <span>{scene.name}</span>
              </SidebarMenuButton>
              <SidebarMenuBadge>{index + 1}</SidebarMenuBadge>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );

  const pick = (event: React.MouseEvent, id: string) =>
    event.shiftKey || event.metaKey || event.ctrlKey
      ? onSelectMany(toggledSelection(store.items, selectedIds, id))
      : onSelect(id);
  const pickForMenu = (id: string) => {
    if (!selectedIds.includes(id)) onSelect(id);
  };
  const stacks = layers.reduce<EditorItem[][]>((runs, item) => {
    const last = runs.at(-1);
    if (item.group && last?.[0].group === item.group) last.push(item);
    else runs.push([item]);
    return runs;
  }, []);

  const layerRow = (item: EditorItem, nested: boolean) => {
    const Icon = typeMap.get(item.type)?.icon ?? LayersIcon;
    return (
      <SidebarMenuItem
        key={item.id}
        onPointerEnter={() => onHover?.(item.id)}
        onPointerLeave={() => onHover?.(null)}
      >
        {renaming === item.id ? (
          <Input
            aria-label={`Rename ${item.name}`}
            autoFocus
            className="pr-14"
            defaultValue={item.name}
            onBlur={event => rename(item.id, event.currentTarget.value)}
            onFocus={event => event.currentTarget.select()}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                rename(item.id, event.currentTarget.value);
              } else if (event.key === 'Escape') {
                setRenaming(null);
              }
            }}
            size="sm"
          />
        ) : (
          <SidebarMenuButton
            className={cn('pr-14', nested && 'ps-7')}
            isActive={selectedIds.includes(item.id)}
            onClick={event => pick(event, item.id)}
            onContextMenu={() => pickForMenu(item.id)}
            onDoubleClick={() => setRenaming(item.id)}
            onKeyDown={event => {
              if (event.key === 'F2') setRenaming(item.id);
            }}
            tooltip={item.name}
          >
            <Icon className={item.hidden ? 'opacity-40' : ''} />
            <span className={item.hidden ? 'opacity-60' : ''}>{item.name}</span>
          </SidebarMenuButton>
        )}
        <SidebarMenuAction
          aria-label={`${item.hidden ? 'Show' : 'Hide'} ${item.name}`}
          className="right-7"
          onClick={() => store.update(item.id, { hidden: !item.hidden })}
          showOnHover={!item.hidden}
          title={item.hidden ? 'Show' : 'Hide'}
        >
          {item.hidden ? <EyeOffIcon /> : <EyeIcon />}
        </SidebarMenuAction>
        <SidebarMenuAction
          aria-label={`Delete ${item.name}`}
          onClick={() => {
            store.remove(item.id);
            if (item.id === selectedId) onSelect(null);
          }}
          showOnHover
          title="Delete"
        >
          <TrashIcon />
        </SidebarMenuAction>
      </SidebarMenuItem>
    );
  };

  const layersGroup = (
    <SidebarGroup>
      <SidebarGroupLabel>
        <LayersIcon />
        Layers
      </SidebarGroupLabel>
      <SidebarGroupContent>
        {layers.length === 0 ? (
          <p className="px-2 text-muted-foreground text-xs group-data-[collapsible=icon]/sidebar:hidden">
            Items you add to this scene are listed here.
          </p>
        ) : (
          <ItemMenu commands={itemCommands}>
            <SidebarMenu>
              {stacks.map(stack =>
                stack[0].group ? (
                  <Fragment key={`group:${stack[0].group}`}>
                    <SidebarMenuItem>
                      <SidebarMenuButton
                        isActive={stack.every(item =>
                          selectedIds.includes(item.id),
                        )}
                        onClick={event => pick(event, stack[0].id)}
                        onContextMenu={() => pickForMenu(stack[0].id)}
                        tooltip={stack[0].group}
                      >
                        <GroupIcon />
                        <span>{stack[0].group}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                    {stack.map(item => layerRow(item, true))}
                  </Fragment>
                ) : (
                  layerRow(stack[0], false)
                ),
              )}
            </SidebarMenu>
          </ItemMenu>
        )}
      </SidebarGroupContent>
    </SidebarGroup>
  );

  const media = (
    <MediaPanel
      canAdd={canAddItems}
      current={projectName}
      files={mediaFiles}
      onAdd={onAddMedia}
      onDelete={onDeleteMedia}
      upload={uploadMedia}
      items={store.items}
      versions={versions}
    />
  );

  const words = (
    <>
      <h3 className={wordsHeading}>Voiceover script</h3>
      <div className="h-72">
        <NotesPanel
          canEdit={canAddItems === true}
          itemTypes={itemTypes}
          onReadThrough={onReadThrough}
          onSelect={onSelect}
          player={player}
          scene={currentScene}
          store={store}
        />
      </div>
      <h3 className={wordsHeading}>Captions</h3>
      <CaptionsPanel
        items={store.items}
        onSelect={onSelect}
        player={player}
        project={project}
        scene={currentScene}
        selectedId={selectedId}
      />
    </>
  );

  const transcript = (
    <TranscriptPanel
      items={store.items}
      onSelect={onSelect}
      player={player}
      scene={currentScene}
      selectedId={selectedId}
    />
  );

  const activityPanel =
    activity === undefined ? null : (
      <Suspense>
        <ActivityPanel
          checkpoints={checkpoints}
          board={board}
          entries={activity ?? undefined}
          history={history}
          items={store.items}
          onSelect={onSelect}
          selectedId={selectedId}
          steps={steps}
        />
      </Suspense>
    );

  return (
    <Sidebar collapsible={collapsible} side={side}>
      <SidebarHeader className="h-12 flex-row items-center border-b">
        <h2 className="min-w-0 flex-1 truncate px-2 font-medium text-sm group-data-[collapsible=icon]/sidebar:hidden">
          Library
        </h2>
        {canAddItems === true && (
          <AddMenu
            itemTypes={itemTypes}
            onAdd={onAdd}
            onAddDiagramShape={onAddDiagramShape}
            onOpenChange={onAddMenuOpenChange}
            onScribbleWipe={onScribbleWipe}
            open={addMenuOpen}
            side={collapsed ? (side === 'left' ? 'right' : 'left') : 'bottom'}
          />
        )}
      </SidebarHeader>
      <LibraryContent
        activity={activityPanel}
        clips={clips ? <ClipsPanel clips={clips} /> : null}
        words={words}
        transcript={transcript}
        layers={layersGroup}
        media={media}
        onTabChange={onTabChange}
        scenes={sceneList.length > 1 ? scenesGroup : null}
        side={side}
        tab={tab}
      />
    </Sidebar>
  );
}

function LibraryContent({
  side,
  tab,
  onTabChange,
  media,
  words,
  transcript,
  scenes,
  layers,
  activity,
  clips,
}: {
  side: SidebarSide;
  tab: LibraryTab;
  onTabChange: (tab: LibraryTab) => void;
  media: React.ReactNode;
  words: React.ReactNode;
  transcript: React.ReactNode;
  scenes: React.ReactNode;
  layers: React.ReactNode;
  /** The activity log, or `null` without one. */
  activity: React.ReactNode;
  /** The suggested clips, or `null` without them. */
  clips: React.ReactNode;
}) {
  const { collapsed } = useSidebarState();
  const { setOpen } = useSidebar();
  const [activityKept, setActivityKept] = useState(tab === 'activity');
  if (tab === 'activity' && !activityKept) setActivityKept(true);

  if (collapsed) {
    return (
      <SidebarContent>
        <SidebarGroup>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={() => {
                  onTabChange('media');
                  setOpen(side, true);
                }}
                tooltip="Media"
              >
                <MediaIcon />
                <span>Media</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton
                onClick={() => {
                  onTabChange('words');
                  setOpen(side, true);
                }}
                tooltip="Script and captions"
              >
                <CaptionsIcon />
                <span>Words</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        {scenes}
        <SidebarSeparator />
        {layers}
      </SidebarContent>
    );
  }

  return (
    <Tabs
      className="min-h-0 flex-1 gap-0"
      onValueChange={value => {
        if (isLibraryTab(value)) onTabChange(value);
      }}
      value={
        (tab === 'activity' && activity === null) ||
        (tab === 'clips' && clips === null)
          ? 'media'
          : tab
      }
    >
      <TabsList
        className="h-[calc(--spacing(9)-1px)] px-2"
        overflowMenu
        size="sm"
        variant="underline"
      >
        <TabsTab value="media">Media</TabsTab>
        <TabsTab value="layers">Layers</TabsTab>
        <TabsTab value="words">Words</TabsTab>
        <TabsTab value="transcript">Transcript</TabsTab>
        {clips !== null && <TabsTab value="clips">Clips</TabsTab>}
        {activity !== null && activityKept && (
          <TabsTab value="activity">Activity</TabsTab>
        )}
      </TabsList>
      <TabsPanel className={libraryPanel} value="media">
        {media}
      </TabsPanel>
      <TabsPanel className={libraryPanel} value="layers">
        {scenes}
        {layers}
      </TabsPanel>
      <TabsPanel className={libraryPanel} value="words">
        {words}
      </TabsPanel>
      <TabsPanel className={libraryPanel} value="transcript">
        {transcript}
      </TabsPanel>
      {clips !== null && (
        <TabsPanel className={libraryPanel} value="clips">
          {clips}
        </TabsPanel>
      )}
      {activity !== null && (
        <TabsPanel className={libraryPanel} value="activity">
          {activity}
        </TabsPanel>
      )}
    </Tabs>
  );
}
