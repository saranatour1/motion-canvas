import type { EditorItem } from './types';

export const SCRIPT_TYPE = 'script';

export const SCRIPT_PART_TYPE = 'scriptPart';

export function scriptParts(text: string) {
  return text
    .split(/^\s*(?:-{3,}\s*)?$/m)
    .map(part => part.trim())
    .filter(part => part !== '');
}

export function sceneScript(items: readonly EditorItem[], scene: string) {
  return items.find(item => item.type === SCRIPT_TYPE && item.scene === scene);
}
