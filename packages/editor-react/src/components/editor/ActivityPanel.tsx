import {useEffect, useMemo, useState} from 'react';
import type {EditorItem} from '../../items/types';
import {
  type ActivityDiff,
  type ActivityEntry,
  type ActivityHistory,
  activityKey,
} from '../../project/store';
import {Button} from '../ui/button';
import {cn} from '../../lib/utils';
import {SegmentedControl, SegmentedControlItem} from '../ui/segmented-control';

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
 * to right after it.
 */
export function ActivityPanel({
  entries,
  items,
  selectedId,
  onSelect,
  history,
}: {
  /** The changes, newest first, or `undefined` while they load. */
  entries: ActivityEntry[] | undefined;
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  history?: ActivityHistory;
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
  if (entries.length === 0) {
    return (
      <p className="p-3 text-muted-foreground text-sm">
        No changes saved yet. Changes you and your agents make show up here.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2 p-2">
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
                  later={
                    entries.filter(
                      e => e.rev > entry.rev && e.checkpoint === undefined,
                    ).length
                  }
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const CHANGE_LABEL = {added: 'Added', removed: 'Removed', changed: 'Changed'};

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
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<'idle' | 'working' | 'done' | string>(
    'idle',
  );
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

  const restore = async () => {
    if (state === 'working') return;
    setState('working');
    try {
      await history.restore(entry.rev);
      setState('done');
      setConfirming(false);
    } catch (error) {
      setState(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="mx-2 mb-2 flex flex-col gap-2 rounded-md border bg-background p-2 text-xs">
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
      {later > 0 &&
        state !== 'done' &&
        (confirming ? (
          <div className="flex flex-col gap-1.5">
            <p>
              This undoes the {later} change{later === 1 ? '' : 's'} after it,
              yours and your agents'. You can undo going back the same way.
            </p>
            <div className="flex gap-1.5">
              <Button onClick={restore} size="xs" variant="destructive">
                {state === 'working' ? 'Going back…' : 'Go back'}
              </Button>
              <Button
                onClick={() => setConfirming(false)}
                size="xs"
                variant="outline"
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            className="self-start"
            onClick={() => setConfirming(true)}
            size="xs"
            variant="outline"
          >
            Go back to here
          </Button>
        ))}
      {state === 'done' && <p>Done. The project is back to this point.</p>}
      {state !== 'idle' && state !== 'working' && state !== 'done' && (
        <p className="text-destructive-foreground">{state}</p>
      )}
    </div>
  );
}
