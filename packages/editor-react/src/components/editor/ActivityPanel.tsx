import {useMemo, useState} from 'react';
import type {EditorItem} from '../../items/types';
import type {ActivityEntry} from '../../project/store';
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
 * filtered by app, and a click on a change selects the item it touched.
 */
export function ActivityPanel({
  entries,
  items,
  selectedId,
  onSelect,
}: {
  /** The changes, newest first, or `undefined` while they load. */
  entries: ActivityEntry[] | undefined;
  items: EditorItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const [app, setApp] = useState(ALL);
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
          return (
            <li key={entry.rev}>
              <button
                className={cn(
                  'flex w-full cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent',
                  first !== null && first === selectedId && 'bg-accent',
                )}
                onClick={() => onSelect(first)}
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
            </li>
          );
        })}
      </ol>
    </div>
  );
}
