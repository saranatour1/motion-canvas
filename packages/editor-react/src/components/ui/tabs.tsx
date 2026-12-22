import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import * as React from 'react';
import { cn } from '../../lib/utils';
import { ChevronDownIcon } from '../editor/icons';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from './menu';
import {
  type SegmentedControlSize,
  segmentedControlIndicatorSurfaceClassName,
  segmentedControlItemLayoutClassName,
  segmentedControlItemSizeClassNames,
} from './segmented-control';

type TabsVariant = 'default' | 'underline';

type TabsSize = SegmentedControlSize;

const TabsListContext: React.Context<TabsSize> =
  React.createContext<TabsSize>('default');

export function Tabs({
  className,
  ...props
}: TabsPrimitive.Root.Props): React.ReactElement {
  return (
    <TabsPrimitive.Root
      className={cn(
        'flex flex-col gap-2 data-[orientation=vertical]:flex-row',
        className,
      )}
      data-slot="tabs"
      {...props}
    />
  );
}

export function TabsList({
  variant = 'default',
  size = 'default',
  overflowMenu = false,
  className,
  children,
  ...props
}: TabsPrimitive.List.Props & {
  size?: TabsSize;
  variant?: TabsVariant;
  /**
   * Tabs that don't fit go into a More menu at the end of the strip, and the
   * open tab always stays in the strip.
   */
  overflowMenu?: boolean;
}): React.ReactElement {
  const list = (
    <TabsPrimitive.List
      className={cn(
        'relative z-0 flex items-center gap-x-0.5 text-muted-foreground',
        'data-[orientation=vertical]:flex-col',
        overflowMenu
          ? 'w-full min-w-0 justify-start overflow-hidden *:data-[slot=tabs-tab]:grow-0 *:data-[slot=tabs-tab]:px-1.5'
          : 'w-fit justify-center',
        variant === 'default'
          ? 'rounded-lg bg-muted p-0.5 text-muted-foreground/72'
          : 'data-[orientation=vertical]:px-1 data-[orientation=horizontal]:py-1 *:data-[slot=tabs-tab]:hover:bg-accent',
        className,
      )}
      data-size={size}
      data-slot="tabs-list"
      {...props}
    >
      <TabsListContext.Provider value={size}>
        {children}
      </TabsListContext.Provider>
      <TabsPrimitive.Indicator
        className={cn(
          'absolute bottom-0 left-0 h-(--active-tab-height) w-(--active-tab-width) translate-x-(--active-tab-left) -translate-y-(--active-tab-bottom) transition-[width,translate] duration-200 ease-in-out motion-reduce:transition-none',
          variant === 'underline'
            ? 'z-10 bg-primary data-[orientation=horizontal]:h-0.5 data-[orientation=vertical]:w-0.5 data-[orientation=vertical]:-translate-x-px data-[orientation=horizontal]:translate-y-px'
            : cn('-z-1', segmentedControlIndicatorSurfaceClassName),
        )}
        data-slot="tab-indicator"
      />
    </TabsPrimitive.List>
  );
  return overflowMenu ? <TabsOverflow>{list}</TabsOverflow> : list;
}

type OverflowTab = { value: string; label: string };

function tabsToShow(
  tabs: HTMLElement[],
  widths: Map<HTMLElement, number>,
  space: number,
  room: number,
  gap: number,
): Set<HTMLElement> {
  const width = (tab: HTMLElement) => widths.get(tab) ?? 0;
  const total = tabs.reduce((sum, tab) => sum + width(tab), 0);
  if (total + gap * (tabs.length - 1) <= space) return new Set(tabs);
  const active = tabs.find(tab => tab.hasAttribute('data-active'));
  const shown = new Set<HTMLElement>(active ? [active] : []);
  let used = active ? width(active) : -gap;
  for (const tab of tabs) {
    if (tab === active) continue;
    if (used + gap + width(tab) > room) break;
    used += gap + width(tab);
    shown.add(tab);
  }
  return shown;
}

