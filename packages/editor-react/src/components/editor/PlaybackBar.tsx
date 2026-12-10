import type {Player} from '@saranatour1/core';
import {useMemo} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import {Button} from '../ui/button';
import {Toggle} from '../ui/toggle';
import {Toolbar, ToolbarButton, ToolbarGroup} from '../ui/toolbar';
import {
  FirstFrameIcon,
  LoopIcon,
  NextFrameIcon,
  PauseIcon,
  PlayIcon,
  PreviousFrameIcon,
  SoundIcon,
} from './icons';

/**
 * Playback controls: jump to the start, step frames, play or pause, loop and
 * mute, with the current time.
 */
export function PlaybackBar({player}: {player: Player}) {
  const state = useSubscribableValue(player.onStateChanged);
  const frame = useSubscribableValue(player.onFrameChanged);
  const duration = useSubscribableValue(player.onDurationChanged);
  const seconds = useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    [],
  );
  const fps = player.status.fps;

  return (
    <Toolbar className="grid h-12 grid-cols-[1fr_auto_1fr] items-center rounded-none border-x-0 border-t-0 px-3">
      <div className="flex min-w-0 items-baseline gap-2 font-mono tabular-nums">
        <span className="text-foreground text-sm">
          {seconds.format(frame / fps)}
          <span className="text-muted-foreground">
            {' '}
            / {seconds.format(duration / fps)} s
          </span>
        </span>
        <span className="hidden text-muted-foreground text-xs sm:inline">
          frame {frame} / {duration}
        </span>
      </div>
      <ToolbarGroup className="items-center gap-1">
        <ToolbarButton
          aria-label="Go to the first frame"
          onClick={() => player.requestReset()}
          render={<Button size="icon-sm" variant="ghost" />}
        >
          <FirstFrameIcon />
        </ToolbarButton>
        <ToolbarButton
          aria-label="Previous frame"
          onClick={() => player.requestPreviousFrame()}
          render={<Button size="icon-sm" variant="ghost" />}
        >
          <PreviousFrameIcon />
        </ToolbarButton>
        <ToolbarButton
          aria-label={state.paused ? 'Play' : 'Pause'}
          onClick={() => player.togglePlayback()}
          render={
            <Button
              className="mx-1 rounded-full before:rounded-full"
              size="icon"
            />
          }
        >
          {state.paused ? <PlayIcon /> : <PauseIcon />}
        </ToolbarButton>
        <ToolbarButton
          aria-label="Next frame"
          onClick={() => player.requestNextFrame()}
          render={<Button size="icon-sm" variant="ghost" />}
        >
          <NextFrameIcon />
        </ToolbarButton>
      </ToolbarGroup>
      <ToolbarGroup className="items-center justify-end gap-1">
        <ToolbarButton
          aria-label="Loop"
          render={
            <Toggle
              onPressedChange={pressed => player.toggleLoop(pressed)}
              pressed={state.loop}
              size="sm"
            />
          }
        >
          <LoopIcon />
        </ToolbarButton>
        <ToolbarButton
          aria-label="Sound"
          render={
            <Toggle
              onPressedChange={pressed => player.toggleAudio(pressed)}
              pressed={!state.muted}
              size="sm"
            />
          }
        >
          <SoundIcon />
        </ToolbarButton>
      </ToolbarGroup>
    </Toolbar>
  );
}
