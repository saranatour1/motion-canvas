import type { Player } from '@saranatour1/core';
import type { EditorItem, ItemType } from '../../items/types';
import { MOD_KEY } from '../../lib/utils';
import type { EditorSettings } from '../../settings';
import type { Command } from './CommandPalette';
import { ITEM_COMMANDS, type ItemCommands, commandKeys } from './ItemMenu';
import type { LibraryTab } from './ProjectSidebar';
import { SETTINGS_SECTIONS, type SettingsSection } from './SettingsView';
import { SHORTCUT_GROUPS } from './Shortcuts';

const LIBRARY_TABS: [LibraryTab, string][] = [
  ['media', 'Media'],
  ['layers', 'Layers'],
  ['words', 'Script and captions'],
  ['clips', 'Clips'],
  ['activity', 'Activity'],
];

const THEMES: [EditorSettings['theme'], string][] = [
  ['light', 'Light'],
  ['dark', 'Dark'],
  ['system', 'System'],
];

/** Everything the command palette lists, built from the editor's state. */
export function editorCommands({
  player,
  undo,
  redo,
  settings,
  onSettingsChange,
  openSettings,
  agents,
  libraryTabs,
  onLibraryTab,
  openBoard,
  itemTypes,
  onAdd,
  items,
  onSelect,
  itemCommands,
}: {
  player: Player | null;
  undo: () => void;
  redo: () => void;
  settings: EditorSettings;
  onSettingsChange: (change: Partial<EditorSettings>) => void;
  openSettings: (section: SettingsSection) => void;
  /** Whether the AI agents settings section shows. */
  agents: boolean;
  /** The library tabs that show, which leaves out Clips or Activity without them. */
  libraryTabs: LibraryTab[];
  onLibraryTab: (tab: LibraryTab) => void;
  /** Opens the board, when there is one. */
  openBoard?: () => void;
  /** The kinds of item that can be added, or none when items can't be added. */
  itemTypes: ItemType[];
  onAdd: (type: ItemType) => void;
  /** The current scene's items. */
  items: EditorItem[];
  onSelect: (id: string) => void;
  itemCommands: ItemCommands;
}): Command[] {
  const toggleSidebar = (side: 'left' | 'right') =>
    onSettingsChange({
      sidebars: { ...settings.sidebars, [side]: !settings.sidebars[side] },
    });
  const actions: Omit<Command, 'group'>[] = [
    ...(player
      ? [
          {
            id: 'play',
            title: 'Play or pause',
            keys: 'Space',
            run: () => player.togglePlayback(),
          },
          {
            id: 'start',
            title: 'Go to the start',
            run: () => player.requestSeek(0),
          },
        ]
      : []),
    { id: 'undo', title: 'Undo', keys: `${MOD_KEY}+Z`, run: undo },
    { id: 'redo', title: 'Redo', keys: `${MOD_KEY}+Shift+Z`, run: redo },
    ...ITEM_COMMANDS.filter(({ id }) => itemCommands.available(id)).map(
      command => ({
        id: `item-${command.id}`,
        title: command.label,
        where: 'Selection',
        keys: commandKeys(command),
        run: () => itemCommands.run(command.id),
      }),
    ),
    ...itemTypes.map(type => ({
      id: `add-${type.type}`,
      title: `Add ${type.label}`,
      where: 'Elements',
      run: () => onAdd(type),
    })),
    ...LIBRARY_TABS.filter(([tab]) => libraryTabs.includes(tab)).map(
      ([tab, label]) => ({
        id: `library-${tab}`,
        title: `Open ${label}`,
        where: 'Library',
        run: () => onLibraryTab(tab),
      }),
    ),
    ...(openBoard
      ? [{ id: 'board', title: 'Open the board', run: openBoard }]
      : []),
    {
      id: 'left-sidebar',
      title: settings.sidebars.left
        ? 'Close the left sidebar'
        : 'Open the left sidebar',
      keys: `${MOD_KEY}+B`,
      run: () => toggleSidebar('left'),
    },
    {
      id: 'right-sidebar',
      title: settings.sidebars.right
        ? 'Close the right sidebar'
        : 'Open the right sidebar',
      keys: `Alt+${MOD_KEY}+B`,
      run: () => toggleSidebar('right'),
    },
    {
      id: 'timeline',
      title: settings.showTimeline ? 'Hide the timeline' : 'Show the timeline',
      run: () => onSettingsChange({ showTimeline: !settings.showTimeline }),
    },
    ...THEMES.filter(([theme]) => theme !== settings.theme).map(
      ([theme, label]) => ({
        id: `theme-${theme}`,
        title: `Use the ${label.toLowerCase()} theme`,
        where: 'Appearance',
        run: () => onSettingsChange({ theme }),
      }),
    ),
  ];
  return [
    ...actions.map(command => ({ ...command, group: 'Actions' as const })),
    ...items.map(item => ({
      id: `select-${item.id}`,
      group: 'Items' as const,
      title: item.name,
      where: 'Layer',
      run: () => onSelect(item.id),
    })),
    ...SETTINGS_SECTIONS.filter(({ id }) => agents || id !== 'AI agents').map(
      ({ id, words }) => ({
        id: `settings-${id}`,
        group: 'Settings' as const,
        title: id,
        where: 'Settings',
        keys: id === 'Shortcuts' ? '?' : undefined,
        words: words.join(' '),
        run: () => openSettings(id),
      }),
    ),
    ...SHORTCUT_GROUPS.flatMap(([group, rows]) =>
      rows.map(([keys, action]) => ({
        id: `shortcut-${group}-${keys}`,
        group: 'Shortcuts' as const,
        title: action,
        where: group,
        keys,
        run: () => openSettings('Shortcuts'),
      })),
    ),
  ];
}
