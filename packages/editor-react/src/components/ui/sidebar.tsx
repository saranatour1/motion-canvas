import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import * as React from 'react';
import { cn, cva, type VariantProps } from '../../lib/utils';
import { Button } from './button';
import { Separator } from './separator';

/*
 * A sidebar in the style of shadcn/ui's Sidebar (MIT License, Copyright (c)
 * 2023 shadcn), built on Base UI and the local helpers instead of Radix,
 * `lucide-react`, `clsx`, `tailwind-merge` and `class-variance-authority`.
 *
 * Unlike shadcn's, one provider holds a left and a right sidebar, and the
 * sidebars don't size themselves: the editor puts each one in a resizable
 * panel, which collapses to an icon rail or hides when the sidebar closes.
 */

export type SidebarSide = 'left' | 'right';
export type SidebarCollapsible = 'icon' | 'offcanvas' | 'none';
export type SidebarOpenState = Record<SidebarSide, boolean>;

interface SidebarContextValue {
  open: SidebarOpenState;
  setOpen: (side: SidebarSide, open: boolean) => void;
  toggle: (side: SidebarSide) => void;
}

const SidebarContext = React.createContext<SidebarContextValue | null>(null);

export function useSidebar(): SidebarContextValue {
  const context = React.useContext(SidebarContext);
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.');
  }
  return context;
}

/**
 * Holds whether each sidebar is open. Cmd or Ctrl with B toggles the left
 * sidebar, and with Alt and B the right one.
 */
export function SidebarProvider({
  open,
  onOpenChange,
  shortcuts = true,
  children,
}: {
  open: SidebarOpenState;
  onOpenChange: (open: SidebarOpenState) => void;
  shortcuts?: boolean;
  children: React.ReactNode;
}): React.ReactElement {
  const openRef = React.useRef(open);
  openRef.current = open;
  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  const value = React.useMemo<SidebarContextValue>(() => {
    const setOpen = (side: SidebarSide, next: boolean) => {
      if (openRef.current[side] === next) return;
      onOpenChangeRef.current({ ...openRef.current, [side]: next });
    };
    return {
      open,
      setOpen,
      toggle: side => setOpen(side, !openRef.current[side]),
    };
  }, [open]);

  React.useEffect(() => {
    if (!shortcuts) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyB' || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      value.toggle(event.altKey ? 'right' : 'left');
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [shortcuts, value]);

  return (
    <SidebarContext.Provider value={value}>{children}</SidebarContext.Provider>
  );
}

const SidebarStateContext = React.createContext<{
  side: SidebarSide;
  collapsed: boolean;
}>({ side: 'left', collapsed: false });

/** Whether the sidebar around this component is collapsed to its icons. */
export function useSidebarState() {
  return React.useContext(SidebarStateContext);
}

export function Sidebar({
  side = 'left',
  collapsible = 'icon',
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  side?: SidebarSide;
  collapsible?: SidebarCollapsible;
}): React.ReactElement {
  const { open } = useSidebar();
  const collapsed = collapsible !== 'none' && !open[side];
  const state = React.useMemo(() => ({ side, collapsed }), [side, collapsed]);

  return (
    <SidebarStateContext.Provider value={state}>
      <div
        className={cn(
          'group/sidebar flex h-full w-full min-w-0 flex-col overflow-hidden bg-sidebar text-sidebar-foreground',
          collapsed && collapsible === 'offcanvas' && 'invisible',
          className,
        )}
        data-collapsible={collapsed ? collapsible : ''}
        data-side={side}
        data-slot="sidebar"
        data-state={collapsed ? 'collapsed' : 'expanded'}
        {...props}
      >
        {children}
      </div>
    </SidebarStateContext.Provider>
  );
}

export function SidebarTrigger({
  side,
  className,
  onClick,
  children,
  ...props
}: React.ComponentProps<typeof Button> & {
  side: SidebarSide;
}): React.ReactElement {
  const { open, toggle } = useSidebar();

  return (
    <Button
      aria-expanded={open[side]}
      aria-label={`${open[side] ? 'Collapse' : 'Expand'} the ${side} sidebar`}
      className={className}
      data-sidebar="trigger"
      data-slot="sidebar-trigger"
      onClick={event => {
        onClick?.(event);
        toggle(side);
      }}
      size="icon-sm"
      title={`Toggle the ${side} sidebar (${side === 'left' ? '' : 'Alt+'}Ctrl+B)`}
      variant="ghost"
      {...props}
    >
      {children}
    </Button>
  );
}

export function SidebarInset({
  className,
  ...props
}: React.ComponentProps<'main'>): React.ReactElement {
  return (
    <main
      className={cn(
        'relative flex h-full min-w-0 flex-1 flex-col bg-background',
        className,
      )}
      data-slot="sidebar-inset"
      {...props}
    />
  );
}

export function SidebarHeader({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-2 p-2 group-data-[collapsible=icon]/sidebar:items-center',
        className,
      )}
      data-sidebar="header"
      data-slot="sidebar-header"
      {...props}
    />
  );
}

