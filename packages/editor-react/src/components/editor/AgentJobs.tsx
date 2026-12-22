import type React from 'react';
import { useId, useState } from 'react';
import type {
  ActivityEntry,
  ActivityHistory,
  AgentCheckpoint,
  AgentCheckpoints,
  AgentStep,
} from '../../project/store';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import {
  ACTIVE,
  type AgentColor,
  WINDOW,
  endOf,
  isRunning,
  sinceLabel,
} from './agents';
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

function metaOf(checkpoint: AgentCheckpoint) {
  const { status, claimedBy, result } = checkpoint;
  if (status === 'open') {
    return checkpoint.ask
      ? 'Goes to the next agent that works on this project'
      : 'Waiting for an agent';
  }
  if (status === 'failed') return result || 'Failed';
  return [claimedBy, result].filter(Boolean).join(' · ');
}

function summaryOf(checkpoints: AgentCheckpoint[]) {
  const count = (status: Status) =>
    checkpoints.filter(c => c.status === status).length;
  return [
    `${count('done')} of ${plural(checkpoints.length, 'checkpoint')} done`,
    count('failed') > 0 && `${count('failed')} failed`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What the person sees of the agents' work right now. */
export interface AgentsNow {
  steps: AgentStep[];
  colors: Map<string, AgentColor>;
  now: number;
  focus: string | null;
  onFocus: (agent: string | null) => void;
  /** What a step did, in plain words with the items it touched. */
  describe: (step: AgentStep, done: boolean) => string;
  /** An agent's name, or its job's when it is on one. */
  nameOf: (agent: string) => string;
}

const BAR: Record<AgentStep['kind'], string> = {
  read: 'opacity-40',
  edit: '',
  coordinate: 'ring-1 ring-foreground/40',
};

/** The ten minutes the strips show, ending now while anyone works. */
function clockOf(steps: AgentStep[], now: number) {
  const latest = steps.reduce(
    (end, step) => Math.max(end, endOf(step, now)),
    0,
  );
  const live = steps.some(step => isRunning(step, now));
  const end = live || now - latest < WINDOW ? now : latest;
  return { start: end - WINDOW, end };
}

const isWorking = (own: AgentStep[], now: number, claimed: boolean) =>
  own.length === 0
    ? claimed
    : isRunning(own[0], now) || now - endOf(own[0], now) < ACTIVE;

/**
 * One agent: what it is doing right now in plain words, and a strip of its
 * tool calls over the last ten minutes, faint for reading, solid for edits
 * and outlined for coordinating. Picking it shows only its work below.
 */
function AgentCard({
  title,
  agent,
  own,
  live,
  claimed = false,
  start,
}: {
  title: string;
  agent: string;
  own: AgentStep[];
  live: AgentsNow;
  claimed?: boolean;
  start: number;
}) {
  const { colors, now, focus, onFocus, describe } = live;
  const last = own[0];
  const running = last !== undefined && isRunning(last, now);
  const working = isWorking(own, now, claimed);
  const color = colors.get(agent);
  const pressed = focus === agent;
  return (
    <button
      aria-pressed={pressed}
      className={cn(
        'flex w-full min-w-0 flex-1 cursor-pointer flex-col gap-1.5 rounded-md px-2 py-2 text-left text-sm hover:bg-accent',
        pressed && 'bg-accent',
      )}
      onClick={() => onFocus(pressed ? null : agent)}
      type="button"
    >
      <span className="flex items-center gap-2">
        <span className="relative flex size-2.5 shrink-0">
          {running && (
            <span
              className={cn(
                'absolute inline-flex size-full animate-ping rounded-full opacity-60',
                color?.dot,
              )}
            />
          )}
          <span
            className={cn(
              'relative inline-flex size-2.5 rounded-full',
              color?.dot ?? 'bg-blue-500',
            )}
          />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
        <span className="shrink-0 text-muted-foreground text-xs">
          {working
            ? 'Working'
            : last
              ? sinceLabel(now - endOf(last, now))
              : undefined}
        </span>
      </span>
      {(last || title !== agent) && (
        <span className="flex min-w-0 gap-1 ps-4.5 text-xs">
          {title !== agent && (
            <span className="shrink-0 text-muted-foreground">{agent} ·</span>
          )}
          {last && (
            <span
              className={cn(
                'truncate',
                last.status === 'failed'
                  ? 'text-destructive-foreground'
                  : 'text-foreground/80',
              )}
            >
              {describe(last, !running)}
            </span>
          )}
        </span>
      )}
      {own.length > 0 && (
        <span
          aria-hidden
          className="relative ms-4.5 h-1.5 overflow-hidden rounded-full bg-muted"
        >
          {own.map(step => {
            const from = Math.max(step.at, start);
            const end = endOf(step, now);
            if (end < start) return null;
            return (
              <span
                className={cn(
                  'absolute inset-y-0 min-w-0.5 rounded-full',
                  step.status === 'failed' ? 'bg-destructive' : color?.dot,
                  step.status !== 'failed' && BAR[step.kind],
                  isRunning(step, now) && 'animate-pulse',
                )}
                key={step.id}
                style={{
                  left: `${((from - start) / WINDOW) * 100}%`,
                  width: `${((end - from) / WINDOW) * 100}%`,
                }}
              />
            );
          })}
        </span>
      )}
    </button>
  );
}

/**
 * The agents at work and the jobs they split into checkpoints, newest
 * first. An agent on a checkpoint shows inside it, named after it; other
 * agents show on their own. A finished checkpoint can take the project back
 * to how it was then, and a failed one can be handed out again.
 */
export function AgentJobs({
  checkpoints,
  entries,
  history,
  live,
}: {
  checkpoints?: AgentCheckpoints;
  entries: ActivityEntry[];
  history?: ActivityHistory;
  live: AgentsNow;
}) {
  const { steps, now } = live;
  const list = checkpoints?.list ?? [];
  const jobs = new Map<string, AgentCheckpoint[]>();
  for (const checkpoint of list) {
    jobs.set(checkpoint.group, [
      ...(jobs.get(checkpoint.group) ?? []),
      checkpoint,
    ]);
  }
  const { start } = clockOf(steps, now);
  const ownSteps = (agent: string) =>
    steps.filter(step => step.agent === agent && endOf(step, now) >= start);
  const claimed = new Set(
    list.filter(c => c.status === 'claimed').flatMap(c => c.claimedBy ?? []),
  );
  const others = [
    ...new Set(
      steps
        .filter(step => endOf(step, now) >= start && !claimed.has(step.agent))
        .map(step => step.agent),
    ),
  ];
  const working = [...claimed, ...others].filter(agent =>
    isWorking(ownSteps(agent), now, claimed.has(agent)),
  ).length;
  const shown = jobs.size > 0 || others.length > 0;

  if (!shown && !checkpoints?.ask) return null;
  return (
    <div className="flex flex-col gap-3">
      {checkpoints?.ask && <AskBox ask={checkpoints.ask} />}
      {shown && (
        <h3 className="flex items-center gap-2 px-1 font-semibold text-sm">
          <span
            className={cn(
              'size-2 rounded-full',
              working > 0 ? 'bg-emerald-500' : 'bg-muted-foreground/40',
            )}
          />
          {working > 0
            ? `${plural(working, 'agent')} working`
            : 'No agents working right now'}
        </h3>
      )}
      {[...jobs].reverse().map(([group, items]) => (
        <section aria-label={group} className="flex flex-col gap-1" key={group}>
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-2.5">
            <h4 className="truncate font-semibold text-sm">{group}</h4>
            <div aria-hidden="true" className="flex gap-0.5">
              {items.map(c => (
                <span
                  className={cn(
                    'h-1 flex-1 rounded-full',
                    c.status === 'claimed' && c.claimedBy
                      ? (live.colors.get(c.claimedBy)?.dot ?? LOOK.claimed.bar)
                      : LOOK[c.status].bar,
                  )}
                  key={c.id}
                />
              ))}
            </div>
            <p className="text-muted-foreground text-xs tabular-nums">
              {summaryOf(items)}
            </p>
          </div>
          <ol aria-label="Checkpoints" className="flex flex-col gap-0.5">
            {items.map(checkpoint => (
              <CheckpointRow
                agent={
                  checkpoint.status === 'claimed' && checkpoint.claimedBy ? (
                    <AgentCard
                      agent={checkpoint.claimedBy}
                      claimed
                      live={live}
                      own={ownSteps(checkpoint.claimedBy)}
                      start={start}
                      title={checkpoint.name}
                    />
                  ) : undefined
                }
                cancel={checkpoints?.cancel}
                checkpoint={checkpoint}
                entries={entries}
                history={history}
                key={checkpoint.id}
                retry={checkpoints!.retry}
              />
            ))}
          </ol>
        </section>
      ))}
      {others.length > 0 && (
        <ol aria-label="Agents" className="flex flex-col gap-0.5">
          {others.map(agent => (
            <li key={agent}>
              <AgentCard
                agent={agent}
                live={live}
                own={ownSteps(agent)}
                start={start}
                title={live.nameOf(agent)}
              />
            </li>
          ))}
        </ol>
      )}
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
  agent,
  entries,
  history,
  retry,
  cancel,
}: {
  checkpoint: AgentCheckpoint;
  agent?: React.ReactNode;
  entries: ActivityEntry[];
  history?: ActivityHistory;
  retry: AgentCheckpoints['retry'];
  cancel: AgentCheckpoints['cancel'];
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const look = LOOK[checkpoint.status];
  const meta = metaOf(checkpoint);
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
          checkpoint.status === 'claimed' && 'rounded-md bg-accent/60',
        )}
      >
        {agent ??
          (canOpen ? (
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
          ))}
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
