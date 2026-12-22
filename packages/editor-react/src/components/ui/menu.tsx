import { ContextMenu as ContextMenuPrimitive } from '@base-ui/react/context-menu';
import { Menu as MenuPrimitive } from '@base-ui/react/menu';
import type React from 'react';
import { cn } from '../../lib/utils';

export const Menu = MenuPrimitive.Root;

export function MenuTrigger(
  props: MenuPrimitive.Trigger.Props,
): React.ReactElement {
  return <MenuPrimitive.Trigger data-slot="menu-trigger" {...props} />;
}

const popupClassName =
  'relative flex min-w-40 origin-(--transform-origin) flex-col rounded-lg border bg-popover not-dark:bg-clip-padding p-1 text-popover-foreground shadow-lg/5 outline-none transition-[scale,opacity] data-ending-style:scale-98 data-starting-style:scale-98 data-ending-style:opacity-0 data-starting-style:opacity-0';

export function MenuPopup({
  children,
  className,
  sideOffset = 4,
  align = 'start',
  side = 'bottom',
  ...props
}: MenuPrimitive.Popup.Props & {
  align?: MenuPrimitive.Positioner.Props['align'];
  side?: MenuPrimitive.Positioner.Props['side'];
  sideOffset?: MenuPrimitive.Positioner.Props['sideOffset'];
}): React.ReactElement {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        align={align}
        className="z-50"
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup
          className={cn(popupClassName, className)}
          data-slot="menu-popup"
          {...props}
        >
          {children}
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

const itemClassName =
  "flex min-h-8 cursor-default select-none items-center gap-2 rounded-md px-2 py-1 text-base text-foreground outline-none data-disabled:pointer-events-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:opacity-64 sm:min-h-7 sm:text-sm [&_svg:not([class*='opacity-'])]:opacity-80 [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0";

export function MenuItem({
  className,
  ...props
}: MenuPrimitive.Item.Props): React.ReactElement {
  return (
    <MenuPrimitive.Item
      className={cn(itemClassName, className)}
      data-slot="menu-item"
      {...props}
    />
  );
}

/** A menu item that turns something on or off, with a check mark when on. */
export function MenuCheckboxItem({
  className,
  children,
  ...props
}: MenuPrimitive.CheckboxItem.Props): React.ReactElement {
  return (
    <MenuPrimitive.CheckboxItem
      className={cn(itemClassName, 'relative ps-7', className)}
      data-slot="menu-checkbox-item"
      {...props}
    >
      <MenuPrimitive.CheckboxItemIndicator className="absolute start-2 flex">
        <svg
          aria-hidden="true"
          fill="none"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          viewBox="0 0 24 24"
        >
          <path d="M5 12l5 5 9-10" />
        </svg>
      </MenuPrimitive.CheckboxItemIndicator>
      {children}
    </MenuPrimitive.CheckboxItem>
  );
}

export const MenuRadioGroup = MenuPrimitive.RadioGroup;

/** A menu item that picks one of a group, with a dot when picked. */
export function MenuRadioItem({
  className,
  children,
  ...props
}: MenuPrimitive.RadioItem.Props): React.ReactElement {
  return (
    <MenuPrimitive.RadioItem
      className={cn(itemClassName, 'relative ps-7', className)}
      data-slot="menu-radio-item"
      {...props}
    >
      <MenuPrimitive.RadioItemIndicator className="absolute start-2 flex">
        <svg aria-hidden="true" fill="currentColor" viewBox="0 0 24 24">
          <circle cx="12" cy="12" r="4" />
        </svg>
      </MenuPrimitive.RadioItemIndicator>
      {children}
    </MenuPrimitive.RadioItem>
  );
}

export function MenuSeparator({
  className,
  ...props
}: MenuPrimitive.Separator.Props): React.ReactElement {
  return (
    <MenuPrimitive.Separator
      className={cn('mx-2 my-1 h-px bg-border', className)}
      data-slot="menu-separator"
      {...props}
    />
  );
}

export const MenuGroup = MenuPrimitive.Group;

export function MenuGroupLabel({
  className,
  ...props
}: MenuPrimitive.GroupLabel.Props): React.ReactElement {
  return (
    <MenuPrimitive.GroupLabel
      className={cn(
        'px-2 pt-1.5 pb-1 font-medium text-muted-foreground text-xs',
        className,
      )}
      data-slot="menu-group-label"
      {...props}
    />
  );
}

export { MenuPrimitive };

export const ContextMenu = ContextMenuPrimitive.Root;

export function ContextMenuTrigger(
  props: ContextMenuPrimitive.Trigger.Props,
): React.ReactElement {
  return (
    <ContextMenuPrimitive.Trigger data-slot="context-menu-trigger" {...props} />
  );
}

export function ContextMenuPopup({
  className,
  ...props
}: MenuPrimitive.Popup.Props): React.ReactElement {
  return (
    <MenuPrimitive.Portal>
      <ContextMenuPrimitive.Positioner className="z-50">
        <MenuPrimitive.Popup
          className={cn(popupClassName, className)}
          data-slot="context-menu-popup"
          {...props}
        />
      </ContextMenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}
