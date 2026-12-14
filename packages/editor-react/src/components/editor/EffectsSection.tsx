import { useId } from 'react';
import { setEffect } from '../../actions/effects';
import {
  EFFECTS,
  effectGroups,
  effectIds,
  findEffect,
  paramField,
  paramKey,
  paramValue,
} from '../../items/effects';
import type { EditorItem, ItemValue, ItemValues } from '../../items/types';
import type { ItemsStore } from '../../items/useItems';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { FieldControl, type KeyState, fieldControl } from './fields';
import { ArrowDownIcon, ArrowUpIcon, TrashIcon } from './icons';

/**
 * The item's effects, in the order they are drawn, with their parameters,
 * and a list to add more from. Parameters key like any other field.
 */
export function EffectsSection({
  item,
  values,
  store,
  fps,
  keyState,
  onToggleKey,
  onChange,
}: {
  item: EditorItem;
  /** The item's values at the frame the inspector shows. */
  values: ItemValues;
  store: ItemsStore;
  fps: number;
  keyState: (key: string) => KeyState;
  onToggleKey: (key: string, value: ItemValue) => void;
  onChange: (key: string, value: ItemValue) => void;
}) {
  const addId = useId();
  const ids = effectIds(values);
  const run = (args: Omit<Parameters<typeof setEffect.apply>[1], 'id'>) =>
    store.run(setEffect, { id: item.id, ...args }, { fps });

  return (
    <div className="flex flex-col gap-2">
      {ids.map((id, index) => {
        const effect = findEffect(id);
        return (
          <div
            className="flex flex-col gap-2 rounded-lg border border-border/64 p-2"
            key={id}
          >
            <div className="flex items-center gap-0.5">
              <span
                className="min-w-0 flex-1 truncate font-medium text-xs"
                title={effect.description}
              >
                {effect.label}
              </span>
              <Button
                aria-label={`Move ${effect.label} up`}
                onClick={() => run({ effect: id, position: index - 1 })}
                size="icon-xs"
                title="Draw earlier"
                variant="ghost"
              >
                <ArrowUpIcon />
              </Button>
              <Button
                aria-label={`Move ${effect.label} down`}
                onClick={() => run({ effect: id, position: index + 1 })}
                size="icon-xs"
                title="Draw later"
                variant="ghost"
              >
                <ArrowDownIcon />
              </Button>
              <Button
                aria-label={`Remove ${effect.label}`}
                onClick={() => run({ effect: id, remove: true })}
                size="icon-xs"
                title="Remove"
                variant="ghost"
              >
                <TrashIcon />
              </Button>
            </div>
            {effect.params.map(param => {
              const key = paramKey(effect.id, param.key);
              const value = paramValue(values, effect, param);
              return (
                <FieldControl
                  field={paramField(effect, param)}
                  key={key}
                  keyframe={{
                    state: keyState(key),
                    onToggle: () => onToggleKey(key, value),
                  }}
                  onChange={next => onChange(key, next)}
                  value={value}
                />
              );
            })}
          </div>
        );
      })}
      <select
        aria-label="Add an effect"
        className={cn(fieldControl, 'h-7.5 cursor-pointer sm:h-6.5')}
        id={addId}
        onChange={event => {
          const effect = event.currentTarget.value;
          event.currentTarget.value = '';
          if (effect) run({ effect });
        }}
        value=""
      >
        <option value="">Add an effect…</option>
        {effectGroups.map(group => (
          <optgroup key={group} label={group}>
            {EFFECTS.filter(
              effect => effect.group === group && !ids.includes(effect.id),
            ).map(effect => (
              <option key={effect.id} value={effect.id}>
                {effect.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
