import type {Player} from '@saranatour1/core';
import {useSubscribableValue} from '../../hooks/useSubscribableValue';
import {Slider} from '../ui/slider';

/**
 * A scrubber over the whole animation. Dragging it seeks the player.
 */
export function Timeline({player}: {player: Player}) {
  const frame = useSubscribableValue(player.onFrameChanged);
  const duration = useSubscribableValue(player.onDurationChanged);

  return (
    <div className="flex h-full flex-col gap-3 p-4" data-slot="timeline">
      <Slider
        getAriaLabel={() => 'Current frame'}
        max={Math.max(duration, 1)}
        min={0}
        onValueChange={value => {
          player.requestSeek(Array.isArray(value) ? value[0] : value);
        }}
        value={frame}
      />
      <p className="text-muted-foreground text-xs">
        The full timeline with scenes, labels and audio comes next.
      </p>
    </div>
  );
}
