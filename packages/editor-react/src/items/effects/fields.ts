import type { ItemField } from '../types';
import { type EffectDef, type EffectParam, effectsById } from './catalog';

/** The value that holds one parameter of an effect. */
export function paramKey(effect: string, param: string) {
  return `fx.${effect}.${param}`;
}

/** An effect's parameter as an inspector field. */
export function paramField(effect: EffectDef, param: EffectParam): ItemField {
  const key = paramKey(effect.id, param.key);
  const base = { key, label: param.label, group: effect.label };
  switch (param.type) {
    case 'number':
      return {
        ...base,
        type: 'number',
        min: param.min,
        max: param.max,
        step: param.step,
      };
    case 'color':
      return { ...base, type: 'color' };
    case 'select':
      return { ...base, type: 'select', options: param.options };
  }
}

/** The field a `fx.<effect>.<param>` value belongs to, for its limits. */
export function effectField(key: string): ItemField | undefined {
  const [prefix, id, name] = key.split('.');
  if (prefix !== 'fx' || !id || !name) return undefined;
  const effect = effectsById.get(id);
  const param = effect?.params.find(param => param.key === name);
  return effect && param ? paramField(effect, param) : undefined;
}
