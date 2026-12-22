import type React from 'react';
import { useEffect, useMemo, useState } from 'react';
import type { EditorItem } from '../../items/types';
import {
  type ActivityDiff,
  type ActivityEntry,
  type ActivityHistory,
  type AgentCheckpoints,
  type AgentStep,
  activityKey,
} from '../../project/store';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { AgentJobs } from './AgentJobs';
import { VideoIssues } from './VideoIssues';
import type { TaskBoard } from '../../project/board';
import {
  YOU,
  agentColors,
  isRunning,
  itemFinder,
  jobsOf,
  stepWords,
  useNow,
} from './agents';
import { DetailsBox, GoBack, laterThan } from './GoBack';

const PAGE = 80;

const clock = new Intl.DateTimeFormat(undefined, {
  hour: 'numeric',
  minute: '2-digit',
});

const day = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

type Row =
  | { type: 'step'; key: string; at: number; agent: string; step: AgentStep }
  | {
      type: 'change';
      key: string;
      at: number;
      agent: string;
      entry: ActivityEntry;
    };

const agentOf = (entry: ActivityEntry) =>
  entry.by === 'editor' ? YOU : entry.by;

function rowsOf(entries: ActivityEntry[], steps: AgentStep[]): Row[] {
  const logged = new Set(steps.flatMap(step => step.rev ?? []));
  return [
    ...steps.map(step => ({
      type: 'step' as const,
      key: `step:${step.id}`,
      at: step.at,
      agent: step.agent,
      step,
    })),
    ...entries
      .filter(entry => entry.checkpoint !== undefined || !logged.has(entry.rev))
      .map(entry => ({
        type: 'change' as const,
        key: activityKey(entry),
        at: entry.at,
        agent: agentOf(entry),
        entry,
      })),
  ].sort((a, b) => b.at - a.at);
}

const duration = (ms: number) =>
  ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;

const HIDDEN = new Set([
  'timestamp',
  'service',
  'environment',
  'user',
  'durationMs',
  'step.kind',
  'step.agent',
  'error.stack',
]);

function fieldsOf(data: string | undefined) {
  if (!data) return [];
  let event: unknown;
  try {
    event = JSON.parse(data);
  } catch {
    return [];
  }
  const fields: [string, string][] = [];
  const walk = (value: unknown, path: string) => {
    if (HIDDEN.has(path)) return;
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
      for (const [key, inner] of Object.entries(value)) {
        walk(inner, path ? `${path}.${key}` : key);
      }
    } else if (value !== undefined) {
      fields.push([
        path,
        typeof value === 'string' ? value : JSON.stringify(value),
      ]);
    }
  };
  walk(event, '');
  return fields;
}

const listed = (names: string[]) =>
  names.length
    ? names.slice(0, 3).join(', ') +
      (names.length > 3 ? ` and ${names.length - 3} more` : '')
    : undefined;

/** The board, with the open video and how to open the board at an issue. */
export interface VideoBoard {
  board: TaskBoard;
  video: string;
  onOpen: (issue?: string) => void;
}

/**
 * The project's activity, live: your agents and what each is doing right
 * now, the jobs they split into checkpoints, and everything that happened,
 * newest first, in plain words. Each agent's tool call is one evlog wide
 * event: a click shows what it changed, can take the project back to right
 * after it, and keeps the technical details one more click away.
 */
