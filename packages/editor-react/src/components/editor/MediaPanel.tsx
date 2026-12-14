import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type {
  MediaFile,
  UploadMedia,
  UploadProgress,
} from '../../project/store';
import { cn } from '../../lib/utils';
import { reportError } from '../../report';
import { Button } from '../ui/button';
import { ExportIcon, ImageIcon, PlusIcon, SoundIcon, VideoIcon } from './icons';
import { isPlaceable, uploadLabel } from './QuickMedia';

/** The kinds of files the media library takes and can add to a scene. */
const ACCEPT = 'image/*,video/*,audio/*';

/** How many files show before "Show more". */
const PAGE = 24;

interface Pending {
  id: number;
  name: string;
  error: string | null;
  progress?: UploadProgress;
}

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
}: {
  /** The host's files, or `undefined` while they load or without a host list. */
  files: MediaFile[] | undefined;
  upload: UploadMedia | null;
  /** Why files can't be added to the scene, or `true` when they can. */
  canAdd: true | string;
  onAdd: (file: MediaFile) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [recent, setRecent] = useState<MediaFile[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const nextId = useRef(0);

  const shown = useMemo(() => {
    const seen = new Set<string>();
    return [...recent, ...(files ?? [])].filter(file => {
      if (!isPlaceable(file.type) || seen.has(file.url)) return false;
      seen.add(file.url);
      return true;
    });
  }, [recent, files]);
  const [limit, setLimit] = useState(PAGE);

  const send = async (file: File) => {
    if (!upload) return;
    const id = nextId.current++;
    setPending(list => [...list, { id, name: file.name, error: null }]);
    try {
      const url = await upload(file, {
        onProgress: progress =>
          setPending(list =>
            list.map(entry =>
              entry.id === id ? { ...entry, progress } : entry,
            ),
          ),
      });
      setRecent(list => [
        { url, name: file.name, type: file.type, size: file.size },
        ...list,
      ]);
      setPending(list => list.filter(entry => entry.id !== id));
    } catch (error) {
      reportError('upload', error);
      const message =
        error instanceof Error ? error.message : 'The upload failed.';
      setPending(list =>
        list.map(entry =>
          entry.id === id ? { ...entry, error: message } : entry,
        ),
      );
    }
  };

  const sendAll = (list: FileList | null | undefined) => {
    for (const file of Array.from(list ?? [])) {
      if (isPlaceable(file.type)) void send(file);
    }
  };

  if (!upload && shown.length === 0) {
    return (
      <p className="px-2 py-1 text-muted-foreground text-xs">
        Uploading isn’t available here. Add an image or a video from Elements
        and paste its URL in the inspector.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3 px-2 py-2">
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

      {pending.length > 0 && (
        <ul aria-live="polite" className="flex flex-col gap-1 text-xs">
          {pending.map(entry => (
            <li className="flex items-center gap-2" key={entry.id}>
              <span className="min-w-0 flex-1 truncate">{entry.name}</span>
              {entry.error ? (
                <>
                  <span
                    className="shrink-0 text-destructive-foreground"
                    title={entry.error}
                  >
                    Not uploaded
                  </span>
                  <button
                    className="shrink-0 text-muted-foreground underline-offset-2 hover:underline"
                    onClick={() =>
                      setPending(list =>
                        list.filter(other => other.id !== entry.id),
                      )
                    }
                    type="button"
                  >
                    Dismiss
                  </button>
                </>
              ) : (
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {uploadLabel(entry.progress)}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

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
        pending.length === 0 && (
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
}: {
  file: MediaFile;
  canAdd: boolean;
  onAdd: () => void;
}) {
  const video = file.type.startsWith('video/');
  const sound = file.type.startsWith('audio/');
  const name = file.name ?? (video ? 'Video' : sound ? 'Audio' : 'Image');
  const Icon = video ? VideoIcon : sound ? SoundIcon : ImageIcon;

  return (
    <button
      aria-label={`Add ${name} to the scene`}
      className={cn(
        'group/tile flex w-full flex-col gap-1 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
        !canAdd && 'cursor-default',
      )}
      onClick={canAdd ? onAdd : undefined}
      title={canAdd ? `Add ${name} to the scene` : name}
      type="button"
    >
      <span className="relative block aspect-video w-full overflow-hidden rounded-md border bg-muted">
        {sound ? (
          <span className="flex size-full items-center justify-center text-muted-foreground">
            <SoundIcon className="size-6" />
          </span>
        ) : video ? (
          <LazyVideo url={file.url} />
        ) : (
          <img
            alt=""
            className="size-full object-cover"
            decoding="async"
            loading="lazy"
            src={file.url}
          />
        )}
        <span className="absolute bottom-1 left-1 flex size-5 items-center justify-center rounded bg-background/80 text-foreground">
          <Icon className="size-3" />
        </span>
        {canAdd && (
          <span className="absolute inset-0 flex items-center justify-center bg-background/60 opacity-0 transition-opacity group-hover/tile:opacity-100 group-focus-visible/tile:opacity-100">
            <PlusIcon />
          </span>
        )}
      </span>
      <span className="truncate text-xs">{name}</span>
    </button>
  );
}

/**
 * A video tile's first frame, loaded only once the tile scrolls into view,
 * so a long library doesn't fetch every video at once.
 */
function LazyVideo({ url }: { url: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element || seen) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) setSeen(true);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [seen]);
  return (
    <span className="block size-full" ref={ref}>
      {seen && (
        <video
          className="size-full object-cover"
          muted
          playsInline
          preload="metadata"
          src={`${url}#t=0.1`}
        />
      )}
    </span>
  );
}
