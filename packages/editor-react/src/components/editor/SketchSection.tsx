import { useId, useState } from 'react';
import { drawSketch, followPath, pointWithSketch } from '../../actions/sketch';
import type { EditorAction } from '../../actions/types';
import type { EditorItem } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';
import { Button } from '../ui/button';
import { FieldRow, NumberInput, Select } from './fields';

export function SketchSection({
  item,
  store,
  fps,
  now,
  targets,
}: {
  item: EditorItem;
  store: ItemsStore;
  fps: number;
  now: () => number;
  targets: { value: string; label: string }[];
}) {
  const durationId = useId();
  const [duration, setDuration] = useState(1);
  const context = {
    fps,
    label: (type: string) => (type === 'pointer' ? 'Pointer' : undefined),
  };
  const run = (action: EditorAction, args: Record<string, unknown>) =>
    store.run(action, { time: now(), duration, ...args }, context);
  const movers = targets.filter(target => target.value !== item.id);

  return (
    <>
      <FieldRow htmlFor={durationId} label="Takes (s)">
        <NumberInput
          id={durationId}
          min={0.1}
          onChange={setDuration}
          step={0.1}
          value={duration}
        />
      </FieldRow>
      <div className="grid grid-cols-2 gap-1.5">
        <Button
          onClick={() => run(drawSketch, { id: item.id, mode: 'on' })}
          size="sm"
          variant="outline"
        >
          Draw on
        </Button>
        <Button
          onClick={() => run(drawSketch, { id: item.id, mode: 'off' })}
          size="sm"
          variant="outline"
        >
          Erase
        </Button>
      </div>
      <Button
        onClick={() => run(pointWithSketch, { id: item.id })}
        size="sm"
        variant="outline"
      >
        Draw with a pointer
      </Button>
      {movers.length > 0 && (
        <FieldRow label="Move along it">
          <Select
            onChange={mover => {
              if (mover) run(followPath, { id: mover, path: item.id });
            }}
            options={[{ value: '', label: 'Pick an item' }, ...movers]}
            value=""
          />
        </FieldRow>
      )}
    </>
  );
}