export function ActivityPanel({
  entries,
  steps = [],
  items,
  selectedId,
  onSelect,
  history,
  checkpoints,
  board,
}: {
  /** The changes, newest first, or `undefined` while they load. */
  entries: ActivityEntry[] | undefined;
  /** Agents' tool calls, newest first. */
  steps?: AgentStep[];
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  history?: ActivityHistory;
  checkpoints?: AgentCheckpoints;
  board?: VideoBoard;
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const now = useNow(steps.length > 0);
  const colors = useMemo(() => agentColors(steps), [steps]);
  const rows = useMemo(() => rowsOf(entries ?? [], steps), [entries, steps]);
  const find = useMemo(() => itemFinder(items), [items]);
  const names = useMemo(() => {
    const map = new Map<string, string>();
    for (const [agent, job] of jobsOf(checkpoints?.list)) {
      map.set(agent, job.name);
    }
    return map;
  }, [checkpoints?.list]);

  const nameOf = (agent: string) => names.get(agent) ?? agent;
  const describe = (step: AgentStep, done: boolean) => {
    const touched = listed(
      (step.items ?? []).flatMap(ref => find(ref)?.name ?? []),
    );
    return `${stepWords(step, done)}${touched ? ` ${touched}` : ''}${done ? '' : '…'}`;
  };

  if (entries === undefined) {
    return <p className="p-3 text-muted-foreground text-sm">Loading…</p>;
  }
  const issues = board && (
    <VideoIssues
      board={board.board}
      onOpenBoard={board.onOpen}
      video={board.video}
    />
  );
  const agents = (checkpoints || steps.length > 0) && (
    <AgentJobs
      checkpoints={checkpoints}
      entries={entries}
      history={history}
      live={{
        steps,
        colors,
        now,
        focus,
        onFocus: setFocus,
        describe,
        nameOf,
      }}
    />
  );
  if (rows.length === 0) {
    return (
      <div className="flex flex-col gap-2 p-2">
        {issues}
        {agents}
        <p className="p-1 text-muted-foreground text-sm">
          Nothing yet. What you and your agents do shows up here as it happens.
        </p>
      </div>
    );
  }
  const visible = rows.filter(row => focus === null || row.agent === focus);

  return (
    <div className="flex flex-col gap-3 p-2">
      {issues}
      {agents}
      <section aria-label="History" className="flex flex-col gap-1">
        <h3 className="flex items-baseline gap-2 px-1 font-semibold text-sm">
          <span className="flex-1">
            {focus === null ? 'History' : `History of ${nameOf(focus)}`}
          </span>
          {focus !== null && (
            <Button onClick={() => setFocus(null)} size="xs" variant="ghost">
              Show all
            </Button>
          )}
        </h3>
        <ol aria-label="Activity" className="flex flex-col gap-0.5">
          {visible.slice(0, shown).map(row => {
            const touched = (
              (row.type === 'step' ? row.step.items : row.entry.items) ?? []
            ).flatMap(ref => find(ref) ?? []);
            const first = touched[0]?.id ?? null;
            const expanded = open === row.key;
            const running = row.type === 'step' && isRunning(row.step, now);
            const what =
              row.type === 'step'
                ? describe(row.step, !running)
                : row.entry.checkpoint !== undefined
                  ? `Marked checkpoint "${row.entry.checkpoint}"`
                  : touched.length
                    ? 'Changed'
                    : `Changed ${row.entry.items?.length ?? 0} item${row.entry.items?.length === 1 ? '' : 's'}, since removed`;
            const failed = row.type === 'step' && row.step.status === 'failed';
            return (
              <li key={row.key}>
                <button
                  aria-expanded={expanded}
                  className={cn(
                    'flex w-full cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
                    first !== null && first === selectedId && 'bg-accent',
                  )}
                  onClick={() => {
                    onSelect(first);
                    setOpen(expanded ? null : row.key);
                  }}
                  type="button"
                >
                  <span
                    className={cn(
                      'mt-1.5 size-2 shrink-0 rounded-full',
                      colors.get(row.agent)?.dot ?? 'bg-muted-foreground/60',
                      running && 'animate-pulse',
                    )}
                  />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate">
                      <span
                        className={cn(failed && 'text-destructive-foreground')}
                      >
                        {what}
                      </span>
                      {row.type === 'change' && touched.length > 0 && (
                        <span> {listed(touched.map(item => item.name))}</span>
                      )}
                    </span>
                    {failed && row.step.message && (
                      <span className="line-clamp-2 text-destructive-foreground text-xs">
                        {row.step.message}
                      </span>
                    )}
                    <span className="truncate text-muted-foreground text-xs">
                      {nameOf(row.agent)} ·{' '}
                      {(now - row.at < 12 * 60 * 60 * 1000
                        ? clock
                        : day
                      ).format(row.at)}
                    </span>
                  </span>
                </button>
                {expanded &&
                  (row.type === 'step' ? (
                    <StepDetails
                      entries={entries}
                      history={history}
                      step={row.step}
                    />
                  ) : (
                    history && (
                      <ChangeDetails
                        entry={row.entry}
                        history={history}
                        later={laterThan(entries, row.entry.rev)}
                      />
                    )
                  ))}
              </li>
            );
          })}
        </ol>
        {visible.length > shown && (
          <Button
            className="self-center"
            onClick={() => setShown(shown + PAGE)}
            size="xs"
            variant="outline"
          >
            Show more
          </Button>
        )}
      </section>
    </div>
  );
}

/**
 * What a tool call changed, and behind one more click its tool, how long it
 * took and its whole wide event.
 */
function StepDetails({
  step,
  entries,
  history,
}: {
  step: AgentStep;
  entries: ActivityEntry[];
  history?: ActivityHistory;
}) {
  const [loaded, setLoaded] = useState<string | null>(null);
  const fields = fieldsOf(step.data ?? loaded ?? undefined);
  const load = (event: React.SyntheticEvent<HTMLDetailsElement>) => {
    if (!event.currentTarget.open || step.data !== undefined || loaded) return;
    void step.details?.().then(setLoaded);
  };
  return (
    <>
      {history && step.rev !== undefined && step.kind === 'edit' && (
        <ChangeDetails
          entry={{ rev: step.rev, by: step.agent, at: step.at }}
          history={history}
          later={laterThan(entries, step.rev)}
        />
      )}
      <DetailsBox>
        <details onToggle={load}>
          <summary className="cursor-pointer text-muted-foreground">
            Technical details
          </summary>
          <dl
            aria-label="Wide event"
            className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono text-[11px]"
          >
            <dt className="text-muted-foreground">tool</dt>
            <dd className="break-all">{step.tool}</dd>
            {step.durationMs !== undefined && (
              <>
                <dt className="text-muted-foreground">took</dt>
                <dd>{duration(step.durationMs)}</dd>
              </>
            )}
            {fields.map(([key, value]) => (
              <div className="contents" key={key}>
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="break-all">{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      </DetailsBox>
    </>
  );
}

const CHANGE_LABEL = { added: 'Added', removed: 'Removed', changed: 'Changed' };

/** A field as the person knows it: `values.text` reads as "text". */
const fieldLabel = (field: string) => field.replace(/^values\./, '');

/** What one change did, and a button to go back to right after it. */
function ChangeDetails({
  entry,
  history,
  later,
}: {
  entry: ActivityEntry;
  history: ActivityHistory;
  /** How many changes came after it, which going back undoes. */
  later: number;
}) {
  const [diff, setDiff] = useState<ActivityDiff | null | undefined>();
  useEffect(() => {
    if (entry.checkpoint !== undefined) return;
    let live = true;
    history.diff(entry.rev).then(
      result => live && setDiff(result),
      () => live && setDiff(null),
    );
    return () => {
      live = false;
    };
  }, [history, entry.rev, entry.checkpoint]);

  return (
    <DetailsBox>
      {entry.checkpoint === undefined &&
        (diff === undefined ? (
          <p className="text-muted-foreground">Loading the change…</p>
        ) : diff === null || !diff.kept ? (
          <p className="text-muted-foreground">
            This change was too large to keep in detail.
          </p>
        ) : diff.items.length === 0 ? (
          <p className="text-muted-foreground">Nothing visible changed.</p>
        ) : (
          <ul aria-label="What changed" className="flex flex-col gap-1">
            {diff.items.map(item => (
              <li key={item.id}>
                <span className="font-medium">
                  {CHANGE_LABEL[item.change]} {item.name}
                </span>
                {item.fields.length > 0 && (
                  <span className="text-muted-foreground">
                    : {item.fields.map(fieldLabel).join(', ')}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ))}
      <GoBack history={history} later={later} rev={entry.rev} />
    </DetailsBox>
  );
}
