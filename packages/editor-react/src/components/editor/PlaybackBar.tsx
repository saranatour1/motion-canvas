import type { Player, Project } from '@saranatour1/core';
import type React from 'react';
import { useSubscribableValue } from '../../hooks/useSubscribableValue';
import { timecode } from '../../lib/utils';
import {
  aspectRatio,
  VIDEO_SHAPES,
  type VideoSize,
} from '../../hooks/useVideoSize';
import { Button } from '../ui/button';
import {
  Menu,
  MenuPopup,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '../ui/menu';
import { Toggle } from '../ui/toggle';
import { Toolbar, ToolbarButton, ToolbarGroup } from '../ui/toolbar';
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

export function PlaybackBar({
  player,
  project,
  onSizeChange,
}: {
  player: Player;
  project: Project;
  onSizeChange: (size: VideoSize) => void;
}) {
  return (
    <Toolbar className="@container grid h-12 grid-cols-[minmax(0,1fr)_auto_minmax(max-content,1fr)] items-center rounded-none border-x-0 border-t-0 px-3">
      <PlaybackTime player={player} />
      <PlaybackTransport player={player} />
      <PlaybackOptions
        onSizeChange={onSizeChange}
        player={player}
        project={project}
      />
    </Toolbar>
  );
}

export function PlaybackGroup({ children }: { children: React.ReactNode }) {
  return (
    <Toolbar className="items-center gap-2 rounded-none border-0 bg-transparent p-0">
      {children}
    </Toolbar>
  );
}

export function PlaybackTime({ player }: { player: Player }) {
  const frame = useSubscribableValue(player.onFrameChanged);
  const duration = useSubscribableValue(player.onDurationChanged);
  const fps = player.status.fps;
  return (
    <div
      className="flex min-w-0 items-baseline gap-1.5 font-mono tabular-nums"
      title={`Frame ${frame} of ${duration}, at ${fps} frames a second`}
    >
      <span className="font-medium text-foreground text-sm">
        {timecode(frame / fps)}
      </span>
      <span className="truncate text-muted-foreground text-xs @max-xl:hidden">
        / {timecode(duration / fps)}
      </span>
    </div>
  );
}

export function PlaybackTransport({ player }: { player: Player }) {
  const state = useSubscribableValue(player.onStateChanged);
  return (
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
        className="@max-xl:hidden"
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
            size="icon-sm"
          />
        }
      >
        {state.paused ? <PlayIcon /> : <PauseIcon />}
      </ToolbarButton>
      <ToolbarButton
        aria-label="Next frame"
        className="@max-xl:hidden"
        onClick={() => player.requestNextFrame()}
        render={<Button size="icon-sm" variant="ghost" />}
      >
        <NextFrameIcon />
      </ToolbarButton>
    </ToolbarGroup>
  );
}

export function PlaybackOptions({
  player,
  project,
  onSizeChange,
}: {
  player: Player;
  project: Project;
  onSizeChange: (size: VideoSize) => void;
}) {
  const state = useSubscribableValue(player.onStateChanged);
  const size = useSubscribableValue(project.meta.shared.size.onChanged);
  return (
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
  );
}

/** Picks the video's shape, which resizes the video and the preview. */
function VideoShapeMenu({
  size,
  onChange,
}: {
  size: { width: number; height: number };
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
        <span className="@max-4xl:hidden">{ratio}</span>
      </ToolbarButton>
      <MenuPopup align="end" side="top">
        <MenuRadioGroup
          onValueChange={value => {
            const shape = VIDEO_SHAPES.find(
              ({ size }) => `${size.width}x${size.height}` === value,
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
