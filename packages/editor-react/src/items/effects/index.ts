import { parseHexColor } from '../keyframes';
import type { EditorItem, ItemValue, ItemValues } from '../types';
import {
  EFFECTS,
  type EffectDef,
  type EffectParam,
  effectsById,
} from './catalog';
import { paramKey } from './fields';
import { effectsFragment, uniformName } from './shader';

export { effectField, paramField, paramKey } from './fields';

export {
  EFFECTS,
  type EffectDef,
  type EffectParam,
  effectGroups,
} from './catalog';

/**
 * Effects on items, stored in the item's values so they save, sync and
 * keyframe like any other field.
 *
 * @remarks
 * `effects` lists the item's effects by id, in the order they are drawn, such
 * as `glow,vignette`. Each parameter is the value `fx.<effect>.<param>`, such
 * as `fx.glow.radius`, which keyframes can animate.
 */

/** The value that lists an item's effects. */
export const EFFECTS_KEY = 'effects';

/** The ids of the effects in a list, skipping ones that don't exist. */
export function effectIds(values: ItemValues): string[] {
  const list = values[EFFECTS_KEY];
  if (typeof list !== 'string') return [];
  const ids = list
    .split(',')
    .map(id => id.trim())
    .filter(id => effectsById.has(id));
  return [...new Set(ids)];
}

export function hasEffects(values: ItemValues) {
  return effectIds(values).length > 0;
}

/** The value of an effect's parameter, or its default. */
export function paramValue(
  values: ItemValues,
  effect: EffectDef,
  param: EffectParam,
): ItemValue {
  const value = values[paramKey(effect.id, param.key)];
  if (param.type === 'number') {
    const number = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(number)) return param.default;
    return Math.min(
      param.max ?? Infinity,
      Math.max(param.min ?? -Infinity, number),
    );
  }
  return typeof value === 'string' && value !== '' ? value : param.default;
}

/** A parameter as the shader takes it. */
function uniformValue(param: EffectParam, value: ItemValue): number | number[] {
  if (param.type === 'color') {
    const rgba = parseHexColor(String(value)) ??
      parseHexColor(param.default) ?? [0, 0, 0, 255];
    return rgba.map(channel => channel / 255);
  }
  if (param.type === 'select') {
    return Math.max(
      0,
      param.options.findIndex(option => option.value === value),
    );
  }
  return Number(value);
}

/** The node props that undo every effect, for an item whose effects went. */
export const NO_EFFECT_PROPS: Record<string, unknown> = {
  shaders: [],
  'filters.blur': 0,
  shadowColor: '#0000',
  shadowBlur: 0,
  shadowOffset: [0, 0],
  cachePadding: 0,
};

/**
 * The props that draw an item's effects on its node: a shader for most of
 * them, and the canvas's blur and shadow.
 *
 * @param time - How long the item has been showing, in seconds.
 * @param scale - Pixels of the canvas per pixel of the item, so that sizes
 *   look the same at any zoom or render size.
 */
export function effectProps(
  values: ItemValues,
  time: number,
  scale: number,
): Record<string, unknown> {
  const effects = effectIds(values).map(id => effectsById.get(id)!);
  if (effects.length === 0) return { ...NO_EFFECT_PROPS };

  const props: Record<string, unknown> = { ...NO_EFFECT_PROPS };
  const shaded: EffectDef[] = [];
  const uniforms: Record<string, number | number[]> = {
    fx_time: time,
    fx_scale: scale,
  };
  let padding = 0;
  for (const effect of effects) {
    const numbers: Record<string, number> = {};
    for (const param of effect.params) {
      const value = paramValue(values, effect, param);
      if (typeof value === 'number') numbers[param.key] = value;
    }
    if (effect.canvas === 'blur') {
      props['filters.blur'] = numbers.radius;
      continue;
    }
    if (effect.canvas === 'shadow') {
      props.shadowColor = paramValue(
        values,
        effect,
        effect.params.find(param => param.key === 'color')!,
      );
      props.shadowBlur = numbers.blur;
      props.shadowOffset = [numbers.x, numbers.y];
      continue;
    }
    shaded.push(effect);
    const index = shaded.length;
    for (const param of effect.params) {
      uniforms[uniformName(index, param.key)] = uniformValue(
        param,
        paramValue(values, effect, param),
      );
    }
    padding = Math.max(padding, Math.abs(effect.padding?.(numbers) ?? 0));
  }
  if (shaded.length > 0) {
    props.shaders = { fragment: effectsFragment(shaded), uniforms };
    props.cachePadding = Math.ceil(padding) + 2;
  }
  return props;
}

