import { MOD_KEY } from '../../lib/utils';
import { ITEM_COMMANDS, commandKeys } from './ItemMenu';

export const SHORTCUT_GROUPS: [string, [string, string][]][] = [
  [
    'Playback',
    [
      ['Space', 'Play or pause'],
      ['← →', 'Step a frame, in the timeline'],
    ],
  ],
  [
    'Items',
    [
      [`${MOD_KEY}+C / X / V`, 'Copy, cut and paste'],
      [`${MOD_KEY}+D`, 'Duplicate'],
      ['Delete', 'Delete'],
      ['Shift+Delete', 'Delete and close the gap'],
      ['Arrows', 'Nudge 1px, or 10px with Shift'],
      ['Shift+click', 'Add to or take from the selection'],
      ['Esc', 'Clear the selection'],
    ],
  ],
  [
    'Group and arrange',
    ITEM_COMMANDS.map(command => [commandKeys(command), command.label]),
  ],
  [
    'Trimming',
    [
      ['S', 'Split at the playhead'],
      ['Q or [', 'Cut off the part before the playhead'],
      ['W or ]', 'Cut off the part after the playhead'],
    ],
  ],
  [
    'Canvas',
    [
      ['V', 'Select and move'],
      ['A', 'Draw arrows'],
      ['P', 'Sketch on the canvas'],
      ['C', 'Crop the selected picture or video'],
      ['Double-click', 'Edit text, or crop a picture or video'],
    ],
  ],
  [
    'Editor',
    [
      [`${MOD_KEY}+Z`, 'Undo'],
      [`${MOD_KEY}+Shift+Z`, 'Redo'],
      [`${MOD_KEY}+B`, 'Left sidebar'],
      [`Alt+${MOD_KEY}+B`, 'Right sidebar'],
      [`${MOD_KEY}+,`, 'Settings'],
      ['?', 'Shortcuts'],
    ],
  ],
];

export function ShortcutsList({ groups }: { groups: typeof SHORTCUT_GROUPS }) {
  return (
    <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
      {groups.map(([title, rows]) => (
        <section key={title}>
          <h2 className="mb-2 font-medium text-sm">{title}</h2>
          <dl className="flex flex-col text-sm">
            {rows.map(([keys, action]) => (
              <div
                className="flex items-center justify-between gap-4 border-b py-1.5 last:border-b-0"
                key={keys}
              >
                <dt className="text-muted-foreground">{action}</dt>
                <dd>
                  <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">
                    {keys}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
