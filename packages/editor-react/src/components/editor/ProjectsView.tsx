import { useRef, useState } from 'react';
import { cn, focusOnMount } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { MoreIcon, TrashIcon } from './icons';

/** One of the person's projects. */
export interface ProjectSummary {
  name: string;
  updatedAt: number;
  /** When it was moved to Recently deleted. */
  deletedAt?: number;
}

/** The person's projects and what can be done with them. */
export interface ProjectsMenu {
  /** Their open projects loaded so far, newest change first, or `undefined` while they load. */
  list: ProjectSummary[] | undefined;
  /** Their projects in Recently deleted loaded so far, newest first. */
  deleted: ProjectSummary[] | undefined;
  /** Loads the next page of each list, given while it has more. */
  loadMore?: { list?: () => void; deleted?: () => void };
  /** Opens a project by its name. */
  onOpen: (name: string) => void;
  /**
   * Starts a project with this name and opens it. Rejects with a message to
   * show, such as when the name is taken.
   */
  onCreate: (name: string) => Promise<void>;
  /** Renames a project and resolves to its new name. */
  onRename: (name: string, to: string) => Promise<string>;
  /** Copies a project and resolves to the copy's name. */
  onDuplicate: (name: string) => Promise<string>;
  /** Moves a project to Recently deleted, or back out of it. */
  onDelete: (name: string, deleted: boolean) => Promise<void>;
  /** Deletes projects in Recently deleted for good. */
  onPurge: (names: string[]) => Promise<void>;
}

/**
 * Moves a project to Recently deleted, and opens another project when it was
 * the one open.
 */
export async function deleteProject(
  projects: ProjectsMenu,
  name: string,
  current: string,
) {
  await projects.onDelete(name, true);
  if (name !== current) return;
  const next = projects.list?.find(project => project.name !== name);
  if (next) projects.onOpen(next.name);
}

const DAY = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 30;

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
const date = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
});

function edited(at: number) {
  const minutes = Math.round((at - Date.now()) / 60_000);
  if (minutes > -60) return `Edited ${relative.format(minutes, 'minute')}`;
  if (minutes > -60 * 24) {
    return `Edited ${relative.format(Math.round(minutes / 60), 'hour')}`;
  }
  if (minutes > -60 * 24 * 7) {
    return `Edited ${relative.format(Math.round(minutes / 60 / 24), 'day')}`;
  }
  return `Edited ${date.format(at)}`;
}

function removedIn(deletedAt: number) {
  const days = Math.max(
    0,
    Math.ceil((deletedAt + RETENTION_DAYS * DAY - Date.now()) / DAY),
  );
  return `Removed for good ${relative.format(days, 'day')}`;
}

const message = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

/**
 * The person's projects, in place of the canvas and the timeline: open,
 * start, rename, duplicate and delete them, and restore or remove for good
 * the ones in Recently deleted.
 */
