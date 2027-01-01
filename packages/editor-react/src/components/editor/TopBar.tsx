import type { Project } from '@saranatour1/core';
import type React from 'react';
import { useState } from 'react';
import type { ItemType, NodeLibrary } from '../../items/types';
import type { ItemsStore, SyncStatus } from '../../items/useItems';
import { cn, MOD_KEY } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import type { EditorSettings } from '../../settings';
import { SidebarTrigger } from '../ui/sidebar';
import { ExportButton } from './ExportButton';
import { deleteProject, type ProjectsMenu, titleOf } from './ProjectsView';
import {
  CheckIcon,
  ChevronDownIcon,
  FolderIcon,
  LeftPanelIcon,
  RedoIcon,
  RightPanelIcon,
  SettingsIcon,
  UsersIcon,
  KeyIcon,
  SignOutIcon,
  UndoIcon,
  SearchIcon,
  TrashIcon,
} from './icons';

/** Who is signed in, for the menu on their picture. */
export interface Account {
  name?: string;
  /** A second line under the name, such as their email or username. */
  detail?: string;
  /** The link to their picture. Without it, the menu shows an initial. */
  image?: string;
  onSignOut: () => void;
  /** Opens the person's organizations: their people, roles and invites. */
  onOpenOrganizations?: () => void;
  /** Opens the passkeys the person confirms it's them with. */
  onOpenPasskeys?: () => void;
}

/**
 * The bar over the canvas, between the sidebars: the sidebar toggles, the
 * project and scene, undo and redo, the search field, and the account and
 * Export on the right. It narrows with the canvas, so the search shrinks to
 * an icon when both sidebars are open.
 */
