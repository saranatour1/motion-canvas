import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { EditorItem } from '../../items/types';
import {
  type MediaFile,
  type ProjectVersion,
  type ProjectVersions,
  type UploadMedia,
  allVersions,
} from '../../project/store';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import {
  ExportIcon,
  ImageIcon,
  PlusIcon,
  SoundIcon,
  TrashIcon,
  VideoIcon,
} from './icons';
import { isPlaceable } from './QuickMedia';
import { Thumbnail } from './Thumbnail';
import { UploadList, useUploads } from './Uploads';
import { useNewVersion } from './VersionTabs';

/** The kinds of files the media library takes and can add to a scene. */
const ACCEPT = 'image/*,video/*,audio/*';

/** How many files show before "Show more". */
const PAGE = 24;

/** How long a delete button waits for its second click, in milliseconds. */
const ARMED_FOR = 3000;

/**
 * The media library: uploads images, videos and sound, lists them, and adds one to
 * the current scene when it is clicked.
 *
 * @remarks
 * The files come from the host, such as everything the person uploaded to
 * their account. Files uploaded here are shown at once, before the host's
 * list catches up, and are the only ones shown when the host has no list.
 */
export function MediaPanel({
  files,
  upload,
  canAdd,
  onAdd,
  onDelete,
  items,
  versions,
  current,
}: {
  /** The host's files, or `undefined` while they load or without a host list. */
  files: MediaFile[] | undefined;
  upload: UploadMedia | null;
  /** Why files can't be added to the scene, or `true` when they can. */
  canAdd: true | string;
  onAdd: (file: MediaFile) => void;
  /** Deletes a file for good. Without it, tiles have no delete button. */
  onDelete?: (file: MediaFile) => Promise<unknown>;
  /** The project's items, to tell which files it plays. */
  items: EditorItem[];
  /** The versions of this video, shown first, each opening where it was left. */
  versions?: ProjectVersions;
  /** The open project's name. */
  current: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [recent, setRecent] = useState<MediaFile[]>([]);
  const [deleted, setDeleted] = useState<ReadonlySet<string>>(new Set());
  const [dragging, setDragging] = useState(false);
  const uploads = useUploads(upload, file => {
    setRecent(list => [file, ...list]);
    return null;
  });

  const shown = useMemo(() => {
    const seen = new Set<string>();
    return [...recent, ...(files ?? [])].filter(file => {
      if (
        !isPlaceable(file.type) ||
        seen.has(file.url) ||
        deleted.has(file.url)
      ) {
        return false;
      }
      seen.add(file.url);
      return true;
    });
  }, [recent, files, deleted]);
  const uses = useMemo(() => {
    const count = new Map<string, number>();
    for (const item of items) {
      const src = item.values.src;
      if (typeof src === 'string') count.set(src, (count.get(src) ?? 0) + 1);
    }
    return count;
  }, [items]);
  const remove =
    onDelete &&
    (async (file: MediaFile) => {
      await onDelete(file);
      setDeleted(list => new Set(list).add(file.url));
    });
  const [limit, setLimit] = useState(PAGE);

  const sendAll = (list: FileList | null | undefined) =>
    uploads.sendAll(
      Array.from(list ?? []).filter(file => isPlaceable(file.type)),
    );

  if (!upload && shown.length === 0) {
    return (
      <p className="px-2 py-1 text-muted-foreground text-xs">
        Uploading isn’t available here. Add an image or a video with + and paste
        its URL in the inspector.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-2 py-2">
      {versions?.state && (
        <VersionShelf
          current={current}
          state={versions.state}
          versions={versions}
        />
      )}
      {upload && (
        <div
          className={cn(
            'flex flex-col items-center gap-2 rounded-lg border border-dashed px-3 py-4 text-center transition-colors',
            dragging ? 'border-ring bg-accent' : 'border-input',
          )}
          onDragLeave={() => setDragging(false)}
          onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault();
            setDragging(true);
          }}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            sendAll(event.dataTransfer.files);
          }}
        >
          <input
            accept={ACCEPT}
            className="hidden"
            multiple
            onChange={event => {
              const list = event.currentTarget.files;
              sendAll(list);
              // Cleared so that picking the same file again uploads it again.
              event.currentTarget.value = '';
            }}
            ref={input}
            type="file"
          />
          <Button
            aria-describedby={hintId}
            onClick={() => input.current?.click()}
            size="sm"
            variant="outline"
          >
            <ExportIcon />
            Upload media
          </Button>
          <p className="text-muted-foreground text-xs" id={hintId}>
            Or drop images, videos or sound here. You can also paste one, or
            drop it anywhere, to add it to the scene.
          </p>
        </div>
      )}

      <UploadList
        onDismiss={uploads.dismiss}
        onRetry={uploads.retry}
        pending={uploads.pending}
      />

      {shown.length > 0 ? (
        <>
          {canAdd !== true && (
            <p className="text-muted-foreground text-xs">{canAdd}</p>
          )}
          <ul className="grid grid-cols-2 gap-2">
            {shown.slice(0, limit).map(file => (
              <li key={file.url}>
                <MediaTile
                  canAdd={canAdd === true}
                  file={file}
                  onAdd={() => onAdd(file)}
                  onDelete={remove && (() => remove(file))}
                  uses={uses.get(file.url) ?? 0}
                />
              </li>
            ))}
          </ul>
          {shown.length > limit && (
            <Button
              onClick={() => setLimit(limit + PAGE)}
              size="sm"
              variant="outline"
            >
              Show more
            </Button>
          )}
        </>
      ) : files === undefined && upload ? (
        <ul aria-label="Loading media" className="grid grid-cols-2 gap-2">
          {Array.from({ length: 4 }, (_, index) => (
            <li
              className="aspect-video animate-pulse rounded-md bg-muted"
              key={index}
            />
          ))}
        </ul>
      ) : (
        files !== undefined &&
        uploads.pending.length === 0 && (
          <p className="text-muted-foreground text-xs">
            Files you upload are listed here. Click one to add it to the scene.
          </p>
        )
      )}
    </div>
  );
}