export function ProjectsView({
  current,
  projects,
  onClose,
}: {
  current: string;
  projects: ProjectsMenu;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'all' | 'deleted'>('all');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<string | null>(null);

  const all = projects.list ?? [];
  const deleted = projects.deleted ?? [];
  const loaded = tab === 'all' ? projects.list : projects.deleted;
  const more = projects.loadMore?.[tab === 'all' ? 'list' : 'deleted'];
  const search = query.trim().toLowerCase();
  const shown = (tab === 'all' ? all : deleted).filter(project =>
    project.name.toLowerCase().includes(search),
  );

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
    } catch (reason) {
      setError(message(reason));
    }
  };

  const remove = (name: string) =>
    run(async () => {
      await deleteProject(projects, name, current);
      setUndo(name);
    });

  const rename = (name: string, to: string) =>
    run(async () => {
      setRenaming(null);
      if (!to.trim() || to.trim() === name) return;
      const next = await projects.onRename(name, to);
      if (name === current) projects.onOpen(next);
    });

  return (
    <div
      className="absolute inset-0 z-30 flex flex-col bg-background outline-none"
      onKeyDown={event => {
        if (event.key === 'Escape' && renaming === null && creating === null) {
          onClose();
        } else event.stopPropagation();
      }}
      ref={focusOnMount}
      tabIndex={-1}
    >
      <main className="scroll-fade min-h-0 flex-1 overflow-auto px-12 py-8">
        <div className="mx-auto flex max-w-6xl flex-col gap-6">
          <div className="flex items-center gap-3">
            <h1 className="mr-auto font-semibold text-xl">Projects</h1>
            <div className="w-60">
              <Input
                aria-label="Search projects"
                onChange={event => setQuery(event.currentTarget.value)}
                placeholder="Search projects"
                size="sm"
                type="search"
                value={query}
              />
            </div>
            {creating === null ? (
              <Button
                onClick={() => setCreating('')}
                size="sm"
                variant="outline"
              >
                New project
              </Button>
            ) : (
              <form
                className="flex items-center gap-1.5"
                onSubmit={event => {
                  event.preventDefault();
                  void run(async () => {
                    await projects.onCreate(creating);
                    onClose();
                  });
                }}
              >
                <Input
                  aria-label="New project name"
                  autoFocus
                  className="w-48!"
                  onChange={event => setCreating(event.currentTarget.value)}
                  onKeyDown={event => {
                    if (event.key === 'Escape') setCreating(null);
                  }}
                  placeholder="Name"
                  size="sm"
                  value={creating}
                />
                <Button size="sm" type="submit" variant="outline">
                  Start
                </Button>
              </form>
            )}
            <Button onClick={onClose} size="sm">
              Back to editor
            </Button>
          </div>

          <div className="flex items-center justify-between gap-3">
            <SegmentedControl aria-label="Projects" role="tablist" size="sm">
              {(
                [
                  ['all', 'All projects'],
                  [
                    'deleted',
                    deleted.length
                      ? `Recently deleted · ${deleted.length}${projects.loadMore?.deleted ? '+' : ''}`
                      : 'Recently deleted',
                  ],
                ] as const
              ).map(([value, label]) => (
                <SegmentedControlItem
                  aria-selected={tab === value}
                  data-pressed={tab === value ? '' : undefined}
                  key={value}
                  onClick={() => setTab(value)}
                  role="tab"
                >
                  {label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
            {tab === 'deleted' && deleted.length > 0 && (
              <Button
                onClick={() =>
                  void run(() =>
                    projects.onPurge(deleted.map(project => project.name)),
                  )
                }
                size="sm"
                variant="destructive-outline"
              >
                Delete all forever
              </Button>
            )}
          </div>

          {error && (
            <p className="text-destructive-foreground text-sm" role="alert">
              {error}
            </p>
          )}

          {loaded === undefined ? (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
              {Array.from({ length: 4 }, (_, index) => (
                <div
                  className="aspect-[16/10] animate-pulse rounded-xl bg-muted"
                  key={index}
                />
              ))}
            </div>
          ) : shown.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground text-sm">
              {search
                ? `No projects match “${query.trim()}”.`
                : tab === 'deleted'
                  ? 'Nothing in Recently deleted.'
                  : 'No projects yet.'}
            </p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] gap-4">
              {shown.map(project => (
                <li className="flex flex-col gap-2" key={project.name}>
                  <button
                    className={cn(
                      'flex aspect-[16/10] cursor-pointer items-center justify-center rounded-xl bg-linear-135 from-slate-700 to-slate-900 font-semibold text-3xl text-white/80 outline-none ring-offset-2 ring-offset-background focus-visible:ring-2 focus-visible:ring-ring',
                      project.name === current && 'ring-2 ring-primary',
                    )}
                    onClick={() => {
                      if (project.deletedAt !== undefined) return;
                      if (project.name !== current) {
                        projects.onOpen(project.name);
                      }
                      onClose();
                    }}
                    tabIndex={project.deletedAt === undefined ? 0 : -1}
                    type="button"
                  >
                    {project.name.slice(0, 1).toUpperCase()}
                  </button>
                  <div className="flex min-w-0 items-center gap-2">
                    {renaming === project.name ? (
                      <RenameField
                        name={project.name}
                        onDone={to => void rename(project.name, to)}
                      />
                    ) : (
                      <div className="flex min-w-0 flex-1 flex-col">
                        <span className="truncate font-medium text-sm">
                          {project.name}
                        </span>
                        <span className="truncate text-muted-foreground text-xs">
                          {project.deletedAt === undefined
                            ? project.name === current
                              ? 'Open now'
                              : edited(project.updatedAt)
                            : removedIn(project.deletedAt)}
                        </span>
                      </div>
                    )}
                    {project.deletedAt === undefined ? (
                      <>
                        <Button
                          aria-label={`Delete ${project.name}`}
                          onClick={() => void remove(project.name)}
                          size="icon-sm"
                          title="Move to Recently deleted"
                          variant="ghost"
                        >
                          <TrashIcon />
                        </Button>
                        <Menu>
                          <MenuTrigger
                            aria-label={`Actions for ${project.name}`}
                            render={<Button size="icon-sm" variant="ghost" />}
                          >
                            <MoreIcon />
                          </MenuTrigger>
                          <MenuPopup align="end">
                            <MenuItem onClick={() => setRenaming(project.name)}>
                              Rename
                            </MenuItem>
                            <MenuItem
                              onClick={() =>
                                void run(() =>
                                  projects.onDuplicate(project.name),
                                )
                              }
                            >
                              Duplicate
                            </MenuItem>
                          </MenuPopup>
                        </Menu>
                      </>
                    ) : null}
                  </div>
                  {project.deletedAt !== undefined && (
                    <div className="flex gap-2">
                      <Button
                        onClick={() =>
                          void run(() => projects.onDelete(project.name, false))
                        }
                        size="sm"
                        variant="outline"
                      >
                        Restore
                      </Button>
                      <Button
                        onClick={() =>
                          void run(() => projects.onPurge([project.name]))
                        }
                        size="sm"
                        variant="destructive-outline"
                      >
                        Delete forever
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          {more && (
            <Button
              className="self-center"
              onClick={more}
              size="sm"
              variant="outline"
            >
              Show more
            </Button>
          )}
        </div>
      </main>
      {undo && (
        <div
          className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-4 rounded-lg border bg-popover px-4 py-2.5 text-sm shadow-lg"
          role="status"
        >
          <span>
            “{undo}” moved to Recently deleted. It’s removed for good in{' '}
            {RETENTION_DAYS} days.
          </span>
          <Button
            onClick={() => {
              setUndo(null);
              void run(() => projects.onDelete(undo, false));
            }}
            size="sm"
            variant="outline"
          >
            Undo
          </Button>
          <Button onClick={() => setUndo(null)} size="sm" variant="ghost">
            Dismiss
          </Button>
        </div>
      )}
    </div>
  );
}

function RenameField({
  name,
  onDone,
}: {
  name: string;
  onDone: (to: string) => void;
}) {
  const [value, setValue] = useState(name);
  const done = useRef(false);
  const finish = (to: string) => {
    if (done.current) return;
    done.current = true;
    onDone(to);
  };
  return (
    <Input
      aria-label={`New name for ${name}`}
      autoFocus
      className="min-w-0 flex-1"
      onBlur={() => finish(value)}
      onChange={event => setValue(event.currentTarget.value)}
      onFocus={event => event.currentTarget.select()}
      onKeyDown={event => {
        if (event.key === 'Enter') finish(value);
        if (event.key === 'Escape') finish(name);
      }}
      size="sm"
      value={value}
    />
  );
}
