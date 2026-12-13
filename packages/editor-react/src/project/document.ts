import { parseKeyframes } from '../items/keyframes';
import type { EditorItem } from '../items/types';

/**
 * The version of {@link ProjectDocument} this editor writes. Raise it when the
 * shape changes, and teach {@link parseProjectDocument} to read the old one.
 */
export const PROJECT_SCHEMA_VERSION = 1;

/** Everything the editor saves for a project. */
export interface ProjectDocument {
  schemaVersion: number;
  items: EditorItem[];
}

function parseClip(stored: unknown): EditorItem['clip'] {
  const clip = stored as { start?: unknown; end?: unknown } | null;
  if (
    !clip ||
    typeof clip.start !== 'number' ||
    typeof clip.end !== 'number' ||
    !(clip.end > clip.start)
  ) {
    return undefined;
  }
  return { start: clip.start, end: clip.end };
}

/** Keeps the stored items that have the fields every item needs. */
export function parseItems(stored: unknown): EditorItem[] | null {
  if (!Array.isArray(stored)) return null;
  return stored
    .filter(
      (item): item is EditorItem =>
        !!item &&
        typeof item.id === 'string' &&
        typeof item.type === 'string' &&
        typeof item.scene === 'string' &&
        typeof item.values === 'object',
    )
    .map(item => ({
      ...item,
      keyframes: parseKeyframes(item.keyframes),
      clip: parseClip(item.clip),
    }));
}

/**
 * Reads a saved project, from any version this editor knows.
 *
 * @returns `null` when it isn't a project, or was written by a newer editor,
 *          so that it is never saved over.
 */
export function parseProjectDocument(stored: unknown): ProjectDocument | null {
  // Before version 1, the browser kept a bare list of items.
  if (Array.isArray(stored)) {
    const items = parseItems(stored);
    return items && { schemaVersion: PROJECT_SCHEMA_VERSION, items };
  }
  const document = stored as {
    schemaVersion?: unknown;
    items?: unknown;
  } | null;
  if (
    !document ||
    typeof document.schemaVersion !== 'number' ||
    document.schemaVersion > PROJECT_SCHEMA_VERSION
  ) {
    return null;
  }
  const items = parseItems(document.items);
  return items && { schemaVersion: PROJECT_SCHEMA_VERSION, items };
}