export function SidebarFooter({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'mt-auto flex shrink-0 flex-col gap-2 p-2 group-data-[collapsible=icon]/sidebar:items-center',
        className,
      )}
      data-sidebar="footer"
      data-slot="sidebar-footer"
      {...props}
    />
  );
}

export function SidebarSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>): React.ReactElement {
  return (
    <Separator
      className={cn('mx-2 w-auto bg-sidebar-border', className)}
      data-sidebar="separator"
      data-slot="sidebar-separator"
      {...props}
    />
  );
}

export function SidebarContent({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-1 overflow-auto group-data-[collapsible=icon]/sidebar:items-center',
        className,
      )}
      data-sidebar="content"
      data-slot="sidebar-content"
      {...props}
    />
  );
}

export function SidebarGroup({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'relative flex w-full min-w-0 flex-col p-2 group-data-[collapsible=icon]/sidebar:w-auto',
        className,
      )}
      data-sidebar="group"
      data-slot="sidebar-group"
      {...props}
    />
  );
}

export function SidebarGroupLabel({
  className,
  render,
  ...props
}: useRender.ComponentProps<'div'>): React.ReactElement {
  return useRender({
    defaultTagName: 'div',
    props: mergeProps<'div'>(
      {
        className: cn(
          'flex h-8 shrink-0 items-center gap-2 rounded-md px-2 font-medium text-sidebar-foreground/70 text-xs outline-none ring-sidebar-ring focus-visible:ring-2 group-data-[collapsible=icon]/sidebar:hidden [&>svg]:size-4 [&>svg]:shrink-0',
          className,
        ),
        'data-sidebar': 'group-label',
        'data-slot': 'sidebar-group-label',
      } as React.ComponentProps<'div'>,
      props,
    ),
    render,
  });
}

export function SidebarGroupAction({
  className,
  render,
  ...props
}: useRender.ComponentProps<'button'>): React.ReactElement {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        className: cn(
          'absolute top-3.5 right-3 flex aspect-square w-5 cursor-pointer items-center justify-center rounded-md p-0 text-sidebar-foreground outline-none ring-sidebar-ring transition-transform hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 group-data-[collapsible=icon]/sidebar:hidden after:absolute after:-inset-2 md:after:hidden [&>svg]:size-4 [&>svg]:shrink-0',
          className,
        ),
        'data-sidebar': 'group-action',
        'data-slot': 'sidebar-group-action',
        type: render ? undefined : 'button',
      } as React.ComponentProps<'button'>,
      props,
    ),
    render,
  });
}

export function SidebarGroupContent({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn('w-full text-sm', className)}
      data-sidebar="group-content"
      data-slot="sidebar-group-content"
      {...props}
    />
  );
}

export function SidebarMenu({
  className,
  ...props
}: React.ComponentProps<'ul'>): React.ReactElement {
  return (
    <ul
      className={cn(
        'flex w-full min-w-0 flex-col gap-0.5 group-data-[collapsible=icon]/sidebar:items-center',
        className,
      )}
      data-sidebar="menu"
      data-slot="sidebar-menu"
      {...props}
    />
  );
}

export function SidebarMenuItem({
  className,
  ...props
}: React.ComponentProps<'li'>): React.ReactElement {
  return (
    <li
      className={cn('group/menu-item relative', className)}
      data-sidebar="menu-item"
      data-slot="sidebar-menu-item"
      {...props}
    />
  );
}

