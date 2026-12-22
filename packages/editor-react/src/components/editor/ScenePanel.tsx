import type { Player, Project, Scene } from '@saranatour1/core';
import { useId } from 'react';
import { useSubscribableValue } from '../../hooks/useSubscribableValue';
import {
  aspectRatio,
  MIN_VIDEO_SIDE,
  type VideoSize,
  videoSize,
} from '../../hooks/useVideoSize';
import { MIN_SCENE_LENGTH } from '../../hooks/useSceneLength';
import { timecode } from '../../lib/utils';
import { FieldRow, NumberInput, Section } from './fields';

export interface SceneLengthSetting {
  seconds: number | null;
  onChange: (seconds: number) => void;
}

export function ScenePanel({
  project,
  player,
  scene,
  onVideoSizeChange,
  sceneLength,
}: {
  project: Project;
  player: Player;
  scene: Scene | null;
  onVideoSizeChange?: (size: VideoSize) => void;
  sceneLength?: SceneLengthSetting;
}) {
  const size = useSubscribableValue(project.meta.shared.size.onChanged);
  const duration = useSubscribableValue(player.onDurationChanged);
  const fps = player.status.fps;
  const widthId = useId();
  const heightId = useId();
  const lengthId = useId();
  const sceneFrames = scene
    ? Math.max(scene.lastFrame - scene.firstFrame, 0)
    : 0;

  return (
    <>
      {scene && (
        <Section collapsible title="Scene">
          <ReadOnlyRows
            rows={[
              ...(project.scenes.length > 1
                ? [['Name', scene.name] satisfies [string, string]]
                : []),
              ...(sceneLength
                ? []
                : [
                    ['Length', timecode(sceneFrames / fps)] satisfies [
                      string,
                      string,
                    ],
                  ]),
            ]}
          />
          {sceneLength && (
            <FieldRow htmlFor={lengthId} label="Length">
              <NumberInput
                id={lengthId}
                min={MIN_SCENE_LENGTH}
                onChange={sceneLength.onChange}
                step={0.5}
                value={sceneLength.seconds ?? sceneFrames / fps}
              />
              <span className="text-muted-foreground text-xs">s</span>
            </FieldRow>
          )}
        </Section>
      )}
      <Section collapsible title="Video">
        {onVideoSizeChange ? (
          <>
            <FieldRow htmlFor={widthId} label="Width">
              <NumberInput
                id={widthId}
                min={MIN_VIDEO_SIDE}
                onChange={width =>
                  onVideoSizeChange(videoSize(width, size.height))
                }
                step={2}
                value={size.width}
              />
              <span className="text-muted-foreground text-xs">px</span>
            </FieldRow>
            <FieldRow htmlFor={heightId} label="Height">
              <NumberInput
                id={heightId}
                min={MIN_VIDEO_SIDE}
                onChange={height =>
                  onVideoSizeChange(videoSize(size.width, height))
                }
                step={2}
                value={size.height}
              />
              <span className="text-muted-foreground text-xs">px</span>
            </FieldRow>
          </>
        ) : (
          <ReadOnlyRows rows={[['Size', `${size.width} × ${size.height}`]]} />
        )}
        <ReadOnlyRows
          rows={[
            ['Shape', aspectRatio(size.width, size.height)],
            ['Frame rate', `${fps} fps`],
            ['Total', timecode(duration / fps)],
          ]}
        />
      </Section>
    </>
  );
}

function ReadOnlyRows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[minmax(4.5rem,38%)_1fr] gap-x-2 gap-y-1 text-xs">
      {rows.map(([label, value]) => (
        <div className="contents" key={label}>
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="truncate tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
