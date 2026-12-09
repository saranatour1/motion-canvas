import type {Player} from '@saranatour1/core';
import {useMemo} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import {Button} from '../ui/button';
import {Toggle} from '../ui/toggle';
import {
  Toolbar,
  ToolbarButton,
  ToolbarGroup,
  ToolbarSeparator,
} from '../ui/toolbar';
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
    <Toolbar className="items-center rounded-none border-x-0 border-t-0 px-2">
      <ToolbarGroup>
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
          render={<Button size="icon-sm" />}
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
      <ToolbarSeparator orientation="vertical" />
      <ToolbarGroup>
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
      <div className="ms-auto flex items-center gap-3 font-mono text-muted-foreground text-xs tabular-nums">
        <span>
          {seconds.format(frame / fps)} / {seconds.format(duration / fps)} s
        </span>
        <span>
          {frame} / {duration}
        </span>
      </div>
    </Toolbar>
  );
}