export const sidebarMenuButtonVariants = cva(
  'peer/menu-button flex w-full cursor-pointer items-center gap-2 overflow-hidden rounded-md p-2 text-left text-sm outline-none ring-sidebar-ring transition-[width,height,padding] hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 active:bg-sidebar-accent active:text-sidebar-accent-foreground disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 group-has-data-[sidebar=menu-action]/menu-item:pr-8 data-[active=true]:bg-sidebar-accent data-[active=true]:font-medium data-[active=true]:text-sidebar-accent-foreground group-data-[collapsible=icon]/sidebar:size-8 group-data-[collapsible=icon]/sidebar:justify-center group-data-[collapsible=icon]/sidebar:p-2 group-data-[collapsible=icon]/sidebar:[&>span]:hidden [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0',
  {
    defaultVariants: {
      size: 'default',
      variant: 'default',
    },
    variants: {
      size: {
        default: 'h-8 text-sm',
        lg: 'h-12 text-sm group-data-[collapsible=icon]/sidebar:p-0',
        sm: 'h-7 text-xs',
      },
      variant: {
        default: '',
        outline:
          'bg-background shadow-[0_0_0_1px_var(--sidebar-border)] hover:shadow-[0_0_0_1px_var(--sidebar-accent)]',
      },
    },
  },
);

export interface SidebarMenuButtonProps extends useRender.ComponentProps<'button'> {
  isActive?: boolean;
  /** Shown on hover while the sidebar is collapsed to its icons. */
  tooltip?: string;
  size?: VariantProps<typeof sidebarMenuButtonVariants>['size'];
  variant?: VariantProps<typeof sidebarMenuButtonVariants>['variant'];
}

export function SidebarMenuButton({
  className,
  isActive = false,
  tooltip,
  size,
  variant,
  render,
  ...props
}: SidebarMenuButtonProps): React.ReactElement {
  const { collapsed } = useSidebarState();

  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        className: sidebarMenuButtonVariants({ className, size, variant }),
        'data-active': isActive,
        'data-sidebar': 'menu-button',
        'data-size': size ?? 'default',
        'data-slot': 'sidebar-menu-button',
        title: collapsed ? tooltip : undefined,
        type: render ? undefined : 'button',
      } as React.ComponentProps<'button'>,
      props,
    ),
    render,
  });
}

export function SidebarMenuAction({
  className,
  showOnHover = false,
  render,
  ...props
}: useRender.ComponentProps<'button'> & {
  showOnHover?: boolean;
}): React.ReactElement {
  return useRender({
    defaultTagName: 'button',
    props: mergeProps<'button'>(
      {
        className: cn(
          'absolute top-1 right-1 flex aspect-square w-6 cursor-pointer items-center justify-center rounded-md p-0 text-sidebar-foreground outline-none ring-sidebar-ring transition-transform hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 group-data-[collapsible=icon]/sidebar:hidden peer-hover/menu-button:text-sidebar-accent-foreground [&>svg]:size-4 [&>svg]:shrink-0',
          showOnHover &&
            'peer-data-[active=true]/menu-button:text-sidebar-accent-foreground group-focus-within/menu-item:opacity-100 group-hover/menu-item:opacity-100 md:opacity-0',
          className,
        ),
        'data-sidebar': 'menu-action',
        'data-slot': 'sidebar-menu-action',
        type: render ? undefined : 'button',
      } as React.ComponentProps<'button'>,
      props,
    ),
    render,
  });
}

export function SidebarMenuBadge({
  className,
  ...props
}: React.ComponentProps<'div'>): React.ReactElement {
  return (
    <div
      className={cn(
        'pointer-events-none absolute right-1 flex h-5 min-w-5 select-none items-center justify-center rounded-md px-1 font-medium text-sidebar-foreground text-xs tabular-nums peer-data-[size=default]/menu-button:top-1.5 peer-data-[size=lg]/menu-button:top-3.5 peer-data-[size=sm]/menu-button:top-1 group-data-[collapsible=icon]/sidebar:hidden',
        className,
      )}
      data-sidebar="menu-badge"
      data-slot="sidebar-menu-badge"
      {...props}
    />
  );
}
