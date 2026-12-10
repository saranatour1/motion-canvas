import type {Player, Project} from '@saranatour1/core';
import type React from 'react';
import {useMemo} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import type {ItemsStore, SyncStatus} from '../../items/useItems';
import {cn} from '../../lib/utils';
import {Button} from '../ui/button';
import {Menu, MenuPopup, MenuTrigger} from '../ui/menu';
import {SidebarTrigger} from '../ui/sidebar';
import {
  ExportIcon,
  LeftPanelIcon,
  RedoIcon,
  RightPanelIcon,
  UndoIcon,
} from './icons';

/** The modifier key that shortcuts use, as the keyboard labels it. */
const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const MOD_KEY = /Mac|iPhone|iPad/.test(userAgent) ? 'Cmd' : 'Ctrl';

/**
 * The bar across the top of the editor: the sidebar toggles, undo and redo,
 * the project and scene with the video's format under them, and the account
 * and Export on the right.
 */
export function TopBar({
  project,
  player,
  sceneName,
  store,
  account,
}: {
  project: Project;
  player: Player | null;
  sceneName?: string;
  store: ItemsStore;
  account?: React.ReactNode;
}) {
  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b bg-sidebar px-2">
      <div className="flex min-w-0 items-center gap-1">
        <SidebarTrigger side="left">
          <LeftPanelIcon />
        </SidebarTrigger>
        <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
        <Button
          aria-label="Undo"
          className={store.canUndo ? undefined : 'opacity-50'}
          onClick={store.undo}
          size="icon-sm"
          title={`Undo (${MOD_KEY}+Z)`}
          variant="ghost"
        >
          <UndoIcon />
        </Button>
        <Button
          aria-label="Redo"
          className={store.canRedo ? undefined : 'opacity-50'}
          onClick={store.redo}
          size="icon-sm"
          title={`Redo (${MOD_KEY}+Shift+Z)`}
          variant="ghost"
        >
          <RedoIcon />
        </Button>
      </div>

      <div className="flex min-w-0 flex-col items-center leading-tight">
        <nav
          aria-label="Project and scene"
          className="flex min-w-0 max-w-full items-center gap-1.5 text-sm"
        >
          <span className="truncate text-muted-foreground">{project.name}</span>
          {sceneName && (
            <>
              <span aria-hidden="true" className="text-muted-foreground/48">
                /
              </span>
              <span className="truncate font-medium">{sceneName}</span>
            </>
          )}
        </nav>
        {player && <VideoFormat player={player} project={project} />}
      </div>

      <div className="flex min-w-0 items-center justify-end gap-2">
        <SyncLabel status={store.sync} />
        {account}
        <ExportButton />
        <SidebarTrigger side="right">
          <RightPanelIcon />
        </SidebarTrigger>
      </div>
    </header>
  );
}

/** The video's aspect ratio, size, frame rate and length, in one line. */
function VideoFormat({project, player}: {project: Project; player: Player}) {
  const duration = useSubscribableValue(player.onDurationChanged);
  const {size} = project.meta.getFullPreviewSettings();
  const fps = player.status.fps;
  const length = useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        style: 'unit',
        unit: 'second',
        unitDisplay: 'narrow',
        maximumFractionDigits: 2,
      }),
    [],
  );

  const parts = [
    aspectRatio(size.width, size.height),
    `${size.width}×${size.height}`,
    `${fps} fps`,
    length.format(duration / fps),
  ];

  return (
    <span className="truncate font-mono text-[11px] text-muted-foreground tabular-nums">
      {parts.join(' · ')}
    </span>
  );
}

/** The ratio of a size in its smallest whole numbers, such as 16:9. */
function aspectRatio(width: number, height: number) {
  let a = Math.round(width);
  let b = Math.round(height);
  while (b) [a, b] = [b, a % b];
  return a ? `${Math.round(width) / a}:${Math.round(height) / a}` : '';
}

/**
 * Export opens a note for now: the editor can't render a video file yet, so
 * the button holds the place where rendering will start.
 */
function ExportButton() {
  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" />}>
        <ExportIcon />
        Export
      </MenuTrigger>
      <MenuPopup align="end" className="max-w-64">
        <p className="px-2 py-1.5 text-muted-foreground text-sm">
          Rendering to a video file isn’t available in the editor yet. It’s
          coming in a later update.
        </p>
      </MenuPopup>
    </Menu>
  );
}

const syncLabels: Record<SyncStatus, string | null> = {
  local: null,
  loading: 'Opening…',
  saving: 'Saving…',
  saved: 'Saved',
  error: 'Not saved',
};

/** Whether the project has reached the project store. */
function SyncLabel({status}: {status: SyncStatus}) {
  const label = syncLabels[status];
  if (!label) return null;
  return (
    <span
      aria-live="polite"
      className={cn(
        'hidden shrink-0 text-xs sm:inline',
        status === 'error'
          ? 'text-destructive-foreground'
          : 'text-muted-foreground',
      )}
      title={
        status === 'error'
          ? 'Changes are kept in this browser, and are saved again after the next change or when the editor opens.'
          : undefined
      }
    >
      {label}
    </span>
  );
}
