import { useId, useState } from 'react';
import type {
  ActivityEntry,
  ActivityHistory,
  AgentCheckpoint,
  AgentCheckpoints,
} from '../../project/store';
import { Button } from '../ui/button';
import { cn, timecode } from '../../lib/utils';
import { DetailsBox, GoBack, laterThan } from './GoBack';

type Status = AgentCheckpoint['status'];

const LOOK: Record<
  Status,
  { label: string; icon: string; tone: string; bar: string }
> = {
  done: {
    label: 'Done',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18zM8 12l3 3 5-6',
    tone: 'text-emerald-600 dark:text-emerald-400',
    bar: 'bg-emerald-500',
  },
  claimed: {
    label: 'Working',
    icon: 'M12 3a9 9 0 109 9',
    tone: 'text-blue-600 dark:text-blue-400',
    bar: 'bg-blue-500',
  },
  failed: {
    label: 'Failed',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18zM12 8v5M12 16v.5',
    tone: 'text-destructive-foreground',
    bar: 'bg-destructive',
  },
  open: {
    label: 'Waiting',
    icon: 'M12 3a9 9 0 110 18 9 9 0 010-18z',
    tone: 'text-muted-foreground',
    bar: 'bg-muted-foreground/24',
  },
};

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? '' : 's'}`;

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

function metaOf(checkpoint: AgentCheckpoint, entries: ActivityEntry[]) {
  const { status, claimedBy, claimedAt, result, scene, from, to } = checkpoint;
  if (status === 'open') {
    return checkpoint.ask
      ? 'Goes to the next agent that works on this project'
      : 'Waiting for an agent';
  }
  if (status === 'failed') return result || 'Failed';
  if (status === 'done') return [claimedBy, result].filter(Boolean).join(' · ');
  const range =
    from === undefined
      ? undefined
      : `${timecode(from)}${to === undefined ? '' : `–${timecode(to)}`}`;
  const last = entries.find(
    entry => entry.by === claimedBy && (claimedAt ?? 0) <= entry.at,
  );
  const step = last
    ? `Last step ${last.via?.tool ?? 'edit'} at ${clock.format(last.at)}`
    : claimedAt !== undefined && `Started at ${clock.format(claimedAt)}`;
  return [scene, range, step].filter(Boolean).join(' · ');
}

function summaryOf(checkpoints: AgentCheckpoint[]) {
  const count = (status: Status) =>
    checkpoints.filter(c => c.status === status).length;
  const agents = new Set(
    checkpoints.filter(c => c.status === 'claimed').map(c => c.claimedBy),
  ).size;
  return [
    `${count('done')} of ${plural(checkpoints.length, 'checkpoint')} done`,
    agents > 0 && `${plural(agents, 'agent')} working`,
    count('failed') > 0 && `${count('failed')} failed`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The jobs agents split into checkpoints, newest first: how far each got,
 * and each checkpoint, ticked off as an agent finishes it. A finished one
 * can take the project back to how it was then, and a failed one can be
 * handed to the next agent again.
 */
export function AgentJobs({
  checkpoints,
  entries,
  history,
}: {
  checkpoints: AgentCheckpoints;
  entries: ActivityEntry[];
  history?: ActivityHistory;
}) {
  const jobs = new Map<string, AgentCheckpoint[]>();
  for (const checkpoint of checkpoints.list ?? []) {
    jobs.set(checkpoint.group, [
      ...(jobs.get(checkpoint.group) ?? []),
      checkpoint,
    ]);
  }
  if (jobs.size === 0 && !checkpoints.ask) return null;
  return (
    <div className="flex flex-col gap-3">
      {checkpoints.ask && <AskBox ask={checkpoints.ask} />}
      {[...jobs].reverse().map(([group, list]) => (
        <section aria-label={group} className="flex flex-col gap-1" key={group}>
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-2.5">
            <h3 className="truncate font-semibold text-sm">{group}</h3>
            <div aria-hidden="true" className="flex gap-0.5">
              {list.map(c => (
                <span
                  className={cn('h-1 flex-1 rounded-full', LOOK[c.status].bar)}
                  key={c.id}
                />
              ))}
            </div>
            <p className="text-muted-foreground text-xs tabular-nums">
              {summaryOf(list)}
            </p>
          </div>
          <ol aria-label="Checkpoints" className="flex flex-col gap-0.5">
            {list.map(checkpoint => (
              <CheckpointRow
                checkpoint={checkpoint}
                entries={entries}
                history={history}
                cancel={checkpoints.cancel}
                key={checkpoint.id}
                retry={checkpoints.retry}
              />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

function AskBox({ ask }: { ask: NonNullable<AgentCheckpoints['ask']> }) {
  const id = useId();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const send = () => {
    if (!text.trim()) return;
    ask(text).then(
      () => {
        setText('');
        setError(null);
      },
      (e: unknown) => setError(messageOf(e)),
    );
  };
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={event => {
        event.preventDefault();
        send();
      }}
    >
      <label className="font-semibold text-sm" htmlFor={id}>
        Ask your agents
      </label>
      <textarea
        className="min-h-16 resize-none rounded-lg border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24"
        id={id}
        onChange={event => setText(event.currentTarget.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();
            send();
          }
        }}
        placeholder="Also make the title red"
        value={text}
      />
      <div className="flex items-center gap-2">
        <p className="flex-1 text-muted-foreground text-xs">
          An agent working on this project picks it up at its next step, without
          waiting to finish what it is on.
        </p>
        <Button size="xs" type="submit">
          Ask
        </Button>
      </div>
      {error && <p className="text-destructive-foreground text-xs">{error}</p>}
    </form>
  );
}

function CheckpointRow({
  checkpoint,
  entries,
  history,
  retry,
  cancel,
}: {
  checkpoint: AgentCheckpoint;
  entries: ActivityEntry[];
  history?: ActivityHistory;
  retry: AgentCheckpoints['retry'];
  cancel: AgentCheckpoints['cancel'];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const look = LOOK[checkpoint.status];
  const meta = metaOf(checkpoint, entries);
  const report = (action: Promise<unknown>) =>
    action.then(
      () => setError(null),
      (e: unknown) => setError(messageOf(e)),
    );
  const content = (
    <>
      <svg
        aria-label={look.label}
        className={cn('mt-0.5 size-4 shrink-0', look.tone)}
        fill="none"
        role="img"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="2"
        viewBox="0 0 24 24"
      >
        <path d={look.icon} />
      </svg>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{checkpoint.name}</span>
        {meta && (
          <span
            className={cn(
              'truncate text-xs',
              checkpoint.status === 'failed'
                ? look.tone
                : 'text-muted-foreground',
            )}
          >
            {meta}
          </span>
        )}
      </span>
    </>
  );
  const row =
    'flex min-w-0 flex-1 items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm';
  const canOpen =
    checkpoint.status === 'done' || checkpoint.status === 'failed';

  return (
    <li>
      <div
        className={cn(
          'flex items-center gap-1',
          checkpoint.status === 'claimed' && 'rounded-md bg-accent',
        )}
      >
        {canOpen ? (
          <button
            aria-expanded={open}
            className={cn(row, 'cursor-pointer hover:bg-accent')}
            onClick={() => setOpen(!open)}
            title={checkpoint.task}
            type="button"
          >
            {content}
          </button>
        ) : (
          <div className={row} title={checkpoint.task}>
            {content}
          </div>
        )}
        {checkpoint.status === 'claimed' && checkpoint.claimedBy && (
          <span className="mr-2 max-w-24 shrink-0 truncate rounded-full bg-blue-500 px-1.5 text-white text-xs leading-5">
            {checkpoint.claimedBy}
          </span>
        )}
        {checkpoint.status === 'failed' && (
          <Button
            className="mr-1.5 shrink-0"
            onClick={() => report(retry(checkpoint.id))}
            size="xs"
            variant="outline"
          >
            Retry
          </Button>
        )}
        {cancel && checkpoint.ask && checkpoint.status === 'open' && (
          <Button
            className="mr-1.5 shrink-0"
            onClick={() => report(cancel(checkpoint.id))}
            size="xs"
            variant="outline"
          >
            Cancel
          </Button>
        )}
      </div>
      {error && (
        <p className="px-2 pb-1 text-destructive-foreground text-xs">{error}</p>
      )}
      {canOpen && open && (
        <DetailsBox>
          <p className="whitespace-pre-wrap">{checkpoint.task}</p>
          {checkpoint.result && (
            <p className="whitespace-pre-wrap text-muted-foreground">
              {checkpoint.result}
            </p>
          )}
          {history &&
            checkpoint.status === 'done' &&
            checkpoint.rev !== undefined && (
              <GoBack
                history={history}
                later={laterThan(entries, checkpoint.rev)}
                rev={checkpoint.rev}
              />
            )}
        </DetailsBox>
      )}
    </li>
  );
}
