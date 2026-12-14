import type { Project } from '@saranatour1/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { RenderedVideo } from '../../export/renderVideo';
import { canRenderVideo } from '../../export/support';
import { useSubscribableValue } from '../../hooks/useSubscribableValue';
import { logEvent, reportError } from '../../report';
import type { EditorItem, ItemType, NodeLibrary } from '../../items/types';
import { Button } from '../ui/button';
import { Menu, MenuPopup, MenuTrigger } from '../ui/menu';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '../ui/segmented-control';
import { ExportIcon } from './icons';

type ExportState =
  | { kind: 'idle' }
  | { kind: 'rendering'; done: number }
  | { kind: 'done'; video: RenderedVideo; url: string }
  | { kind: 'failed'; message: string };

const SCALES = [
  { value: '1', label: 'Full' },
  { value: '0.5', label: 'Half' },
] as const;

/**
 * Export: renders the project to an MP4 in the browser and downloads it. The
 * render goes on when the menu closes, and the button shows how far it is.
 */
export function ExportButton({
  project,
  items,
  itemTypes,
  library,
  name,
}: {
  project: Project;
  items: EditorItem[];
  itemTypes: ItemType[];
  library?: NodeLibrary;
  name?: string;
}) {
  const [state, setState] = useState<ExportState>({ kind: 'idle' });
  const [scale, setScale] = useState<string>('1');
  const abort = useRef<AbortController | null>(null);
  const size = useSubscribableValue(project.meta.shared.size.onChanged);
  const percent = useMemo(
    () => new Intl.NumberFormat(undefined, { style: 'percent' }),
    [],
  );
  const megabytes = useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        style: 'unit',
        unit: 'megabyte',
        maximumFractionDigits: 1,
      }),
    [],
  );

  // Lets go of the last file when the editor closes.
  const url = state.kind === 'done' ? state.url : null;
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  useEffect(() => () => abort.current?.abort(), []);

  const start = async () => {
    if (!library) return;
    const controller = new AbortController();
    abort.current = controller;
    setState({ kind: 'rendering', done: 0 });
    const started = performance.now();
    try {
      const { renderVideo } = await import('../../export/renderVideo');
      const video = await renderVideo({
        project,
        items,
        itemTypes,
        library,
        scale: Number(scale),
        name,
        signal: controller.signal,
        onProgress: done => setState({ kind: 'rendering', done }),
      });
      logEvent({
        level: 'info',
        event: 'export',
        data: {
          scale: Number(scale),
          width: video.width,
          height: video.height,
          duration: video.duration,
          size: video.blob.size,
          ms: Math.round(performance.now() - started),
        },
      });
      const link = URL.createObjectURL(video.blob);
      setState({ kind: 'done', video, url: link });
      download(link, video.name);
    } catch (error) {
      if (controller.signal.aborted) {
        logEvent({ level: 'info', event: 'export.cancel' });
        setState({ kind: 'idle' });
      } else {
        reportError('export', error, { scale: Number(scale) });
        setState({
          kind: 'failed',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } finally {
      abort.current = null;
    }
  };

  const unavailable = !library
    ? 'This project was loaded without its node library, so it can’t be rendered.'
    : !canRenderVideo()
      ? 'This browser can’t encode video. Try Chrome or Edge.'
      : null;
  const scaled = (value: string) =>
    `${Math.round(size.width * Number(value))}×${Math.round(size.height * Number(value))}`;

  return (
    <Menu>
      <MenuTrigger render={<Button size="sm" />}>
        <ExportIcon />
        <span className="@max-2xl:sr-only">
          {state.kind === 'rendering'
            ? `Exporting ${percent.format(state.done)}`
            : 'Export'}
        </span>
      </MenuTrigger>
      <MenuPopup align="end" className="w-72">
        <div className="flex flex-col gap-3 p-2 text-sm">
          {unavailable ? (
            <p className="text-muted-foreground">{unavailable}</p>
          ) : state.kind === 'rendering' ? (
            <>
              <p>Rendering the video… {percent.format(state.done)}</p>
              <div
                aria-label="Export progress"
                aria-valuemax={100}
                aria-valuemin={0}
                aria-valuenow={Math.round(state.done * 100)}
                className="h-1.5 overflow-hidden rounded-full bg-muted"
                role="progressbar"
              >
                <div
                  className="h-full bg-primary transition-[width]"
                  style={{ width: `${state.done * 100}%` }}
                />
              </div>
              <Button
                onClick={() => abort.current?.abort()}
                size="sm"
                variant="outline"
              >
                Cancel
              </Button>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <span className="text-muted-foreground text-xs">Size</span>
                <SegmentedControl
                  aria-label="Video size"
                  className="w-full"
                  role="group"
                  size="sm"
                >
                  {SCALES.map(option => {
                    const pressed = scale === option.value;
                    return (
                      <SegmentedControlItem
                        aria-pressed={pressed}
                        className="flex-1"
                        data-pressed={pressed ? '' : undefined}
                        key={option.value}
                        onClick={() => setScale(option.value)}
                      >
                        {option.label} · {scaled(option.value)}
                      </SegmentedControlItem>
                    );
                  })}
                </SegmentedControl>
              </div>
              <Button onClick={start} size="sm">
                Export MP4
              </Button>
              {state.kind === 'done' && (
                <p className="text-muted-foreground text-xs">
                  Exported {state.video.width}×{state.video.height},{' '}
                  {megabytes.format(state.video.blob.size / 1_000_000)}.{' '}
                  <a
                    className="underline underline-offset-2 hover:text-foreground"
                    download={state.video.name}
                    href={state.url}
                  >
                    Download again
                  </a>
                </p>
              )}
              {state.kind === 'failed' && (
                <p className="text-destructive text-xs" role="alert">
                  {state.message}
                </p>
              )}
            </>
          )}
        </div>
      </MenuPopup>
    </Menu>
  );
}

/** Saves a file the browser holds, as a click on a download link would. */
function download(url: string, name: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
}
