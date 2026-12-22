import type React from 'react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type {
  MediaFile,
  UploadMedia,
  UploadProgress,
} from '../../project/store';
import { isTyping } from '../../lib/utils';
import { reportError } from '../../report';
import { Button } from '../ui/button';
import { UploadIcon } from './icons';

/** Whether a file is an image, a video or a sound, which can be placed in a scene. */
export const isPlaceable = (type: string) =>
  /^(image|video|audio)\//.test(type);

interface Pending {
  id: number;
  name: string;
  error: string | null;
  progress?: UploadProgress;
}

const percent = new Intl.NumberFormat(undefined, { style: 'percent' });

/** What an upload in a list is doing, such as "Uploading 40%". */
export function uploadLabel(progress: UploadProgress | undefined) {
  if (!progress) return 'Uploading…';
  if (progress.stage === 'finishing') return 'Finishing…';
  const verb = progress.stage === 'preparing' ? 'Preparing' : 'Uploading';
  return `${verb} ${percent.format(Math.floor(progress.done * 100) / 100)}`;
}

const pastedTime = new Intl.DateTimeFormat(undefined, {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/**
 * Names a pasted file. A copied screenshot or picture is usually just
 * `image.png`, which says nothing in the media library.
 */
function namePasted(file: File) {
  if (!/^image\.\w+$/.test(file.name)) return file;
  const extension = file.name.split('.').pop();
  return new File(
    [file],
    `Pasted ${pastedTime.format(new Date())}.${extension}`,
    { type: file.type, lastModified: file.lastModified },
  );
}

/**
 * Adds images, videos and sound to the scene the quick way: pasted with Ctrl+V
 * (Cmd+V on a Mac), or dropped anywhere on the editor. Each file is uploaded
 * to the media library, then placed in the current scene.
 *
 * @remarks
 * A paste into a text field stays the field's own. A drop that a part of the
 * editor already took, such as the media library's own drop zone, is left to
 * it. When files can't be placed, they are still uploaded to the library.
 */
export function useQuickMedia({
  upload,
  canAdd,
  onAdd,
}: {
  upload: UploadMedia | null;
  /** Why files can't be placed, or `true` when they can. */
  canAdd: true | string;
  onAdd: (file: MediaFile) => void;
}) {
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const nextId = useRef(0);
  const latest = useRef({ canAdd, onAdd });
  useLayoutEffect(() => {
    latest.current = { canAdd, onAdd };
  });

  const send = useCallback(
    async (file: File) => {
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
        const { canAdd: placeable, onAdd: place } = latest.current;
        if (placeable === true) {
          place({ url, name: file.name, type: file.type, size: file.size });
          setPending(list => list.filter(entry => entry.id !== id));
        } else {
          setPending(list =>
            list.map(entry =>
              entry.id === id
                ? {
                    ...entry,
                    error: `Added to your media, not the scene. ${placeable}`,
                  }
                : entry,
            ),
          );
        }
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
    },
    [upload],
  );

  const sendAll = useCallback(
    (files: File[]) => {
      for (const file of files) if (isPlaceable(file.type)) void send(file);
    },
    [send],
  );

  useEffect(() => {
    if (!upload) return;
    const handlePaste = (event: ClipboardEvent) => {
      if (isTyping(event.target)) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(file =>
        isPlaceable(file.type),
      );
      if (files.length === 0) return;
      event.preventDefault();
      sendAll(files.map(namePasted));
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [upload, sendAll]);

  const carriesFiles = (event: React.DragEvent) =>
    event.dataTransfer.types.includes('Files');

  /** Handlers for the element that takes drops, the whole editor. */
  const dropTarget = upload
    ? {
        onDragOver: (event: React.DragEvent) => {
          if (!carriesFiles(event)) return;
          // Another drop zone inside took it.
          if (event.defaultPrevented) {
            setDragging(false);
            return;
          }
          event.preventDefault();
          event.dataTransfer.dropEffect = 'copy';
          setDragging(true);
        },
        onDragLeave: (event: React.DragEvent) => {
          const next = event.relatedTarget as Node | null;
          if (!next || !event.currentTarget.contains(next)) setDragging(false);
        },
        onDrop: (event: React.DragEvent) => {
          setDragging(false);
          if (event.defaultPrevented || !carriesFiles(event)) return;
          event.preventDefault();
          sendAll(Array.from(event.dataTransfer.files));
        },
      }
    : {};

  const dismiss = (id: number) =>
    setPending(list => list.filter(entry => entry.id !== id));

  return {
    dragging,
    pending,
    dropTarget,
    dismiss,
    sendAll: upload ? sendAll : null,
  };
}

/** Shown on the canvas while the scene has nothing in it. */
export function EmptySceneHint({
  onUpload,
  onAddElement,
  onUseAgent,
}: {
  /** Adds the picked files, or `null` when nothing can be uploaded. */
  onUpload: ((files: File[]) => void) | null;
  onAddElement: () => void;
  onUseAgent?: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
      <div className="pointer-events-auto flex flex-col items-center gap-3 rounded-xl border bg-background/90 px-8 py-6 text-center shadow-lg backdrop-blur">
        <p className="font-medium text-sm">
          {onUpload
            ? 'Start with a file or an element'
            : 'Start with an element'}
        </p>
        <div className="flex gap-2">
          {onUpload && (
            <>
              <Button onClick={() => input.current?.click()} size="sm">
                <UploadIcon />
                Upload
              </Button>
              <input
                accept="image/*,video/*,audio/*"
                className="hidden"
                multiple
                onChange={event => {
                  onUpload(Array.from(event.currentTarget.files ?? []));
                  event.currentTarget.value = '';
                }}
                ref={input}
                type="file"
              />
            </>
          )}
          <Button onClick={onAddElement} size="sm" variant="outline">
            Add an element
          </Button>
          {onUseAgent && (
            <Button onClick={onUseAgent} size="sm" variant="outline">
              Build it with an agent
            </Button>
          )}
        </div>
        {onUpload && (
          <p className="text-muted-foreground text-xs">
            Or drop images, videos and sound anywhere
          </p>
        )}
      </div>
    </div>
  );
}

/** Shown over the editor while files are dragged over it. */
export function QuickMediaDropHint({ canAdd }: { canAdd: true | string }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-50 flex items-center justify-center bg-background/70 p-6">
      <div className="flex flex-col items-center gap-2 rounded-xl border-2 border-ring border-dashed bg-background px-8 py-6 text-center shadow-lg">
        <UploadIcon className="size-6" />
        <p className="font-medium text-sm">
          {canAdd === true
            ? 'Drop to add to the scene'
            : 'Drop to add to your media'}
        </p>
        <p className="text-muted-foreground text-xs">
          Images, videos and sound
        </p>
      </div>
    </div>
  );
}

/** The quick adds that are uploading, or that failed until dismissed. */
export function QuickMediaStatus({
  pending,
  onDismiss,
}: {
  pending: Pending[];
  onDismiss: (id: number) => void;
}) {
  if (pending.length === 0) return null;
  return (
    <ul
      aria-live="polite"
      className="absolute bottom-4 left-1/2 z-50 flex w-80 max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col gap-1 rounded-lg border bg-popover p-2 text-popover-foreground text-xs shadow-lg"
    >
      {pending.map(entry => (
        <li className="flex items-center gap-2" key={entry.id}>
          <span className="min-w-0 flex-1 truncate">{entry.name}</span>
          {entry.error ? (
            <>
              <span
                className="shrink-0 truncate text-destructive-foreground"
                title={entry.error}
              >
                {entry.error.startsWith('Added to your media')
                  ? 'Not placed'
                  : 'Not uploaded'}
              </span>
              <button
                className="shrink-0 text-muted-foreground underline-offset-2 hover:underline"
                onClick={() => onDismiss(entry.id)}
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
  );
}
