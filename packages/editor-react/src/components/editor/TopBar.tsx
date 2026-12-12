import type {Player, Project} from '@saranatour1/core';
import type React from 'react';
import {useMemo, useState} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import {aspectRatio} from '../../hooks/useVideoSize';
import type {ItemType, NodeLibrary} from '../../items/types';
import type {ItemsStore, SyncStatus} from '../../items/useItems';
import {cn} from '../../lib/utils';
import {Button} from '../ui/button';
import {Input} from '../ui/input';
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import {Popover, PopoverPopup, PopoverTrigger} from '../ui/popover';
import type {EditorSettings} from '../../settings';
import {SidebarTrigger} from '../ui/sidebar';
import {ExportButton} from './ExportButton';
import {
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  LeftPanelIcon,
  RedoIcon,
  RightPanelIcon,
  SettingsIcon,
  SignOutIcon,
  UndoIcon,
} from './icons';

/** The modifier key that shortcuts use, as the keyboard labels it. */
const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
const MOD_KEY = /Mac|iPhone|iPad/.test(userAgent) ? 'Cmd' : 'Ctrl';

/** Who is signed in, for the menu on their picture. */
export interface Account {
  name?: string;
  /** A second line under the name, such as their email or username. */
  detail?: string;
  /** The link to their picture. Without it, the menu shows an initial. */
  image?: string;
  onSignOut: () => void;
}

/** The person's projects, for the menu on the project's name. */
export interface ProjectsMenu {
  /** Their names, newest change first, or `undefined` while they load. */
  names: string[] | undefined;
  /** Opens a project by its name. */
  onOpen: (name: string) => void;
  /**
   * Starts a project with this name and opens it. Rejects with a message to
   * show, such as when the name is taken.
   */
  onCreate: (name: string) => Promise<void>;
}

/**
 * The bar across the top of the editor: the sidebar toggles, undo and redo,
 * the project and scene with the video's format under them, and the account
 * and Export on the right.
 */
export function TopBar({
  project,
  player,
  sceneName,
  store,
  account,
  projectName = project.name,
  projects,
  itemTypes,
  library,
  theme,
  onThemeChange,
  settings,
  settingsOpen,
  onSettingsOpenChange,
}: {
  project: Project;
  player: Player | null;
  sceneName?: string;
  store: ItemsStore;
  account?: Account;
  theme: EditorSettings['theme'];
  onThemeChange: (theme: EditorSettings['theme']) => void;
  /** The editor's settings, shown from the gear button. */
  settings: React.ReactNode;
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  /** The name the project is saved under. */
  projectName?: string;
  projects?: ProjectsMenu;
  itemTypes: ItemType[];
  library?: NodeLibrary;
}) {
  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-sidebar px-2">
      <div className="flex min-w-0 items-center gap-1">
        <SidebarTrigger side="left">
          <LeftPanelIcon />
        </SidebarTrigger>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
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
      </div>

      <div className="flex min-w-0 flex-col items-center leading-tight">
        <nav
          aria-label="Project and scene"
          className="flex min-w-0 max-w-full items-center gap-1.5 text-sm"
        >
          {projects ? (
            <ProjectMenu current={projectName} projects={projects} />
          ) : (
            <span className="truncate text-muted-foreground">
              {projectName}
            </span>
          )}
          {sceneName && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/48">
                /
              </span>
              <span className="truncate font-medium">{sceneName}</span>
            </>
          )}
        </nav>
        {player && <VideoFormat player={player} project={project} />}
      </div>

      <div className="flex min-w-0 items-center justify-end gap-2">
        <SyncLabel status={store.sync} />
        {account && (
          <AccountMenu
            account={account}
            onOpenSettings={() => onSettingsOpenChange(true)}
            onThemeChange={onThemeChange}
            theme={theme}
          />
        )}
        <Popover onOpenChange={onSettingsOpenChange} open={settingsOpen}>
          <PopoverTrigger
            aria-label="Editor settings"
            render={
              <Button size="icon-sm" title="Editor settings" variant="ghost" />
            }
          >
            <SettingsIcon />
          </PopoverTrigger>
          <PopoverPopup align="end" className="w-96 py-1">
            {settings}
          </PopoverPopup>
        </Popover>
        <ExportButton
          itemTypes={itemTypes}
          items={store.items}
          library={library}
          project={project}
        />
        <SidebarTrigger side="right">
          <RightPanelIcon />
        </SidebarTrigger>
      </div>
    </header>
  );
}

/**
 * The project's name, as a menu of the person's other projects to open, and
 * a field to start a new one.
 */
