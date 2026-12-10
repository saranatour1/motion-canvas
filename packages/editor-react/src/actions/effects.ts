import {
  EFFECTS,
  effectValues,
  findEffect,
  withEffect,
  withoutEffect,
} from '../items/effects';
import type {ItemValue} from '../items/types';
import {defineAction} from './types';

export interface SetEffectArgs {
  id: string;
  effect: string;
  values?: Record<string, ItemValue>;
  position?: number;
  remove?: boolean;
}

export const setEffect = defineAction<SetEffectArgs>({
  name: 'item.effect',
  title: 'Add or change an effect',
  description:
    "Adds an effect to an item, such as glow, vignette, chromaticAberration or a wipe, or changes one it has. `values` sets its parameters by name, such as {radius: 30}, for the whole scene; parameters left out keep their value, or the default on a new effect. Effects are drawn in the order of the item's list: `position` moves the effect to an index of it (0 is first). `remove: true` takes the effect off, with its values and keyframes. list_effects lists the effects and their parameters. Each parameter is the item value `fx.<effect>.<param>`, such as `fx.glow.radius`: animate it with set_keyframes.",
  apply(items, {id, effect: name, values, position, remove}) {
    const index = items.findIndex(item => item.id === id);
    if (index === -1) throw new Error(`There is no item with the id ${id}.`);
    const effect = findEffect(name);
    const item = items[index];
    const next = remove
      ? withoutEffect(item, effect.id)
      : withEffect(
          item,
          effect,
          values ? effectValues(effect, values) : {},
          position,
        );
    const updated = [...items];
    updated[index] = next;
    return updated;
  },
});

/** The effects there are, with their parameters, for agents. */
export function effectCatalog() {
  return EFFECTS.map(effect => ({
    id: effect.id,
    label: effect.label,
    group: effect.group,
    description: effect.description,
    params: effect.params.map(param => ({
      key: param.key,
      type: param.type,
      default: param.default,
      ...(param.type === 'number'
        ? {
            ...(param.min === undefined ? {} : {min: param.min}),
            ...(param.max === undefined ? {} : {max: param.max}),
          }
        : {}),
      ...(param.type === 'select'
        ? {options: param.options.map(option => option.value)}
        : {}),
    })),
  }));
}