export function TopBar({
  project,
  sceneName,
  store,
  account,
  projectName = project.name,
  projects,
  itemTypes,
  library,
  theme,
  onThemeChange,
  settingsOpen,
  onSettingsOpenChange,
  onSearch,
  onShowProjects,
  record,
  share,
  activity,
  readOnly = false,
  page = false,
}: {
  project: Project;
  sceneName?: string;
  store: ItemsStore;
  account?: Account;
  theme: EditorSettings['theme'];
  onThemeChange: (theme: EditorSettings['theme']) => void;
  /** Whether the settings show in place of the canvas and the timeline. */
  settingsOpen: boolean;
  onSettingsOpenChange: (open: boolean) => void;
  /** Opens the command palette. */
  onSearch: () => void;
  /** Opens the projects page. */
  onShowProjects: () => void;
  record?: React.ReactNode;
  /** Sharing the project with other people, beside Export. */
  share?: React.ReactNode;
  /** Shown as watching, without undo and redo. */
  readOnly?: boolean;
  page?: boolean;
  activity?: React.ReactNode;
  /** The name the project is saved under. */
  projectName?: string;
  projects?: ProjectsMenu;
  itemTypes: ItemType[];
  library?: NodeLibrary;
}) {
  return (
    <header className="@container grid h-12 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center gap-2 border-b bg-sidebar px-2">
      <div className="flex min-w-0 items-center gap-1">
        {!page && (
          <>
            <SidebarTrigger side="left">
              <LeftPanelIcon />
            </SidebarTrigger>
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
            <nav
              aria-label="Project and scene"
              className="flex min-w-0 items-center gap-1.5 px-1 text-sm"
            >
              {projects ? (
                <ProjectMenu
                  current={projectName}
                  onShowAll={onShowProjects}
                  projects={projects}
                />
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
            <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
            {!readOnly && (
              <>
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
              </>
            )}
            {readOnly ? (
              <span className="ms-1 rounded-md bg-muted px-1.5 py-0.5 text-muted-foreground text-xs">
                Watching
              </span>
            ) : (
              <SyncLabel status={store.sync} />
            )}
          </>
        )}
      </div>

      <button
        aria-label="Search actions, items, settings"
        className={cn(
          'flex size-8 cursor-pointer items-center justify-center gap-2 rounded-lg border border-input bg-background px-2.5 text-muted-foreground text-sm shadow-xs/5 outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring dark:bg-input/32',
          page
            ? '@3xl:w-[min(22rem,36cqw)] @3xl:justify-start'
            : '@5xl:w-[min(22rem,36cqw)] @5xl:justify-start',
        )}
        onClick={onSearch}
        title={`Search actions, items, settings (${MOD_KEY}+K)`}
        type="button"
      >
        <SearchIcon className="shrink-0" />
        <span
          className={cn(
            'hidden min-w-0 flex-1 truncate text-left',
            page ? '@3xl:inline' : '@5xl:inline',
          )}
        >
          Search actions, items, settings
        </span>
        <kbd
          className={cn(
            'hidden shrink-0 rounded border px-1 font-mono text-xs',
            page ? '@3xl:inline' : '@5xl:inline',
          )}
        >
          {MOD_KEY}+K
        </kbd>
      </button>

      <div className="flex items-center justify-end gap-1.5">
        {!page && activity}
        {account && (
          <AccountMenu
            account={account}
            onOpenSettings={() => onSettingsOpenChange(true)}
            onThemeChange={onThemeChange}
            theme={theme}
          />
        )}
        <Button
          aria-label="Editor settings"
          aria-pressed={settingsOpen}
          onClick={() => onSettingsOpenChange(!settingsOpen)}
          size="icon-sm"
          title={`Editor settings (${MOD_KEY}+,)`}
          data-pressed={settingsOpen ? '' : undefined}
          variant="ghost"
        >
          <SettingsIcon />
        </Button>
        {!page && (
          <>
            {record}
            {share}
            <ExportButton
              itemTypes={itemTypes}
              items={store.items}
              library={library}
              name={titleOf(projects, projectName)}
              project={project}
            />
            <SidebarTrigger side="right">
              <RightPanelIcon />
            </SidebarTrigger>
          </>
        )}
      </div>
    </header>
  );
}

/**
 * The project's name, as a menu of the person's other projects to open, and
 * a field to start a new one.
 */
export function ProjectMenu({
  current,
  projects,
  onShowAll,
}: {
  current: string;
  projects: ProjectsMenu;
  onShowAll: () => void;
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
  const remove = (target: string) => {
    setError(null);
    deleteProject(projects, target, current).catch(reason =>
      setError(reason instanceof Error ? reason.message : String(reason)),
    );
  };
  const deleteButton = (target: string) => (
    <Button
      aria-label={`Delete ${target}`}
      className="-my-1 -me-1 opacity-64 hover:opacity-100"
      onClick={event => {
        event.stopPropagation();
        remove(target);
      }}
      size="icon-xs"
      title="Move to Recently deleted"
      variant="ghost"
    >
      <TrashIcon />
    </Button>
  );
  const title = titleOf(projects, current);
  const shared = (projects.shared ?? []).filter(
    other => other.name !== current,
  );
  const others = (projects.list ?? [])
    .filter(other => other.name !== current)
    .map(other => other.name);
  return (
    <Menu>
      <MenuTrigger
        className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent data-popup-open:text-foreground"
        title="Open or start a project"
      >
        <span className="truncate">{title}</span>
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-72" />
      </MenuTrigger>
      <MenuPopup align="center" className="w-72">
        <MenuLabel>Projects</MenuLabel>
        <div className="scroll-fade flex max-h-64 flex-col overflow-y-auto">
          <MenuItem className="font-medium" closeOnClick>
            <FolderIcon />
            <span className="min-w-0 flex-1 truncate">{title}</span>
            <CheckIcon aria-label="Open now" className="opacity-100!" />
            {title === current && deleteButton(current)}
          </MenuItem>
          {projects.list === undefined ? (
            <p className="px-2 py-1.5 text-muted-foreground text-xs">
              Loading your other projects…
            </p>
          ) : (
            others.map(other => (
              <MenuItem key={other} onClick={() => projects.onOpen(other)}>
                <FolderIcon />
                <span className="min-w-0 flex-1 truncate">{other}</span>
                {deleteButton(other)}
              </MenuItem>
            ))
          )}
        </div>
        {shared.length > 0 && (
          <>
            <MenuSeparator />
            <MenuLabel>Shared with you</MenuLabel>
            <div className="scroll-fade flex max-h-40 flex-col overflow-y-auto">
              {shared.map(other => (
                <MenuItem
                  key={other.name}
                  onClick={() => projects.onOpen(other.name)}
                >
                  <FolderIcon />
                  <span className="min-w-0 flex-1 truncate">{other.title}</span>
                  <span className="shrink-0 text-muted-foreground text-xs">
                    {other.owner}
                  </span>
                </MenuItem>
              ))}
            </div>
          </>
        )}
        <MenuSeparator />
        <MenuItem onClick={onShowAll}>
          <FolderIcon />
          All projects
        </MenuItem>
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
function MenuLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2 pt-1.5 pb-1 font-medium text-muted-foreground text-xs">
      {children}
    </div>
  );
}

const themes: { value: EditorSettings['theme']; label: string }[] = [
  { value: 'system', label: 'Same as the system' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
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
        {account.onOpenOrganizations && (
          <MenuItem onClick={account.onOpenOrganizations}>
            <UsersIcon />
            Organizations
          </MenuItem>
        )}
        {account.onOpenPasskeys && (
          <MenuItem onClick={account.onOpenPasskeys}>
            <KeyIcon />
            Passkeys
          </MenuItem>
        )}
        <MenuItem onClick={account.onSignOut}>
          <SignOutIcon />
          Sign out
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

const syncLabels: Record<SyncStatus, string | null> = {
  local: null,
  loading: 'Opening…',
  saving: 'Saving…',
  saved: 'Saved',
  unkept: 'Browser full',
  error: 'Not saved',
};

const syncHints: Partial<Record<SyncStatus, string>> = {
  unkept:
    'This browser is out of room, so changes are only in this tab until they are saved. Keep it open.',
  error:
    'Changes are kept in this browser, and are saved again after the next change or when the editor opens.',
};

/** Whether the project has reached the project store. */
function SyncLabel({ status }: { status: SyncStatus }) {
  const label = syncLabels[status];
  const hint = syncHints[status];
  if (!label) return null;
  return (
    <span
      aria-live="polite"
      className={cn(
        'ms-1 hidden shrink-0 items-center gap-1 text-xs @lg:inline-flex',
        hint ? 'text-destructive-foreground' : 'text-muted-foreground',
      )}
      title={hint}
    >
      {status === 'saved' && <CheckIcon className="size-3.5" />}
      {label}
    </span>
  );
}
