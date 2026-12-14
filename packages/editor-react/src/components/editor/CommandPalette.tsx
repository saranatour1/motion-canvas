import { Dialog } from '@base-ui/react/dialog';
import { useId, useRef, useState } from 'react';
import { cn } from '../../lib/utils';
import { SearchIcon } from './icons';

export const COMMAND_GROUPS = [
  'Actions',
  'Items',
  'Settings',
  'Shortcuts',
] as const;

/** One entry of the command palette. */
export interface Command {
  id: string;
  group: (typeof COMMAND_GROUPS)[number];
  title: string;
  /** Where the same thing lives in the editor, such as "Library". */
  where?: string;
  keys?: string;
  /** More words that find it, such as the names of the settings in a section. */
  words?: string;
  run: () => void;
}

const rank = (command: Command, query: string) => {
  const title = command.title.toLowerCase();
  if (title.startsWith(query)) return 0;
  if (title.includes(` ${query}`)) return 1;
  if (title.includes(query)) return 2;
  const rest = `${command.where ?? ''} ${command.keys ?? ''} ${command.words ?? ''}`;
  return rest.toLowerCase().includes(query) ? 3 : -1;
};

function search(commands: Command[], text: string) {
  const query = text.trim().toLowerCase();
  const limit = query ? 8 : 5;
  return COMMAND_GROUPS.map(group => ({
    group,
    commands: commands
      .filter(command => command.group === group)
      .map(command => ({ command, rank: query ? rank(command, query) : 0 }))
      .filter(({ rank }) => rank >= 0)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, limit)
      .map(({ command }) => command),
  })).filter(({ commands }) => commands.length > 0);
}

/**
 * Finds and runs actions, items, settings and shortcuts by typing, opened
 * with Ctrl or ⌘+K or the search field in the top bar.
 */
export function CommandPalette({
  open,
  onOpenChange,
  commands,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  commands: Command[];
}) {
  return (
    <Dialog.Root onOpenChange={onOpenChange} open={open}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-[12vh] left-1/2 z-50 flex max-h-[70vh] w-[min(40rem,92vw)] -translate-x-1/2 flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-lg outline-none">
          <Dialog.Title className="sr-only">Search the editor</Dialog.Title>
          <Results commands={commands} onClose={() => onOpenChange(false)} />
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Results({
  commands,
  onClose,
}: {
  commands: Command[];
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useId();
  const groups = search(commands, query);
  const flat = groups.flatMap(({ commands }) => commands);
  const current = flat[Math.min(active, flat.length - 1)];
  const option = (command: Command) => `${list}-${command.id}`;
  const shown = useRef<HTMLDivElement>(null);

  const run = (command: Command) => {
    onClose();
    command.run();
  };

  return (
    <>
      <div className="flex items-center gap-2 border-b px-3">
        <SearchIcon className="shrink-0 text-muted-foreground" />
        <input
          aria-activedescendant={current ? option(current) : undefined}
          aria-controls={list}
          aria-expanded
          aria-label="Search actions, items and settings"
          className="h-12 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/72"
          onChange={event => {
            setQuery(event.currentTarget.value);
            setActive(0);
            shown.current?.scrollTo({ top: 0 });
          }}
          onKeyDown={event => {
            const step =
              event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            if (step && flat.length > 0) {
              event.preventDefault();
              const next =
                (flat.indexOf(current) + step + flat.length) % flat.length;
              setActive(next);
              shown.current
                ?.querySelector(`[id="${option(flat[next])}"]`)
                ?.scrollIntoView({ block: 'nearest' });
            } else if (event.key === 'Enter' && current) {
              event.preventDefault();
              run(current);
            }
          }}
          placeholder="Search actions, items, settings"
          role="combobox"
          value={query}
        />
      </div>
      <div
        className="scroll-fade min-h-0 flex-1 overflow-auto p-1.5"
        id={list}
        ref={shown}
        role="listbox"
      >
        {groups.map(({ group, commands }) => (
          <div key={group} role="group" aria-label={group}>
            <div className="px-2 pt-2 pb-1 text-muted-foreground text-xs">
              {group}
            </div>
            {commands.map(command => (
              <div
                aria-selected={command === current}
                className={cn(
                  'flex h-9 cursor-pointer items-center gap-3 rounded-md px-2 text-sm',
                  command === current && 'bg-accent',
                )}
                id={option(command)}
                key={command.id}
                onClick={() => run(command)}
                onPointerMove={() => setActive(flat.indexOf(command))}
                role="option"
              >
                <span className="min-w-0 flex-1 truncate">{command.title}</span>
                {command.where && (
                  <span className="shrink-0 text-muted-foreground text-xs">
                    {command.where}
                  </span>
                )}
                {command.keys && (
                  <kbd className="shrink-0 rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {command.keys}
                  </kbd>
                )}
              </div>
            ))}
          </div>
        ))}
        {flat.length === 0 && (
          <p className="px-2 py-6 text-center text-muted-foreground text-sm">
            Nothing matches “{query.trim()}”.
          </p>
        )}
      </div>
    </>
  );
}