/** Whether the shader effects change with time, so frames differ. */
export function effectsMove(values: ItemValues) {
  return effectIds(values).some(id =>
    effectsById.get(id)?.glsl?.includes('fx_time'),
  );
}

/** An effect by its id, or an error that lists the ids there are. */
export function findEffect(id: string): EffectDef {
  const effect = effectsById.get(id);
  if (!effect) {
    throw new Error(
      `There is no effect named ${id}. The effects are: ${EFFECTS.map(effect => effect.id).join(', ')}.`,
    );
  }
  return effect;
}

/** The values of an effect's parameters, checked, under their keys. */
export function effectValues(
  effect: EffectDef,
  given: Record<string, ItemValue>,
): ItemValues {
  const values: ItemValues = {};
  for (const [name, value] of Object.entries(given)) {
    const short = name.startsWith(`fx.${effect.id}.`)
      ? name.slice(`fx.${effect.id}.`.length)
      : name;
    const param = effect.params.find(param => param.key === short);
    if (!param) {
      throw new Error(
        `The ${effect.id} effect has no parameter ${name}. Its parameters are: ${effect.params.map(param => param.key).join(', ')}.`,
      );
    }
    if (param.type === 'number' && typeof value !== 'number') {
      throw new Error(`${effect.id}.${param.key} takes a number.`);
    }
    if (param.type === 'color' && !parseHexColor(String(value))) {
      throw new Error(
        `${effect.id}.${param.key} takes a hex color, such as #ff8800 or #ff880080.`,
      );
    }
    if (
      param.type === 'select' &&
      !param.options.some(option => option.value === value)
    ) {
      throw new Error(
        `${effect.id}.${param.key} takes one of: ${param.options.map(option => option.value).join(', ')}.`,
      );
    }
    values[paramKey(effect.id, param.key)] = value;
  }
  return values;
}

/** Every parameter of an effect at its default. */
export function defaultEffectValues(effect: EffectDef): ItemValues {
  return Object.fromEntries(
    effect.params.map(param => [paramKey(effect.id, param.key), param.default]),
  );
}

/**
 * Adds an effect to an item, or changes one it has: its parameters, for the
 * whole scene, and its place in the list. A new effect starts with every
 * parameter at its default, so the values show what it does.
 */
export function withEffect(
  item: EditorItem,
  effect: EffectDef,
  values: ItemValues = {},
  position?: number,
): EditorItem {
  const ids = effectIds(item.values).filter(id => id !== effect.id);
  const had = effectIds(item.values).indexOf(effect.id);
  const at =
    position === undefined
      ? had === -1
        ? ids.length
        : had
      : Math.max(0, Math.min(ids.length, Math.round(position)));
  ids.splice(at, 0, effect.id);
  return {
    ...item,
    values: {
      ...(had === -1 ? defaultEffectValues(effect) : {}),
      ...item.values,
      ...values,
      [EFFECTS_KEY]: ids.join(','),
    },
  };
}

/** Takes an effect off an item, with its values and their keyframes. */
export function withoutEffect(item: EditorItem, id: string): EditorItem {
  const prefix = `fx.${id}.`;
  const drop = (values: ItemValues) =>
    Object.fromEntries(
      Object.entries(values).filter(([key]) => !key.startsWith(prefix)),
    );
  const ids = effectIds(item.values).filter(other => other !== id);
  const values = drop(item.values);
  if (ids.length > 0) values[EFFECTS_KEY] = ids.join(',');
  else delete values[EFFECTS_KEY];
  const keyframes = item.keyframes
    ?.map(keyframe => ({ ...keyframe, values: drop(keyframe.values) }))
    .filter(keyframe => Object.keys(keyframe.values).length > 0);
  return { ...item, values, ...(keyframes ? { keyframes } : {}) };
}