function MediaTile({
  file,
  canAdd,
  onAdd,
  onDelete,
  uses,
}: {
  file: MediaFile;
  canAdd: boolean;
  onAdd: () => void;
  onDelete?: () => Promise<unknown>;
  /** How many of the project's items play the file. */
  uses: number;
}) {
  const kind = kindOf(file.type);
  const name =
    file.name ??
    (kind === 'video' ? 'Video' : kind === 'sound' ? 'Audio' : 'Image');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const remove = async () => {
    if (!onDelete || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onDelete();
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : "Couldn't delete it.",
      );
      setBusy(false);
    }
  };

  return (
    <div className={cn('group/tile relative', busy && 'opacity-50')}>
      <TileButton
        canAdd={canAdd}
        kind={kind}
        name={name}
        onAdd={onAdd}
        url={file.url}
      />
      {onDelete && (
        <DeleteButton busy={busy} name={name} onDelete={remove} uses={uses} />
      )}
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
    </div>
  );
}

/**
 * Deletes a file for good on a double click. A single click only says so,
 * and from the keyboard a second press within a few seconds deletes it.
 */
function DeleteButton({
  name,
  uses,
  busy,
  onDelete,
}: {
  name: string;
  uses: number;
  busy: boolean;
  onDelete: () => void;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), ARMED_FOR);
    return () => clearTimeout(timer);
  }, [armed]);

  const used =
    uses === 0
      ? ''
      : ` It is used ${uses === 1 ? 'once' : `${uses} times`} in this project, and ${uses === 1 ? 'that part' : 'those parts'} will show nothing.`;
  const hint = armed
    ? `Double-click to delete ${name} forever.${used}`
    : `Delete ${name} forever (double-click).${used}`;

  return (
    <button
      aria-busy={busy}
      aria-label={hint}
      className={cn(
        'absolute top-1 right-1 flex h-6 items-center gap-1 rounded-md px-1.5 text-xs outline-none transition-opacity hover:bg-destructive hover:text-white focus-visible:ring-2 focus-visible:ring-ring',
        armed
          ? 'bg-destructive text-white'
          : 'bg-background/80 opacity-0 group-focus-within/tile:opacity-100 group-hover/tile:opacity-100',
      )}
      onClick={event => {
        if (event.detail === 0 && armed) onDelete();
        else setArmed(true);
      }}
      onDoubleClick={onDelete}
      title={hint}
      type="button"
    >
      <TrashIcon className="size-3.5" />
      {armed && <span>Double-click</span>}
    </button>
  );
}

