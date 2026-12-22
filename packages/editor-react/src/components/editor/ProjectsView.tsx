import { useRef, useState } from 'react';
import { cn, focusOnMount } from '../../lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { usePersistentState } from '../../hooks/usePersistentState';
import { GridIcon, ListIcon, MoreIcon, TrashIcon } from './icons';
import { Thumbnail } from './Thumbnail';

/** One of the person's projects. */
export interface ProjectSummary {
  name: string;
  updatedAt: number;
  /** When it was moved to Recently deleted. */
  deletedAt?: number;
  /** Its first video or picture, shown on its card. */
  poster?: { src: string; kind: 'video' | 'image' };
  /** The video's size in pixels, once one was picked. */
  size?: { width: number; height: number };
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
  /** Projects other people shared with them, opened by `name` as the others. */
  shared?: SharedProject[];
}

export interface SharedProject {
  name: string;
  /** The project's own name, which `name` keeps the owner in front of. */
  title: string;
  owner: string;
}

/** How a project is shown: its own name, also when it is shared. */
export function titleOf(projects: ProjectsMenu | undefined, name: string) {
  const root = projects?.shared?.find(
    project => name === project.name || name.startsWith(`${project.name} / `),
  );
  return root ? root.title + name.slice(root.name.length) : name;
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

function status(project: ProjectSummary) {
  return project.deletedAt === undefined
    ? edited(project.updatedAt)
    : removedIn(project.deletedAt);
}

const sizeLabel = ({ width, height }: { width: number; height: number }) =>
  `${width} × ${height}`;

type Layout = 'gallery' | 'list';

const LAYOUTS = [
  ['gallery', 'Gallery', GridIcon],
  ['list', 'List', ListIcon],
] as const;

const COVERS = [
  'from-sky-500 to-indigo-600',
  'from-violet-500 to-fuchsia-600',
  'from-rose-500 to-orange-500',
  'from-amber-400 to-rose-500',
  'from-emerald-500 to-teal-600',
  'from-cyan-500 to-blue-600',
  'from-slate-600 to-slate-900',
];

function coverOf(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return COVERS[Math.abs(hash) % COVERS.length];
}

/** A project's first video or picture, or a colored card with its initial. */
function Cover({
  project,
  className,
  initialClassName,
}: {
  project: ProjectSummary;
  className?: string;
  initialClassName: string;
}) {
  return (
    <span className={cn('block size-full', className)}>
      {project.poster ? (
        <Thumbnail kind={project.poster.kind} url={project.poster.src} />
      ) : (
        <span
          className={cn(
            'flex size-full items-center justify-center bg-linear-135 font-semibold text-white/90',
            coverOf(project.name),
            initialClassName,
          )}
        >
          {project.name.slice(0, 1).toUpperCase()}
        </span>
      )}
    </span>
  );
}

function Skeleton({ layout }: { layout: Layout }) {
  return layout === 'gallery' ? (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-5 gap-y-6">
      {Array.from({ length: 4 }, (_, index) => (
        <div className="flex flex-col gap-2.5" key={index}>
          <div className="aspect-video animate-pulse rounded-xl bg-muted" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  ) : (
    <div className="flex flex-col gap-2">
      {Array.from({ length: 4 }, (_, index) => (
        <div className="h-12 animate-pulse rounded-lg bg-muted" key={index} />
      ))}
    </div>
  );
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
  const [layout, setLayout] = usePersistentState<Layout>(
    'projects-layout',
    'gallery',
    stored => (stored === 'gallery' || stored === 'list' ? stored : null),
  );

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

  const openProps = (project: ProjectSummary) => ({
    onClick: () => {
      if (project.deletedAt !== undefined) return;
      if (project.name !== current) projects.onOpen(project.name);
      onClose();
    },
    tabIndex: project.deletedAt === undefined ? 0 : -1,
    type: 'button' as const,
  });

  const title = (project: ProjectSummary, withStatus = true) =>
    renaming === project.name ? (
      <RenameField
        name={project.name}
        onDone={to => void rename(project.name, to)}
      />
    ) : (
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium text-sm">{project.name}</span>
        {withStatus && (
          <span className="truncate text-muted-foreground text-xs">
            {status(project)}
          </span>
        )}
      </div>
    );

  const actions = (project: ProjectSummary) =>
    project.deletedAt === undefined ? (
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
              onClick={() => void run(() => projects.onDuplicate(project.name))}
            >
              Duplicate
            </MenuItem>
          </MenuPopup>
        </Menu>
      </>
    ) : (
      <>
        <Button
          onClick={() => void run(() => projects.onDelete(project.name, false))}
          size="sm"
          variant="outline"
        >
          Restore
        </Button>
        <Menu>
          <MenuTrigger
            aria-label={`Actions for ${project.name}`}
            render={<Button size="icon-sm" variant="ghost" />}
          >
            <MoreIcon />
          </MenuTrigger>
          <MenuPopup align="end">
            <MenuItem
              onClick={() => void run(() => projects.onPurge([project.name]))}
              className="text-destructive-foreground"
            >
              Delete forever
            </MenuItem>
          </MenuPopup>
        </Menu>
      </>
    );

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
            <div className="flex items-center gap-3">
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
              <SegmentedControl aria-label="Show projects as" size="sm">
                {LAYOUTS.map(([value, label, Icon]) => (
                  <SegmentedControlItem
                    aria-label={label}
                    aria-pressed={layout === value}
                    data-pressed={layout === value ? '' : undefined}
                    key={value}
                    onClick={() => setLayout(value)}
                    title={label}
                  >
                    <Icon />
                  </SegmentedControlItem>
                ))}
              </SegmentedControl>
            </div>
          </div>

          {error && (
            <p className="text-destructive-foreground text-sm" role="alert">
              {error}
            </p>
          )}

          {loaded === undefined ? (
            <Skeleton layout={layout} />
          ) : shown.length === 0 ? (
            <p className="py-12 text-center text-muted-foreground text-sm">
              {search
                ? `No projects match “${query.trim()}”.`
                : tab === 'deleted'
                  ? 'Nothing in Recently deleted.'
                  : 'No projects yet.'}
            </p>
          ) : layout === 'gallery' ? (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-x-5 gap-y-6">
              {shown.map(project => (
                <li className="group flex flex-col gap-2.5" key={project.name}>
                  <button
                    aria-label={`Open ${project.name}`}
                    className={cn(
                      'relative aspect-video cursor-pointer overflow-hidden rounded-xl border bg-muted shadow-xs outline-none ring-offset-2 ring-offset-background transition-shadow focus-visible:ring-2 focus-visible:ring-ring group-hover:shadow-md',
                      project.name === current && 'ring-2 ring-primary',
                      project.deletedAt !== undefined && 'cursor-default',
                    )}
                    {...openProps(project)}
                  >
                    <Cover
                      className="transition-transform duration-300 group-hover:scale-[1.03]"
                      initialClassName="text-4xl"
                      project={project}
                    />
                    {project.name === current && (
                      <span className="absolute top-2 left-2 rounded-md bg-background/90 px-1.5 py-0.5 font-medium text-xs shadow-xs">
                        Open now
                      </span>
                    )}
                    {project.size && (
                      <span className="absolute right-2 bottom-2 rounded-md bg-black/55 px-1.5 py-0.5 font-medium text-white text-xs tabular-nums">
                        {sizeLabel(project.size)}
                      </span>
                    )}
                  </button>
                  <div className="flex min-w-0 items-center gap-1">
                    {title(project)}
                    {actions(project)}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <div className="overflow-hidden rounded-xl border">
              <div className="grid grid-cols-[minmax(0,1fr)_7rem_9rem_auto] items-center gap-4 border-b bg-muted/50 px-3 py-2 font-medium text-muted-foreground text-xs">
                <span className="pl-[4.75rem]">Name</span>
                <span>Size</span>
                <span>{tab === 'deleted' ? 'Removed' : 'Last change'}</span>
                <span className="w-17" />
              </div>
              <ul className="divide-y">
                {shown.map(project => (
                  <li
                    className={cn(
                      'grid grid-cols-[minmax(0,1fr)_7rem_9rem_auto] items-center gap-4 px-3 py-2 transition-colors hover:bg-muted/50',
                      project.name === current && 'bg-muted/40',
                    )}
                    key={project.name}
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        aria-label={`Open ${project.name}`}
                        className={cn(
                          'relative aspect-video w-16 shrink-0 cursor-pointer overflow-hidden rounded-md border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring',
                          project.name === current && 'ring-2 ring-primary',
                          project.deletedAt !== undefined && 'cursor-default',
                        )}
                        {...openProps(project)}
                      >
                        <Cover initialClassName="text-sm" project={project} />
                      </button>
                      {title(project, false)}
                    </div>
                    <span className="truncate text-muted-foreground text-sm tabular-nums">
                      {project.size ? sizeLabel(project.size) : '—'}
                    </span>
                    <span className="truncate text-muted-foreground text-sm">
                      {status(project)}
                    </span>
                    <div className="flex min-w-17 justify-end gap-1">
                      {actions(project)}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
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