function ProjectMenu({
  current,
  projects,
}: {
  current: string;
  projects: ProjectsMenu;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const create = async () => {
    const wanted = name.trim();
    if (!wanted || creating) return;
    setCreating(true);
    setError(null);
    try {
      await projects.onCreate(wanted);
      setName('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setCreating(false);
    }
  };
  const others = (projects.names ?? []).filter(other => other !== current);
  return (
    <Menu>
      <MenuTrigger
        className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent data-popup-open:text-foreground"
        title="Open or start a project"
      >
        <span className="truncate">{current}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-72" />
      </MenuTrigger>
      <MenuPopup align="center" className="w-72">
        <MenuLabel>Projects</MenuLabel>
        <div className="flex max-h-64 flex-col overflow-y-auto">
          <MenuItem className="font-medium" closeOnClick>
            <FolderIcon />
            <span className="min-w-0 flex-1 truncate">{current}</span>
            <CheckIcon aria-label="Open now" className="opacity-100!" />
          </MenuItem>
          {projects.names === undefined ? (
            <p className="px-2 py-1.5 text-muted-foreground text-xs">
              Loading your other projects…
            </p>
          ) : (
            others.map(other => (
              <MenuItem key={other} onClick={() => projects.onOpen(other)}>
                <FolderIcon />
                <span className="min-w-0 flex-1 truncate">{other}</span>
              </MenuItem>
            ))
          )}
        </div>
        <MenuSeparator />
        <form
          className="flex flex-col gap-1.5 p-1"
          onSubmit={event => {
            event.preventDefault();
            void create();
          }}
        >
          <label
            className="px-1 text-muted-foreground text-xs"
            htmlFor="new-project-name"
          >
            New project
          </label>
          <div className="flex items-center gap-1.5">
            <Input
              aria-invalid={error ? true : undefined}
              id="new-project-name"
              // The menu would take typed letters to jump between items.
              onKeyDown={event => event.stopPropagation()}
              onValueChange={setName}
              placeholder="Name"
              size="sm"
              value={name}
            />
            <Button size="sm" type="submit" variant="outline">
              {creating ? 'Starting…' : 'Start'}
            </Button>
          </div>
          {error && <p className="px-1 text-destructive text-xs">{error}</p>}
        </form>
      </MenuPopup>
    </Menu>
  );
}

/** A small heading over a part of a menu. */
function MenuLabel({children}: {children: React.ReactNode}) {
  return (
    <div className="px-2 pt-1.5 pb-1 font-medium text-muted-foreground text-xs">
      {children}
    </div>
  );
}

const themes: {value: EditorSettings['theme']; label: string}[] = [
  {value: 'system', label: 'Same as the system'},
  {value: 'light', label: 'Light'},
  {value: 'dark', label: 'Dark'},
];

/**
 * The signed-in person's picture, as a menu with who they are, the editor's
 * look and settings, and a way to sign out.
 */
function AccountMenu({
  account,
  theme,
  onThemeChange,
  onOpenSettings,
}: {
  account: Account;
  theme: EditorSettings['theme'];
  onThemeChange: (theme: EditorSettings['theme']) => void;
  onOpenSettings: () => void;
}) {
  const avatar = (size: string) => (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted font-medium text-muted-foreground text-xs',
        size,
      )}
    >
      {account.image ? (
        <img alt="" className="size-full object-cover" src={account.image} />
      ) : (
        (account.name?.[0]?.toUpperCase() ?? '?')
      )}
    </span>
  );
  return (
    <Menu>
      <MenuTrigger
        aria-label="Account"
        className="flex shrink-0 cursor-pointer rounded-full outline-none hover:ring-2 hover:ring-ring/40 focus-visible:ring-2 focus-visible:ring-ring data-popup-open:ring-2 data-popup-open:ring-ring/60"
        title={account.name ? `Signed in as ${account.name}` : 'Account'}
      >
        {avatar('size-7')}
      </MenuTrigger>
      <MenuPopup align="end" className="w-64">
        <div className="flex items-center gap-2.5 px-2 py-2">
          {avatar('size-8')}
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="truncate font-medium text-sm">
              {account.name ?? 'Signed in'}
            </span>
            {account.detail && (
              <span className="truncate text-muted-foreground text-xs">
                {account.detail}
              </span>
            )}
          </div>
        </div>
        <MenuSeparator />
        <MenuLabel>Theme</MenuLabel>
        <MenuRadioGroup
          onValueChange={value => onThemeChange(value)}
          value={theme}
        >
          {themes.map(option => (
            <MenuRadioItem
              closeOnClick={false}
              key={option.value}
              value={option.value}
            >
              {option.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuItem onClick={onOpenSettings}>
          <SettingsIcon />
          Editor settings
        </MenuItem>
        <MenuItem onClick={account.onSignOut}>
          <SignOutIcon />
          Sign out
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

/** The video's aspect ratio, size, frame rate and length, in one line. */
function VideoFormat({project, player}: {project: Project; player: Player}) {
  const duration = useSubscribableValue(player.onDurationChanged);
  // Follows the size when the preview bar changes it.
  const size = useSubscribableValue(project.meta.shared.size.onChanged);
  const fps = player.status.fps;
  const length = useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        style: 'unit',
        unit: 'second',
        unitDisplay: 'narrow',
        maximumFractionDigits: 2,
      }),
    [],
  );

  const parts = [
    aspectRatio(size.width, size.height),
    `${size.width}×${size.height}`,
    `${fps} fps`,
    length.format(duration / fps),
  ];

  return (
    <span className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
      {parts.join(' · ')}
    </span>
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
        'hidden shrink-0 text-xs sm:inline',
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
