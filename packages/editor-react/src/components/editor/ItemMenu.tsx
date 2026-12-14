import { Fragment, type ReactNode } from 'react';
import { MOD_KEY } from '../../lib/utils';
import {
  ContextMenu,
  ContextMenuPopup,
  ContextMenuTrigger,
  MenuItem,
  MenuSeparator,
} from '../ui/menu';

export const ITEM_COMMANDS = [
  { id: 'group', label: 'Group', code: 'KeyG', key: 'G', shift: false },
  { id: 'ungroup', label: 'Ungroup', code: 'KeyG', key: 'G', shift: true },
  {
    id: 'front',
    label: 'Bring to front',
    code: 'BracketRight',
    key: ']',
    shift: true,
  },
  {
    id: 'forward',
    label: 'Bring forward',
    code: 'BracketRight',
    key: ']',
    shift: false,
  },
  {
    id: 'backward',
    label: 'Send backward',
    code: 'BracketLeft',
    key: '[',
    shift: false,
  },
  {
    id: 'back',
    label: 'Send to back',
    code: 'BracketLeft',
    key: '[',
    shift: true,
  },
] as const;

export type ItemCommand = (typeof ITEM_COMMANDS)[number]['id'];

export const commandKeys = ({ key, shift }: (typeof ITEM_COMMANDS)[number]) =>
  `${shift ? 'Shift+' : ''}${MOD_KEY}+${key}`;

export interface ItemCommands {
  available: (command: ItemCommand) => boolean;
  run: (command: ItemCommand) => void;
}

/** A right-click menu to group the selected items and arrange them. */
export function ItemMenu({
  commands,
  children,
}: {
  commands: ItemCommands;
  children: ReactNode;
}) {
  const shown = ITEM_COMMANDS.filter(({ id }) => commands.available(id));
  return (
    <ContextMenu>
      <ContextMenuTrigger className="contents">{children}</ContextMenuTrigger>
      <ContextMenuPopup>
        {shown.map((command, index) => (
          <Fragment key={command.id}>
            {index > 0 &&
              command.code !== 'KeyG' &&
              shown[index - 1].code === 'KeyG' && <MenuSeparator />}
            <MenuItem onClick={() => commands.run(command.id)}>
              {command.label}
              <span className="ms-auto ps-4 text-muted-foreground text-xs">
                {commandKeys(command)}
              </span>
            </MenuItem>
          </Fragment>
        ))}
      </ContextMenuPopup>
    </ContextMenu>
  );
}
