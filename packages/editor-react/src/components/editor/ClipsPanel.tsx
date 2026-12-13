import { useState } from 'react';
import { cn } from '../../lib/utils';
import type {
  ClipStatus,
  ClipSuggestion,
  ProjectClips,
} from '../../project/store';
import { Button } from '../ui/button';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const STATUS_LABEL: Record<ClipStatus, string> = {
  pending: 'Waiting',
  approved: 'Approved',
  rejected: 'Rejected',
};

const STATUSES: ClipStatus[] = ['pending', 'approved', 'rejected'];

/** A canvas size in words, such as "Vertical 1080×1920". */
function sizeLabel({ width, height }: { width: number; height: number }) {
  const shape =
    width > height
      ? 'Landscape'
      : width === height
        ? 'Square'
        : height / width > 1.5
          ? 'Vertical'
          : 'Portrait';
  return `${shape} ${width}×${height}`;
}

/**
 * The clips agents suggested from this project, such as hooks, highlights or
 * a vertical teaser, each a project of its own: open one to watch or edit
 * it, approve it, or reject it with a note for the agent's next round. In a
 * clip, it shows the clip's own suggestion and leads back to its project.
 */
export function ClipsPanel({ clips }: { clips: ProjectClips }) {
  const [filter, setFilter] = useState<ClipStatus>('pending');
  const { state } = clips;

  if (state === undefined) {
    return <p className="p-3 text-muted-foreground text-sm">Loading…</p>;
  }
  if (state === null) {
    return (
      <p className="p-3 text-muted-foreground text-sm">
        Save the project first, then ask your AI app to suggest clips from it.
      </p>
    );
  }

  if (state.clip) {
    return (
      <div className="flex flex-col gap-2 p-2">
        {state.parent && (
          <Button
            className="self-start"
            onClick={() => clips.onOpen(state.parent!.name)}
            size="xs"
            variant="ghost"
          >
            ← Back to {state.parent.name}
          </Button>
        )}
        <ClipCard clip={state.clip} clips={clips} current />
      </div>
    );
  }

  if (state.clips.length === 0) {
    return (
      <div className="flex flex-col gap-2 p-3 text-muted-foreground text-sm">
        <p>No clips suggested yet.</p>
        <p>
          Ask your AI app for a few, for example: “Suggest three short hooks and
          a vertical teaser from this video.” Each one shows up here as its own
          project for you to approve, reject or edit.
        </p>
      </div>
    );
  }

  const counts = Object.fromEntries(
    STATUSES.map(status => [
      status,
      state.clips.filter(clip => clip.status === status).length,
    ]),
  ) as Record<ClipStatus, number>;
  const shown = state.clips.filter(clip => clip.status === filter);

  return (
    <div className="flex flex-col gap-2 p-2">
      <SegmentedControl
        aria-label="Show clips"
        className="flex-wrap"
        role="group"
        size="sm"
      >
        {STATUSES.map(status => {
          const pressed = filter === status;
          return (
            <SegmentedControlItem
              aria-pressed={pressed}
              data-pressed={pressed ? '' : undefined}
              key={status}
              onClick={() => setFilter(status)}
            >
              {STATUS_LABEL[status]} ({counts[status]})
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
      {shown.length === 0 ? (
        <p className="p-1 text-muted-foreground text-sm">
          {filter === 'pending'
            ? 'Nothing waiting for you.'
            : `No ${STATUS_LABEL[filter].toLowerCase()} clips.`}
        </p>
      ) : (
        <ul aria-label="Clips" className="flex flex-col gap-2">
          {shown.map(clip => (
            <li key={clip.project}>
              <ClipCard clip={clip} clips={clips} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** One suggested clip: what the agent pitched, and what to do with it. */
function ClipCard({
  clip,
  clips,
  current = false,
}: {
  clip: ClipSuggestion;
  clips: ProjectClips;
  /** True when this clip is the project that's open. */
  current?: boolean;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await work();
      setRejecting(false);
      setFeedback('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };
  const review = (status: ClipStatus, note?: string) =>
    run(() => clips.onReview(clip.project, status, note));

  return (
    <article
      aria-label={clip.title}
      className={cn(
        'flex flex-col gap-1.5 rounded-lg border p-2.5 text-sm',
        clip.status === 'approved' && 'border-primary/40',
        clip.status === 'rejected' && 'opacity-80',
      )}
    >
      <header className="flex items-start gap-2">
        <h3 className="min-w-0 flex-1 font-medium leading-snug">
          {clip.title}
        </h3>
        <span
          className={cn(
            'shrink-0 rounded-md px-1.5 py-0.5 text-xs',
            clip.status === 'pending' && 'bg-accent text-foreground',
            clip.status === 'approved' && 'bg-primary/12 text-foreground',
            clip.status === 'rejected' && 'bg-destructive/10 text-foreground',
          )}
        >
          {STATUS_LABEL[clip.status]}
        </span>
      </header>
      {(clip.kind || clip.size) && (
        <p className="flex flex-wrap gap-1 text-muted-foreground text-xs">
          {clip.kind && (
            <span className="rounded-md border px-1.5 py-0.5 capitalize">
              {clip.kind}
            </span>
          )}
          {clip.size && (
            <span className="rounded-md border px-1.5 py-0.5">
              {sizeLabel(clip.size)}
            </span>
          )}
        </p>
      )}
      <p className="whitespace-pre-line text-foreground/90">{clip.pitch}</p>
      <p className="text-muted-foreground text-xs">
        {clip.by}
        {clip.via ? ` · ${clip.via.app}` : ''} ·{' '}
        <time dateTime={new Date(clip.at).toISOString()}>
          {when.format(clip.at)}
        </time>
      </p>
      {clip.feedback && (
        <p className="rounded-md bg-accent px-2 py-1 text-xs">
          You said: {clip.feedback}
        </p>
      )}

      {rejecting ? (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={event => {
            event.preventDefault();
            void review('rejected', feedback.trim() || undefined);
          }}
        >
          <textarea
            aria-label="What should be different"
            autoFocus
            className="w-full resize-none rounded-md border bg-transparent px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onChange={event => setFeedback(event.currentTarget.value)}
            onKeyDown={event => event.stopPropagation()}
            placeholder="What should be different? The agent reads this next round. (Optional)"
            rows={3}
            value={feedback}
          />
          <div className="flex gap-1.5">
            <Button size="xs" type="submit" variant="destructive-outline">
              Reject
            </Button>
            <Button
              onClick={() => setRejecting(false)}
              size="xs"
              type="button"
              variant="ghost"
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {!current && (
            <Button
              onClick={() => clips.onOpen(clip.project)}
              size="xs"
              variant="outline"
            >
              Open
            </Button>
          )}
          {clip.status !== 'approved' && (
            <Button onClick={() => void review('approved')} size="xs">
              Approve
            </Button>
          )}
          {clip.status !== 'rejected' && (
            <Button
              onClick={() => setRejecting(true)}
              size="xs"
              variant="ghost"
            >
              Reject
            </Button>
          )}
          {clip.status !== 'pending' && (
            <Button
              onClick={() => void review('pending')}
              size="xs"
              variant="ghost"
            >
              Undo
            </Button>
          )}
          {clip.status === 'rejected' && !current && (
            // Deleting can't be undone, so it takes a second click.
            <Button
              onBlur={() => setDeleting(false)}
              onClick={() =>
                deleting
                  ? void run(() => clips.onDelete(clip.project))
                  : setDeleting(true)
              }
              size="xs"
              variant={deleting ? 'destructive-outline' : 'ghost'}
            >
              {deleting ? 'Delete for good' : 'Delete'}
            </Button>
          )}
        </div>
      )}
      {error && <p className="text-destructive text-xs">{error}</p>}
    </article>
  );
}
