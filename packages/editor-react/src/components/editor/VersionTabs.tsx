import { useState } from 'react';
import { cn } from '../../lib/utils';
import {
  type ProjectVersion,
  type ProjectVersions,
  allVersions,
} from '../../project/store';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu';
import { ChevronDownIcon, PlusIcon, TrashIcon } from './icons';

const messageOf = (reason: unknown) =>
  reason instanceof Error ? reason.message : String(reason);

/** Runs one change at a time, keeping why the last one failed. */
function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const attempt = async (work: () => Promise<unknown>) => {
    if (busy) return false;
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (reason) {
      setError(messageOf(reason));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, attempt };
}

/** Copies the open project into a new version and opens it. */
export function useNewVersion(versions: ProjectVersions, current: string) {
  const { busy, error, attempt } = useAttempt();
  const create = () =>
    attempt(async () => versions.onOpen(await versions.onCreate(current)));
  return { busy, error, create };
}

/**
 * Tabs over the canvas for the original video and its versions: open one,
 * copy the open one into a new version, or rename or delete a version.
 */
export function VersionTabs({
  versions,
  current,
}: {
  versions: ProjectVersions;
  /** The open project's name. */
  current: string;
}) {
  const fresh = useNewVersion(versions, current);
  const { state } = versions;
  if (!state) return null;

  return (
    <div className="flex h-9 shrink-0 items-center gap-1 border-b bg-sidebar px-2">
      <nav
        aria-label="Versions"
        className="scroll-fade flex min-w-0 items-center gap-0.5 overflow-x-auto"
      >
        {allVersions(state).map(version => (
          <VersionTab
            key={version.project}
            open={version.project === current}
            original={state.original.project}
            version={version}
            versions={versions}
          />
        ))}
      </nav>
      <Button
        aria-busy={fresh.busy}
        className="shrink-0"
        onClick={() => void fresh.create()}
        size="xs"
        title="Copy this version into a new one"
        variant="ghost"
      >
        <PlusIcon />
        New version
      </Button>
      {fresh.error && (
        <span className="truncate text-destructive-foreground text-xs">
          {fresh.error}
        </span>
      )}
    </div>
  );
}

function VersionTab({
  version,
  versions,
  open,
  original,
}: {
  version: ProjectVersion;
  versions: ProjectVersions;
  open: boolean;
  /** The original's project name, opened when the open version is deleted. */
  original: string;
}) {
  const isOriginal = version.project === original;
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(version.title);
  const [deleting, setDeleting] = useState(false);
  const { error, attempt } = useAttempt();

  if (renaming) {
    const save = async () => {
      const wanted = title.trim();
      if (wanted === version.title || !wanted) {
        setRenaming(false);
        return;
      }
      if (await attempt(() => versions.onRename(version.project, wanted))) {
        setRenaming(false);
      }
    };
    return (
      <form
        className="flex shrink-0 items-center gap-1"
        onSubmit={event => {
          event.preventDefault();
          void save();
        }}
      >
        <Input
          aria-invalid={error ? true : undefined}
          aria-label="Version title"
          autoFocus
          className="w-40"
          onBlur={() => void save()}
          onChange={event =>
            setTitle((event.currentTarget as HTMLInputElement).value)
          }
          onKeyDown={event => {
            event.stopPropagation();
            if (event.key === 'Escape') setRenaming(false);
          }}
          size="sm"
          title={error ?? undefined}
          value={title}
        />
      </form>
    );
  }

  return (
    <div
      className={cn(
        'flex shrink-0 items-center rounded-md text-sm',
        open
          ? 'bg-accent font-medium text-foreground'
          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}
    >
      <button
        aria-current={open ? 'page' : undefined}
        className="max-w-48 truncate rounded-md px-2 py-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => {
          if (!open) versions.onOpen(version.project);
        }}
        onDoubleClick={() => {
          if (isOriginal) return;
          setTitle(version.title);
          setRenaming(true);
        }}
        title={
          isOriginal
            ? version.title
            : `${version.title} (double-click to rename)`
        }
        type="button"
      >
        {version.title}
      </button>
      {!isOriginal && (
        <Menu onOpenChange={next => !next && setDeleting(false)}>
          <MenuTrigger
            aria-label={`More for ${version.title}`}
            className="flex size-6 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent [&_svg]:size-3.5"
          >
            <ChevronDownIcon />
          </MenuTrigger>
          <MenuPopup align="start" className="w-48">
            <MenuItem
              onClick={() => {
                setTitle(version.title);
                setRenaming(true);
              }}
            >
              Rename
            </MenuItem>
            <MenuItem
              closeOnClick={deleting}
              onClick={() =>
                deleting
                  ? void attempt(async () => {
                      await versions.onDelete(version.project);
                      if (open) versions.onOpen(original);
                    })
                  : setDeleting(true)
              }
            >
              <TrashIcon />
              {deleting ? 'Delete for good' : 'Delete'}
            </MenuItem>
            {error && (
              <p className="px-2 py-1 text-destructive-foreground text-xs">
                {error}
              </p>
            )}
          </MenuPopup>
        </Menu>
      )}
    </div>
  );
}
