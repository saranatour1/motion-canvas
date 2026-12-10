import type React from 'react';
import type {Player, Project, Scene} from '@saranatour1/core';
import type {ItemsStore, SyncStatus} from '../../items/useItems';
import type {ItemType} from '../../items/types';
import {cn} from '../../lib/utils';
import {Button} from '../ui/button';
import {Menu, MenuItem, MenuPopup, MenuTrigger} from '../ui/menu';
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
  useSidebarState,
} from '../ui/sidebar';
import {
  EyeIcon,
  EyeOffIcon,
  LayersIcon,
  PlusIcon,
  ScenesIcon,
  TrashIcon,
} from './icons';

/**
 * The project's scenes, the items that can be added to the current scene, and
 * the items already in it.
 */
export function ProjectSidebar({
  account,
  side,
  collapsible,
  project,
  player,
  scenes,
  currentScene,
  canAddItems,
  itemTypes,
  store,
  selectedId,
  onSelect,
  onAdd,
}: {
  account?: React.ReactNode;
  side: SidebarSide;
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
  onSelect: (id: string | null) => void;
  onAdd: (type: ItemType) => void;
}) {
  const typeMap = new Map(itemTypes.map(type => [type.type, type]));
  // The topmost item comes first, as in a layers panel.
  const layers = store.items
    .filter(item => item.scene === currentScene?.name)
    .reverse();

  return (
    <Sidebar collapsible={collapsible} side={side}>
      <SidebarHeader className="flex-row items-center">
        <h2 className="min-w-0 flex-1 truncate px-2 font-medium text-sm group-data-[collapsible=icon]/sidebar:hidden">
          {project.name}
        </h2>
        <SyncLabel status={store.sync} />
        {account}
        {canAddItems === true && (
          <AddItemMenu itemTypes={itemTypes} onAdd={onAdd} side={side} />
        )}
      </SidebarHeader>
      <SidebarSeparator />
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Scenes</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {(scenes.length > 0 ? scenes : project.scenes).map(
                (scene, index) => (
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
                ),
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Add to the scene</SidebarGroupLabel>
          <SidebarGroupContent>
            {canAddItems === true ? (
              <SidebarMenu className="grid grid-cols-3 gap-1.5 group-data-[collapsible=icon]/sidebar:flex">
                {itemTypes.map(type => (
                  <SidebarMenuItem key={type.type}>
                    <SidebarMenuButton
                      className="h-auto flex-col gap-1.5 px-1 py-2.5 text-center text-xs [&>span:last-child]:w-full [&>svg]:size-4.5"
                      onClick={() => onAdd(type)}
                      tooltip={`Add a ${type.label.toLowerCase()}`}
                      variant="outline"
                    >
                      <type.icon />
                      <span>{type.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            ) : (
              <p className="px-2 text-muted-foreground text-xs group-data-[collapsible=icon]/sidebar:hidden">
                {canAddItems}
              </p>
            )}
          </SidebarGroupContent>
        </SidebarGroup>

        {/* In the icon rail, this sets the layers apart from the add buttons
            above them, since both show item icons. */}
        <SidebarSeparator className="hidden group-data-[collapsible=icon]/sidebar:block" />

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
              <SidebarMenu>
                {layers.map(item => {
                  const Icon = typeMap.get(item.type)?.icon ?? LayersIcon;
                  return (
                    <SidebarMenuItem key={item.id}>
                      <SidebarMenuButton
                        className="pr-14"
                        isActive={item.id === selectedId}
                        onClick={() => onSelect(item.id)}
                        tooltip={item.name}
                      >
                        <Icon className={item.hidden ? 'opacity-40' : ''} />
                        <span className={item.hidden ? 'opacity-60' : ''}>
                          {item.name}
                        </span>
                      </SidebarMenuButton>
                      <SidebarMenuAction
                        aria-label={`${item.hidden ? 'Show' : 'Hide'} ${item.name}`}
                        className="right-7"
                        onClick={() =>
                          store.update(item.id, {hidden: !item.hidden})
                        }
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
                })}
              </SidebarMenu>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
    </Sidebar>
  );
}

function AddItemMenu({
  itemTypes,
  onAdd,
  side,
}: {
  itemTypes: ItemType[];
  onAdd: (type: ItemType) => void;
  side: SidebarSide;
}) {
  const {collapsed} = useSidebarState();

  return (
    <Menu>
      <MenuTrigger
        aria-label="Add an item"
        render={<Button size="icon-sm" title="Add an item" variant="ghost" />}
      >
        <PlusIcon />
      </MenuTrigger>
      <MenuPopup
        align="start"
        side={collapsed ? (side === 'left' ? 'right' : 'left') : 'bottom'}
      >
        {itemTypes.map(type => (
          <MenuItem key={type.type} onClick={() => onAdd(type)}>
            <type.icon />
            {type.label}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

const syncLabels: Record<SyncStatus, string | null> = {
  local: null,
  loading: 'Opening…',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

/** Whether the project has reached the project store. */
function SyncLabel({status}: {status: SyncStatus}) {
  const label = syncLabels[status];
  if (!label) return null;
  return (
    <span
      aria-live="polite"
      className={cn(
        'shrink-0 text-xs group-data-[collapsible=icon]/sidebar:hidden',
        status === 'error'
          ? 'text-destructive-foreground'
          : 'text-muted-foreground',
      )}
      title={
        status === 'error'
          ? 'Changes are kept in this browser, and are saved again after the next change or when the editor opens.'
          : undefined
      }
    >
      {label}
    </span>
  );
}
