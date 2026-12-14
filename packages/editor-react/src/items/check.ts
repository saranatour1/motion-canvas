import { EFFECTS_KEY, effectField } from './effects';
import type { EditorItem, ItemField, ItemType } from './types';

// Checks what a change does to items against the kinds of items there are,
// so a value no item has, such as `color` on a rectangle, is refused with the
// fields it has instead of being stored where nothing reads it. Pure, for the
// server, where agents' changes come in.

/** A field as an agent sees it: its key, what it holds and its limits. */
export interface FieldInfo {
  key: string;
  label: string;
  type: 'number' | 'text' | 'color' | 'font' | 'boolean' | 'select' | 'item';
  min?: number;
  max?: number;
  options?: string[];
}

/** A kind of item as an agent sees it. */
export interface ItemTypeInfo {
  type: string;
  label: string;
  fields: FieldInfo[];
  defaults: Record<string, string | number | boolean>;
}

function fieldInfo(field: ItemField): FieldInfo {
  const info: FieldInfo = {
    key: field.key,
    label: field.label,
    type: field.type,
  };
  if (field.type === 'number') {
    if (field.min !== undefined) info.min = field.min;
    if (field.max !== undefined) info.max = field.max;
  }
  if (field.type === 'select') {
    info.options = field.options.map(option => option.value);
  }
  return info;
}

/** The kinds of items, with their fields, for agents. */
export function describeItemTypes(types: readonly ItemType[]): ItemTypeInfo[] {
  return types.map(type => ({
    type: type.type,
    label: type.label,
    fields: type.fields.map(fieldInfo),
    defaults: type.defaults as ItemTypeInfo['defaults'],
  }));
}

/** Keys an item keeps besides its fields, which the editor sets itself. */
function hiddenKeys(type: ItemType) {
  const shown = new Set(type.fields.map(field => field.key));
  return Object.keys(type.defaults).filter(key => !shown.has(key));
}

/** Why a value doesn't suit a field, or `null` when it does. */
function wrongValue(field: ItemField, value: unknown): string | null {
  switch (field.type) {
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return 'a number';
      }
      return null;
    case 'boolean':
      return typeof value === 'boolean' ? null : 'true or false';
    case 'select': {
      const options = field.options.map(option => option.value);
      return options.includes(String(value))
        ? null
        : `one of ${options.join(', ')}`;
    }
    default:
      return typeof value === 'string' ? null : 'a string';
  }
}

function checkValues(
  item: EditorItem,
  type: ItemType,
  values: Record<string, unknown>,
  where: string,
) {
  for (const [key, value] of Object.entries(values)) {
    // Any item can have effects: their list, and their parameters as
    // `fx.<effect>.<param>` values.
    if (key === EFFECTS_KEY) continue;
    const field =
      type.fields.find(field => field.key === key) ?? effectField(key);
    if (!field) {
      if (hiddenKeys(type).includes(key)) continue;
      throw new Error(
        `${item.name} (${type.type}) has no field \`${key}\`${where}. Its fields are ${type.fields.map(field => field.key).join(', ')}.`,
      );
    }
    const wanted = wrongValue(field, value);
    if (wanted) {
      throw new Error(
        `${item.name}'s \`${key}\`${where} must be ${wanted}, not ${JSON.stringify(value)}.`,
      );
    }
  }
}

/** The values of `next` that `before` didn't have, or had otherwise. */
function changed(
  next: Record<string, unknown>,
  before: Record<string, unknown> | undefined,
) {
  return Object.fromEntries(
    Object.entries(next).filter(([key, value]) => before?.[key] !== value),
  );
}

/**
 * Throws an error an agent can act on when a change adds an item of a kind
 * there isn't, puts one in a scene there isn't, or sets a field the item
 * doesn't have or a value that doesn't suit it. Only what changed is checked,
 * so items stored before a field was renamed still load.
 */
export function checkChange(
  before: readonly EditorItem[],
  after: readonly EditorItem[],
  types: readonly ItemType[],
  scenes: readonly string[],
) {
  const was = new Map(before.map(item => [item.id, item]));
  const knownScenes = new Set([...scenes, ...before.map(item => item.scene)]);
  for (const item of after) {
    const old = was.get(item.id);
    if (old === item) continue;
    const type = types.find(type => type.type === item.type);
    if (!type) {
      if (old?.type === item.type) continue;
      throw new Error(
        `There is no item type \`${item.type}\`. The types are ${types.map(type => type.type).join(', ')}.`,
      );
    }
    if (!knownScenes.has(item.scene)) {
      throw new Error(
        `There is no scene named \`${item.scene}\`. The scenes are ${[...knownScenes].join(', ')}.`,
      );
    }
    checkValues(item, type, changed(item.values ?? {}, old?.values), '');
    const oldKeyframes = new Map(
      (old?.keyframes ?? []).map(keyframe => [keyframe.id, keyframe]),
    );
    for (const keyframe of item.keyframes ?? []) {
      checkValues(
        item,
        type,
        changed(keyframe.values, oldKeyframes.get(keyframe.id)?.values),
        ' in a keyframe',
      );
    }
  }
}
