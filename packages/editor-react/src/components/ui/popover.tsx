import { Popover as PopoverPrimitive } from '@base-ui/react/popover';
import type React from 'react';
import { cn } from '../../lib/utils';

export const Popover = PopoverPrimitive.Root;

export function PopoverTrigger(
  props: PopoverPrimitive.Trigger.Props,
): React.ReactElement {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

export function PopoverPopup({
  children,
  className,
  sideOffset = 4,
  align = 'center',
  side = 'bottom',
  anchor,
  ...props
}: PopoverPrimitive.Popup.Props & {
  anchor?: PopoverPrimitive.Positioner.Props['anchor'];
  align?: PopoverPrimitive.Positioner.Props['align'];
  side?: PopoverPrimitive.Positioner.Props['side'];
  sideOffset?: PopoverPrimitive.Positioner.Props['sideOffset'];
}): React.ReactElement {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Positioner
        align={align}
        anchor={anchor}
        className="z-50"
        side={side}
        sideOffset={sideOffset}
      >
        <PopoverPrimitive.Popup
          className={cn(
            'relative flex max-h-(--available-height) origin-(--transform-origin) flex-col overflow-auto rounded-lg border bg-popover not-dark:bg-clip-padding text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0',
            className,
          )}
          data-slot="popover-popup"
          {...props}
        >
          {children}
        </PopoverPrimitive.Popup>
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}