function TabsOverflow({
  children,
}: {
  children: React.ReactElement;
}): React.ReactElement {
  const root = React.useRef<HTMLDivElement>(null);
  const more = React.useRef<HTMLButtonElement>(null);
  const [overflow, setOverflow] = React.useState<OverflowTab[]>([]);

  React.useLayoutEffect(() => {
    const wrapper = root.current;
    const list = wrapper?.querySelector<HTMLElement>('[data-slot=tabs-list]');
    if (!wrapper || !list) return;
    const widths = new Map<HTMLElement, number>();
    let key = '';

    const fit = () => {
      const tabs = [
        ...list.querySelectorAll<HTMLElement>('[data-slot=tabs-tab]'),
      ];
      for (const tab of tabs) {
        if (!tab.hidden) widths.set(tab, tab.offsetWidth);
      }
      const style = getComputedStyle(list);
      const gap = Number.parseFloat(style.columnGap) || 0;
      const space =
        list.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight);
      const room = space - (more.current?.offsetWidth ?? 0) - gap;
      const shown = tabsToShow(tabs, widths, space, room, gap);
      const hidden: OverflowTab[] = [];
      for (const tab of tabs) {
        tab.hidden = !shown.has(tab);
        if (tab.hidden) {
          hidden.push({
            value: tab.dataset.value ?? '',
            label: tab.textContent ?? '',
          });
        }
      }
      const next = hidden.map(tab => tab.value).join('\n');
      if (next === key) return;
      key = next;
      setOverflow(hidden);
    };

    fit();
    const resize = new ResizeObserver(fit);
    resize.observe(list);
    const mutations = new MutationObserver(fit);
    mutations.observe(list, {
      attributeFilter: ['data-active'],
      childList: true,
      subtree: true,
    });
    return () => {
      resize.disconnect();
      mutations.disconnect();
    };
  }, []);

  const open = (value: string) => {
    root.current
      ?.querySelector<HTMLElement>(
        `[data-slot=tabs-tab][data-value="${CSS.escape(value)}"]`,
      )
      ?.click();
  };

  return (
    <div
      className="relative w-full min-w-0 shrink-0 border-b"
      data-slot="tabs-overflow"
      ref={root}
    >
      {children}
      <Menu>
        <MenuTrigger
          className={cn(
            'absolute inset-y-0 right-2 my-auto flex h-6.5 cursor-pointer items-center gap-0.5 rounded-md px-1.5 font-medium text-muted-foreground text-sm outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent data-popup-open:text-foreground',
            overflow.length === 0 && 'invisible',
          )}
          ref={more}
        >
          More
          <ChevronDownIcon className="size-3.5" />
        </MenuTrigger>
        <MenuPopup align="end">
          {overflow.map(tab => (
            <MenuItem key={tab.value} onClick={() => open(tab.value)}>
              {tab.label}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
    </div>
  );
}

export function TabsTab({
  className,
  size,
  ...props
}: TabsPrimitive.Tab.Props & {
  size?: TabsSize;
}): React.ReactElement {
  const contextSize: TabsSize = React.useContext(TabsListContext);
  const resolvedSize: TabsSize = size ?? contextSize;

  return (
    <TabsPrimitive.Tab
      className={cn(
        'relative flex shrink-0 grow cursor-pointer items-center justify-center whitespace-nowrap rounded-md border border-transparent font-medium text-base outline-none transition-[color,background-color,box-shadow] hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring data-disabled:pointer-events-none data-[orientation=vertical]:w-full data-[orientation=vertical]:justify-start data-active:text-foreground data-disabled:opacity-64 sm:text-sm',
        segmentedControlItemLayoutClassName,
        segmentedControlItemSizeClassNames[resolvedSize],
        className,
      )}
      data-size={resolvedSize}
      data-slot="tabs-tab"
      data-value={String(props.value)}
      {...props}
    />
  );
}

export function TabsPanel({
  className,
  ...props
}: TabsPrimitive.Panel.Props): React.ReactElement {
  return (
    <TabsPrimitive.Panel
      className={cn('flex-1 outline-none data-ending-style:hidden', className)}
      data-slot="tabs-content"
      {...props}
    />
  );
}

export {
  TabsPrimitive,
  TabsTab as TabsTrigger,
  TabsPanel as TabsContent,
  type TabsSize,
  type TabsVariant,
};
