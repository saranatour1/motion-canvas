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
import {
  AgentLanes,
  YOU,
  isRunning,
  laneColors,
  stepWords,
  useNow,
} from './AgentLanes';
import { DetailsBox, GoBack, laterThan } from './GoBack';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';

const PAGE = 80;

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

const clock = new Intl.DateTimeFormat(undefined, { timeStyle: 'medium' });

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

/**
 * The project's activity, live: the jobs agents split into checkpoints, a
 * lane per agent showing who is doing what right now, and every tool call
 * and saved change, newest first. Each tool call is one evlog wide event;
 * a click shows it, what it changed, and can take the project back to
 * right after it.
 */
export function ActivityPanel({
  entries,
  steps = [],
  items,
  selectedId,
  onSelect,
  history,
  checkpoints,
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
}) {
  const [focus, setFocus] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const now = useNow(steps.length > 0);
  const colors = useMemo(() => laneColors(steps), [steps]);
  const rows = useMemo(() => rowsOf(entries ?? [], steps), [entries, steps]);
  const agents = useMemo(
    () => [...new Set(rows.map(row => row.agent))],
    [rows],
  );
  const byName = useMemo(() => {
    const map = new Map<string, EditorItem>();
    for (const item of items) {
      map.set(item.id, item);
      map.set(item.name, item);
    }
    return map;
  }, [items]);

  if (entries === undefined) {
    return <p className="p-3 text-muted-foreground text-sm">Loading…</p>;
  }
  const jobs = checkpoints && (
    <AgentJobs checkpoints={checkpoints} entries={entries} history={history} />
  );
  if (rows.length === 0) {
    return (
      <div className="flex flex-col gap-2 p-2">
        {jobs}
        <p className="p-1 text-muted-foreground text-sm">
          Nothing yet. What you and your agents do shows up here as it happens.
        </p>
      </div>
    );
  }
  const visible = rows.filter(row => focus === null || row.agent === focus);

  return (
    <div className="flex flex-col gap-2 p-2">
      {jobs}
      <AgentLanes
        colors={colors}
        focus={focus}
        now={now}
        onFocus={setFocus}
        steps={steps}
      />
      {agents.length > 1 && (
        <SegmentedControl
          aria-label="Show"
          className="flex-wrap"
          role="group"
          size="sm"
        >
          {[null, ...agents].map(agent => {
            const pressed = focus === agent;
            return (
              <SegmentedControlItem
                aria-pressed={pressed}
                data-pressed={pressed ? '' : undefined}
                key={agent ?? ''}
                onClick={() => setFocus(agent)}
              >
                {agent ?? 'All'}
              </SegmentedControlItem>
            );
          })}
        </SegmentedControl>
      )}
      <ol aria-label="Activity" className="flex flex-col gap-0.5">
        {visible.slice(0, shown).map(row => {
          const touched = (
            row.type === 'step' ? row.step.items : row.entry.items
          )
            ?.map(ref => byName.get(ref))
            .filter(item => item !== undefined);
          const first = touched?.[0]?.id ?? null;
          const expanded = open === row.key;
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
                    colors.get(row.agent) ?? 'bg-muted-foreground/60',
                    row.type === 'step' &&
                      isRunning(row.step, now) &&
                      'animate-pulse',
                  )}
                />
                {row.type === 'step' ? (
                  <StepSummary
                    now={now}
                    step={row.step}
                    touched={touched?.map(item => item.name)}
                  />
                ) : (
                  <ChangeSummary
                    entry={row.entry}
                    touched={touched?.map(item => item.name)}
                  />
                )}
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
    </div>
  );
}

const listed = (names: string[] | undefined) =>
  names?.length
    ? names.slice(0, 3).join(', ') +
      (names.length > 3 ? ` and ${names.length - 3} more` : '')
    : undefined;

function StepSummary({
  step,
  touched,
  now,
}: {
  step: AgentStep;
  touched: string[] | undefined;
  now: number;
}) {
  const running = isRunning(step, now);
  const meta = [
    step.tool,
    running
      ? 'running'
      : step.status === 'running'
        ? 'no answer'
        : step.durationMs !== undefined && duration(step.durationMs),
    clock.format(step.at),
  ].filter(Boolean);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate">
          <span className="font-medium">{step.agent}</span>{' '}
          <span
            className={cn(
              step.status === 'failed' && 'text-destructive-foreground',
            )}
          >
            {stepWords(step)}
            {running && '…'}
          </span>
        </span>
      </span>
      {(listed(touched) ?? step.scene) && (
        <span className="truncate text-xs">
          {listed(touched) ?? step.scene}
        </span>
      )}
      {step.status === 'failed' && step.message && (
        <span className="line-clamp-2 text-destructive-foreground text-xs">
          {step.message}
        </span>
      )}
      <span className="truncate text-muted-foreground text-xs">
        {meta.join(' · ')}
      </span>
    </span>
  );
}

function ChangeSummary({
  entry,
  touched,
}: {
  entry: ActivityEntry;
  touched: string[] | undefined;
}) {
  const label =
    entry.checkpoint !== undefined
      ? `Checkpoint "${entry.checkpoint}"`
      : (listed(touched) ??
        `${entry.items?.length ?? 0} item${entry.items?.length === 1 ? '' : 's'}, since removed`);
  return (
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 truncate font-medium">
          {agentOf(entry)}
        </span>
        <time
          className="shrink-0 text-muted-foreground text-xs"
          dateTime={new Date(entry.at).toISOString()}
        >
          {when.format(entry.at)}
        </time>
      </span>
      {entry.via && (
        <span className="truncate text-muted-foreground text-xs">
          {entry.via.app} · {entry.via.tool}
        </span>
      )}
      <span className="truncate text-xs">{label}</span>
    </span>
  );
}

/** A tool call's wide event, and what it changed when it changed anything. */
function StepDetails({
  step,
  entries,
  history,
}: {
  step: AgentStep;
  entries: ActivityEntry[];
  history?: ActivityHistory;
}) {
  const fields = fieldsOf(step.data);
  return (
    <>
      {history && step.rev !== undefined && step.kind === 'edit' && (
        <ChangeDetails
          entry={{ rev: step.rev, by: step.agent, at: step.at }}
          history={history}
          later={laterThan(entries, step.rev)}
        />
      )}
      {fields.length > 0 && (
        <DetailsBox>
          <dl
            aria-label="Wide event"
            className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 font-mono text-[11px]"
          >
            {fields.map(([key, value]) => (
              <div className="contents" key={key}>
                <dt className="text-muted-foreground">{key}</dt>
                <dd className="break-all">{value}</dd>
              </div>
            ))}
          </dl>
        </DetailsBox>
      )}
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
