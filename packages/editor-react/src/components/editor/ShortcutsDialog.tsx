import {Dialog} from '@base-ui/react/dialog';
import {MOD_KEY} from '../../lib/utils';
import {ITEM_COMMANDS, commandKeys} from './ItemMenu';

const GROUPS: [string, [string, string][]][] = [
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
      ['?', 'This list'],
    ],
  ],
];

export function ShortcutsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog.Root onOpenChange={onOpenChange} open={open}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/30" />
        <Dialog.Popup className="fixed top-1/2 left-1/2 z-50 max-h-[85vh] w-[min(36rem,92vw)] -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-lg border bg-popover p-5 text-popover-foreground shadow-lg outline-none">
          <Dialog.Title className="mb-4 font-medium text-base">
            Keyboard shortcuts
          </Dialog.Title>
          <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {GROUPS.map(([title, rows]) => (
              <section key={title}>
                <h3 className="mb-2 text-muted-foreground text-xs">{title}</h3>
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
                  {rows.map(([keys, action]) => (
                    <div className="contents" key={keys}>
                      <dt>
                        <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">
                          {keys}
                        </kbd>
                      </dt>
                      <dd>{action}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
