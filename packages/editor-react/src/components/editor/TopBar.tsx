import type {Player, Project} from '@saranatour1/core';
import type React from 'react';
import {useMemo, useState} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import {aspectRatio} from '../../hooks/useVideoSize';
import type {ItemsStore, SyncStatus} from '../../items/useItems';
import {cn} from '../../lib/utils';
import {Button} from '../ui/button';
import {Input} from '../ui/input';
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from '../ui/menu';
import {SidebarTrigger} from '../ui/sidebar';
import {
  ChevronDownIcon,
  ExportIcon,
  LeftPanelIcon,
  RedoIcon,
  RightPanelIcon,
  UndoIcon,
} from './icons';

/** The modifier key that shortcuts use, as the keyboard labels it. */
const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const MOD_KEY = /Mac|iPhone|iPad/.test(userAgent) ? 'Cmd' : 'Ctrl';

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
}: {
  project: Project;
  player: Player | null;
  sceneName?: string;
  store: ItemsStore;
  account?: React.ReactNode;
  /** The name the project is saved under. */
  projectName?: string;
  projects?: ProjectsMenu;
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
        {account}
        <ExportButton />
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
        className="flex min-w-0 items-center gap-0.5 rounded-md px-1 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        title="Open or start a project"
      >
        <span className="truncate">{current}</span>
        <ChevronDownIcon className="size-3.5 shrink-0" />
      </MenuTrigger>
      <MenuPopup className="w-64">
        {projects.names === undefined ? (
          <p className="px-2 py-1.5 text-muted-foreground text-sm">
            Loading projects…
          </p>
        ) : others.length === 0 ? (
          <p className="px-2 py-1.5 text-muted-foreground text-sm">
            No other projects yet.
          </p>
        ) : (
          <div className="flex max-h-64 flex-col overflow-y-auto">
            {others.map(other => (
              <MenuItem key={other} onClick={() => projects.onOpen(other)}>
                <span className="truncate">{other}</span>
              </MenuItem>
            ))}
          </div>
        )}
        <MenuSeparator />
        <form
          className="flex flex-col gap-1.5 p-1"
          onSubmit={event => {
            event.preventDefault();
            void create();
          }}
        >
          <div className="flex items-center gap-1.5">
            <Input
              aria-label="New project name"
              // The menu would take typed letters to jump between items.
              onKeyDown={event => event.stopPropagation()}
              onValueChange={setName}
              placeholder="New project name"
              size="sm"
              value={name}
            />
            <Button size="sm" type="submit">
              Start
            </Button>
          </div>
          {error && <p className="text-destructive text-xs">{error}</p>}
        </form>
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

/**
 * Export opens a note for now: the editor can't render a video file yet, so
 * the button holds the place where rendering will start.
 */
function ExportButton() {
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" />}>
        <ExportIcon />
        Export
      </MenuTrigger>
      <MenuPopup align="end" className="max-w-64">
        <p className="px-2 py-1.5 text-muted-foreground text-sm">
          Rendering to a video file isn’t available in the editor yet. It’s
          coming in a later update.
        </p>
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
