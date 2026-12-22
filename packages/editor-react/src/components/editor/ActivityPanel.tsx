import { useEffect, useMemo, useState } from 'react';
import type { EditorItem } from '../../items/types';
import {
  type ActivityDiff,
  type ActivityEntry,
  type ActivityHistory,
  type AgentCheckpoints,
  activityKey,
} from '../../project/store';
import { cn } from '../../lib/utils';
import { AgentJobs } from './AgentJobs';
import { DetailsBox, GoBack, laterThan } from './GoBack';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';

/** The filter that shows every change. */
const ALL = '';
/** What the log calls changes made in the editor, without an AI app. */
const BY_HAND = 'In the editor';

const appOf = (entry: ActivityEntry) => entry.via?.app ?? BY_HAND;

const when = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/**
 * The project's activity log: every saved change, newest first, with who
 * made it and, for agents, the AI app and tool they used. It can be
 * filtered by app. A click on a change selects the item it touched and,
 * with `history`, shows what the change did and can take the project back
 * to right after it. Jobs agents split into checkpoints show above it.
 */
export function ActivityPanel({
  entries,
  items,
  selectedId,
  onSelect,
  history,
  checkpoints,
}: {
  /** The changes, newest first, or `undefined` while they load. */
  entries: ActivityEntry[] | undefined;
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  history?: ActivityHistory;
  checkpoints?: AgentCheckpoints;
}) {
  const [app, setApp] = useState(ALL);
  const [open, setOpen] = useState<string | null>(null);
  const apps = useMemo(
    () => [...new Set((entries ?? []).map(appOf))].sort(),
    [entries],
  );
  const names = useMemo(
    () => new Map(items.map(item => [item.id, item.name])),
    [items],
  );
  const shown = (entries ?? []).filter(
    entry => app === ALL || appOf(entry) === app,
  );

  if (entries === undefined) {
    return <p className="p-3 text-muted-foreground text-sm">Loading…</p>;
  }
  const jobs = checkpoints && (
    <AgentJobs checkpoints={checkpoints} entries={entries} history={history} />
  );
  if (entries.length === 0 && !checkpoints?.list?.length) {
    return (
      <div className="flex flex-col gap-2 p-2">
        {jobs}
        <p className="p-1 text-muted-foreground text-sm">
          No changes saved yet. Changes you and your agents make show up here.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-2">
      {jobs}
      {apps.length > 1 && (
        <SegmentedControl
          aria-label="Show changes from"
          className="flex-wrap"
          role="group"
          size="sm"
        >
          {[ALL, ...apps].map(name => {
            const pressed = app === name;
            return (
              <SegmentedControlItem
                aria-pressed={pressed}
                data-pressed={pressed ? '' : undefined}
                key={name}
                onClick={() => setApp(name)}
              >
                {name === ALL ? 'All' : name}
              </SegmentedControlItem>
            );
          })}
        </SegmentedControl>
      )}
      <ol aria-label="Activity" className="flex flex-col gap-1">
        {shown.map(entry => {
          const touched = (entry.items ?? []).filter(id => names.has(id));
          const first = touched[0] ?? null;
          const label =
            entry.checkpoint !== undefined
              ? `Checkpoint "${entry.checkpoint}"`
              : touched.length > 0
                ? touched
                    .slice(0, 3)
                    .map(id => names.get(id))
                    .join(', ') +
                  (touched.length > 3 ? ` and ${touched.length - 3} more` : '')
                : `${entry.items?.length ?? 0} item${entry.items?.length === 1 ? '' : 's'}, since removed`;
          const key = activityKey(entry);
          return (
            <li key={key}>
              <button
                className={cn(
                  'flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
                  first !== null && first === selectedId && 'bg-accent',
                )}
                aria-expanded={history ? open === key : undefined}
                onClick={() => {
                  onSelect(first);
                  setOpen(open === key ? null : key);
                }}
                type="button"
              >
                <span className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1 truncate font-medium">
                    {entry.by === 'editor' ? 'You' : entry.by}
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
              </button>
              {history && open === key && (
                <ChangeDetails
                  entry={entry}
                  history={history}
                  later={laterThan(entries, entry.rev)}
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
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
