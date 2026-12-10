import type {Player, Project} from '@saranatour1/core';
import {useMemo} from 'react';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import {
  aspectRatio,
  VIDEO_SHAPES,
  type VideoSize,
} from '../../hooks/useVideoSize';
import {Button} from '../ui/button';
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '../ui/menu';
import {Toggle} from '../ui/toggle';
import {Toolbar, ToolbarButton, ToolbarGroup} from '../ui/toolbar';
import {
  AspectRatioIcon,
  FirstFrameIcon,
  LoopIcon,
  NextFrameIcon,
  PauseIcon,
  PlayIcon,
  PreviousFrameIcon,
  SoundIcon,
} from './icons';

/**
 * The bar under the preview: the time as minutes, seconds and frames, the
 * playback controls, and the video's shape, loop and sound.
 */
export function PlaybackBar({
  player,
  project,
  onSizeChange,
}: {
  player: Player;
  project: Project;
  /** Gives the video a new size. */
  onSizeChange: (size: VideoSize) => void;
}) {
  const state = useSubscribableValue(player.onStateChanged);
  const frame = useSubscribableValue(player.onFrameChanged);
  const duration = useSubscribableValue(player.onDurationChanged);
  const size = useSubscribableValue(project.meta.shared.size.onChanged);
  const fps = player.status.fps;
  const two = useMemo(
    () =>
      new Intl.NumberFormat(undefined, {
        minimumIntegerDigits: 2,
        useGrouping: false,
      }),
    [],
  );
  /** A frame as minutes, seconds and frames, such as 0:04:12. */
  const timecode = (at: number) => {
    const whole = Math.floor(at / fps);
    return `${Math.floor(whole / 60)}:${two.format(whole % 60)}:${two.format(Math.floor(at % fps))}`;
  };

  return (
    <Toolbar className="grid h-12 grid-cols-[1fr_auto_1fr] items-center rounded-none border-x-0 border-t-0 px-3">
      <div
        className="flex min-w-0 items-baseline gap-1.5 font-mono tabular-nums"
        title={`Frame ${frame} of ${duration}, at ${fps} frames a second`}
      >
        <span className="font-medium text-base text-foreground">
          {timecode(frame)}
        </span>
        <span className="truncate text-muted-foreground text-xs">
          / {timecode(duration)}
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
        <VideoShapeMenu onChange={onSizeChange} size={size} />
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

/** Picks the video's shape, which resizes the video and the preview. */
function VideoShapeMenu({
  size,
  onChange,
}: {
  size: {width: number; height: number};
  onChange: (size: VideoSize) => void;
}) {
  const current = `${size.width}x${size.height}`;
  const ratio = aspectRatio(size.width, size.height);
  return (
    <Menu>
      <ToolbarButton
        aria-label={`Video shape, ${ratio}`}
        render={
          <MenuTrigger
            render={<Button className="font-mono" size="sm" variant="ghost" />}
          />
        }
      >
        <AspectRatioIcon />
        {ratio}
      </ToolbarButton>
      <MenuPopup align="end" side="top">
        <MenuRadioGroup
          onValueChange={value => {
            const shape = VIDEO_SHAPES.find(
              ({size}) => `${size.width}x${size.height}` === value,
            );
            if (shape) onChange(shape.size);
          }}
          value={current}
        >
          {VIDEO_SHAPES.map(shape => (
            <MenuRadioItem
              closeOnClick
              key={shape.label}
              value={`${shape.size.width}x${shape.size.height}`}
            >
              <span className="w-10 font-mono">{shape.label}</span>
              <span className="text-muted-foreground">{shape.hint}</span>
              <span className="ms-auto ps-4 font-mono text-muted-foreground text-xs tabular-nums">
                {shape.size.width}×{shape.size.height}
              </span>
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