function TileButton({
  name,
  kind,
  url,
  canAdd,
  onAdd,
}: {
  name: string;
  kind: PreviewKind;
  url: string;
  canAdd: boolean;
  onAdd: () => void;
}) {
  return (
    <button
      aria-label={`Add ${name} to the scene`}
      className={cn(
        'flex w-full flex-col gap-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
        !canAdd && 'cursor-default',
      )}
      onClick={canAdd ? onAdd : undefined}
      title={canAdd ? `Add ${name} to the scene` : name}
      type="button"
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-md border bg-muted">
        <Preview kind={kind} url={url} />
        {canAdd && (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/60 opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-within/tile:opacity-100">
            <PlusIcon />
          </span>
        )}
      </span>
      <span className="truncate text-xs">{name}</span>
    </button>
  );
}

type PreviewKind = 'video' | 'image' | 'sound';

function kindOf(type: string): PreviewKind {
  return type.startsWith('video/')
    ? 'video'
    : type.startsWith('audio/')
      ? 'sound'
      : 'image';
}

const KIND_ICON = { video: VideoIcon, image: ImageIcon, sound: SoundIcon };

/** What a tile shows: a video's first frame, a picture, or a sound icon. */
function Preview({ kind, url }: { kind: PreviewKind; url?: string }) {
  const Icon = KIND_ICON[kind];
  return (
    <>
      {kind === 'sound' || !url ? (
        <span className="flex size-full items-center justify-center text-muted-foreground">
          <Icon className="size-6" />
        </span>
      ) : (
        <Thumbnail kind={kind} url={url} />
      )}
      <span className="absolute bottom-1 left-1 flex size-5 items-center justify-center rounded bg-background/80 text-foreground">
        <Icon className="size-3" />
      </span>
    </>
  );
}

const edited = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/**
 * The original video and its versions, as tiles: each opens the way it was
 * last edited, and the last one copies the open version into a new one.
 */
function VersionShelf({
  state,
  versions,
  current,
}: {
  state: NonNullable<ProjectVersions['state']>;
  versions: ProjectVersions;
  current: string;
}) {
  const fresh = useNewVersion(versions, current);
  return (
    <section
      aria-label="Versions of this video"
      className="flex flex-col gap-2"
    >
      <h3 className="text-muted-foreground text-xs">Versions of this video</h3>
      <ul className="grid grid-cols-2 gap-2">
        {allVersions(state).map(version => (
          <li key={version.project}>
            <VersionTile
              open={version.project === current}
              onOpen={() => versions.onOpen(version.project)}
              version={version}
            />
          </li>
        ))}
        <li>
          <button
            aria-busy={fresh.busy}
            className="flex aspect-video w-full flex-col items-center justify-center gap-1 rounded-md border border-dashed border-input text-muted-foreground text-xs outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => void fresh.create()}
            title="Copy this version into a new one"
            type="button"
          >
            <PlusIcon />
            New version
          </button>
        </li>
      </ul>
      {fresh.error && (
        <p className="text-destructive-foreground text-xs">{fresh.error}</p>
      )}
    </section>
  );
}

function VersionTile({
  version,
  open,
  onOpen,
}: {
  version: ProjectVersion;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <button
      aria-current={open ? 'page' : undefined}
      className="flex w-full flex-col gap-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={open ? undefined : onOpen}
      title={open ? 'Open now' : `Open ${version.title} where you left it`}
      type="button"
    >
      <span
        className={cn(
          'relative block aspect-video w-full overflow-hidden rounded-md border bg-muted',
          open && 'border-primary ring-1 ring-primary',
        )}
      >
        <Preview
          kind={version.poster?.kind ?? 'video'}
          url={version.poster?.src}
        />
      </span>
      <span className="flex min-w-0 items-baseline gap-1 text-xs">
        <span className="truncate font-medium">{version.title}</span>
        {open && <span className="shrink-0 text-muted-foreground">Open</span>}
      </span>
      <time
        className="truncate text-muted-foreground text-xs"
        dateTime={new Date(version.updatedAt).toISOString()}
      >
        {edited.format(version.updatedAt)}
      </time>
    </button>
  );
}
