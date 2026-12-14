import { Tabs as TabsPrimitive } from '@base-ui/react/tabs';
import * as React from 'react';
import { cn } from '../../lib/utils';
import {
  type SegmentedControlSize,
  segmentedControlIndicatorSurfaceClassName,
  segmentedControlItemLayoutClassName,
  segmentedControlItemSizeClassNames,
} from './segmented-control';

type TabsVariant = 'default' | 'underline';

/** How long the tab strip's scrollbar stays after the last scroll, in ms. */
const SCROLLBAR_LINGER = 800;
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
  scrollable = false,
  className,
  children,
  ...props
}: TabsPrimitive.List.Props & {
  size?: TabsSize;
  variant?: TabsVariant;
  /**
   * Lets the tabs scroll sideways when they don't fit, with a thin scrollbar
   * that shows only while they scroll.
   */
  scrollable?: boolean;
}): React.ReactElement {
  const list = (
    <TabsPrimitive.List
      className={cn(
        'relative z-0 flex items-center gap-x-0.5 text-muted-foreground',
        'data-[orientation=vertical]:flex-col',
        // The utilities aren't merged, so a scrolling strip gets its own.
        scrollable
          ? 'w-full justify-start overflow-x-auto overscroll-x-contain [scrollbar-width:none] *:data-[slot=tabs-tab]:grow-0 *:data-[slot=tabs-tab]:px-1.5 [&::-webkit-scrollbar]:hidden'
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
  return scrollable ? <TabsScroller>{list}</TabsScroller> : list;
}

/**
 * Wraps a tab strip that scrolls sideways. The wheel scrolls it too, the ends
 * fade while there are more tabs past them, and a thin bar under the tabs
 * shows where the strip is while it scrolls.
 */
function TabsScroller({
  children,
}: {
  children: React.ReactElement;
}): React.ReactElement {
  const root = React.useRef<HTMLDivElement>(null);
  const thumb = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const wrapper = root.current;
    const list = wrapper?.querySelector<HTMLElement>('[data-slot=tabs-list]');
    if (!wrapper || !list) return;
    let hide: ReturnType<typeof setTimeout> | undefined;

    const measure = () => {
      const { scrollLeft, scrollWidth, clientWidth } = list;
      const overflow = scrollWidth - clientWidth;
      wrapper.toggleAttribute('data-start-hidden', scrollLeft > 1);
      wrapper.toggleAttribute('data-end-hidden', scrollLeft < overflow - 1);
      const bar = thumb.current;
      if (!bar) return;
      if (overflow <= 1) {
        bar.style.width = '0';
        return;
      }
      const width = (clientWidth / scrollWidth) * clientWidth;
      bar.style.width = `${width}px`;
      bar.style.translate = `${(scrollLeft / overflow) * (clientWidth - width)}px 0`;
    };
    const onScroll = () => {
      measure();
      wrapper.setAttribute('data-scrolling', '');
      clearTimeout(hide);
      hide = setTimeout(
        () => wrapper.removeAttribute('data-scrolling'),
        SCROLLBAR_LINGER,
      );
    };
    // A wheel that only scrolls up and down moves the strip sideways, so the
    // tabs can be reached without a trackpad.
    const onWheel = (event: WheelEvent) => {
      if (event.deltaX !== 0 || event.deltaY === 0) return;
      if (list.scrollWidth <= list.clientWidth) return;
      event.preventDefault();
      list.scrollLeft += event.deltaY;
    };

    // The tab that was open last time can be past the end of the strip.
    list
      .querySelector<HTMLElement>('[data-slot=tabs-tab][data-active]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    for (const child of list.children) observer.observe(child);
    list.addEventListener('scroll', onScroll, { passive: true });
    list.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      clearTimeout(hide);
      observer.disconnect();
      list.removeEventListener('scroll', onScroll);
      list.removeEventListener('wheel', onWheel);
    };
  }, []);

  return (
    <div
      className={cn(
        'group/tabs-scroller relative w-full min-w-0 shrink-0 border-b',
        // The ends fade where more tabs are hidden.
        '[--fade:--spacing(6)] data-start-hidden:data-end-hidden:mask-[linear-gradient(to_right,transparent,black_var(--fade),black_calc(100%-var(--fade)),transparent)] data-start-hidden:not-data-end-hidden:mask-[linear-gradient(to_right,transparent,black_var(--fade))] data-end-hidden:not-data-start-hidden:mask-[linear-gradient(to_left,transparent,black_var(--fade))]',
      )}
      data-slot="tabs-scroller"
      ref={root}
    >
      {children}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-[3px] rounded-full bg-foreground/24 opacity-0 transition-opacity duration-300 group-data-scrolling/tabs-scroller:opacity-100 group-data-scrolling/tabs-scroller:duration-75"
        data-slot="tabs-scrollbar"
        ref={thumb}
      />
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
