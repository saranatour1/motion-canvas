import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type {
  MediaFile,
  UploadMedia,
  UploadProgress,
} from '../../project/store';
import { keepPoster } from '../../lib/posters';
import { cn } from '../../lib/utils';
import { reportError } from '../../report';

export interface PendingUpload {
  id: number;
  file: File;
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

/** Text of an error for a file that was uploaded but not placed in the scene. */
export const NOT_PLACED = 'Added to your media, not the scene.';

/**
 * Uploads files and keeps the ones that fail, so each can be tried again.
 *
 * @remarks
 * `onUploaded` gets each stored file and returns `null` when it is done with
 * it, or why it couldn't use it, which keeps the file in the list. A large
 * file tried again carries on from the parts the host already has.
 */
export function useUploads(
  upload: UploadMedia | null,
  onUploaded: (file: MediaFile) => string | null,
) {
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const nextId = useRef(0);
  const latest = useRef(onUploaded);
  useLayoutEffect(() => {
    latest.current = onUploaded;
  });

  const update = (id: number, change: Partial<PendingUpload>) =>
    setPending(list =>
      list.map(entry => (entry.id === id ? { ...entry, ...change } : entry)),
    );

  const run = useCallback(
    async (id: number, file: File) => {
      if (!upload) return;
      try {
        const url = await upload(file, {
          onProgress: progress => update(id, { progress }),
        });
        keepPoster(url, file);
        const error = latest.current({
          url,
          name: file.name,
          type: file.type,
          size: file.size,
        });
        if (error) update(id, { error });
        else setPending(list => list.filter(entry => entry.id !== id));
      } catch (error) {
        reportError('upload', error);
        update(id, {
          error: error instanceof Error ? error.message : 'The upload failed.',
        });
      }
    },
    [upload],
  );

  const sendAll = useCallback(
    (files: File[]) => {
      const added = files.map(file => ({
        id: nextId.current++,
        file,
        error: null,
      }));
      setPending(list => [...list, ...added]);
      for (const entry of added) void run(entry.id, entry.file);
    },
    [run],
  );

  const retry = (ids: number[]) => {
    const again = pending.filter(
      entry => entry.error && ids.includes(entry.id),
    );
    const started = new Set(again.map(entry => entry.id));
    setPending(list =>
      list.map(entry =>
        started.has(entry.id)
          ? { ...entry, error: null, progress: undefined }
          : entry,
      ),
    );
    for (const entry of again) void run(entry.id, entry.file);
  };

  const dismiss = (ids: number[]) =>
    setPending(list => list.filter(entry => !ids.includes(entry.id)));

  return { pending, sendAll, retry, dismiss };
}

const linkButton =
  'shrink-0 text-muted-foreground underline-offset-2 hover:text-foreground hover:underline';

/**
 * The files that are uploading, and the ones that failed until they are tried
 * again or dismissed. With more than one failed, all can be tried at once.
 */
export function UploadList({
  pending,
  onRetry,
  onDismiss,
  className,
}: {
  pending: PendingUpload[];
  onRetry: (ids: number[]) => void;
  onDismiss: (ids: number[]) => void;
  className?: string;
}) {
  if (pending.length === 0) return null;
  const failed = pending.filter(entry => entry.error).map(entry => entry.id);
  return (
    <div className={cn('flex flex-col gap-1 text-xs', className)}>
      {failed.length > 1 && (
        <div className="flex items-center gap-2 border-b pb-1">
          <span className="min-w-0 flex-1 truncate text-destructive-foreground">
            {failed.length} files failed
          </span>
          <button
            className={linkButton}
            onClick={() => onRetry(failed)}
            type="button"
          >
            Retry all
          </button>
          <button
            className={linkButton}
            onClick={() => onDismiss(failed)}
            type="button"
          >
            Dismiss all
          </button>
        </div>
      )}
      <ul aria-live="polite" className="flex flex-col gap-1">
        {pending.map(entry => (
          <li className="flex items-center gap-2" key={entry.id}>
            <span className="min-w-0 flex-1 truncate">{entry.file.name}</span>
            {entry.error ? (
              <>
                <span
                  className="shrink-0 truncate text-destructive-foreground"
                  title={entry.error}
                >
                  {entry.error.startsWith(NOT_PLACED)
                    ? 'Not placed'
                    : 'Not uploaded'}
                </span>
                <button
                  className={linkButton}
                  onClick={() => onRetry([entry.id])}
                  type="button"
                >
                  Retry
                </button>
                <button
                  className={linkButton}
                  onClick={() => onDismiss([entry.id])}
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
    </div>
  );
}
