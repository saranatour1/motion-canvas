import {
  type ItemOperation,
  applyOperations,
} from '@motion-canvas/editor-react/operations';
import {ConvexError, type Infer, v} from 'convex/values';
import {MAX_PROJECT_LENGTH} from './limits';

// The project document and the operations that change it. The operations are
// the editor's own (`@motion-canvas/editor-react/operations`), so a change
// made here means the same as one made in the browser.

/** The version of the document this backend writes. Keep it in step with the editor. */
export const PROJECT_SCHEMA_VERSION = 1;

/**
 * The document as stored. Items are the editor's to shape: this backend
 * only relies on each having a string `id`.
 */
export const vProjectDocument = v.object({
  schemaVersion: v.number(),
  items: v.array(v.any()),
});

export type ProjectDocument = Infer<typeof vProjectDocument>;

/** One change to the items: the editor's `ItemOperation`. */
export const vItemOperation = v.union(
  v.object({op: v.literal('put'), item: v.any(), index: v.number()}),
  v.object({op: v.literal('remove'), id: v.string()}),
);

type Item = {id: string};

/** Reads a stored document, including one saved as JSON text. */
export function readDocument(
  stored: string | ProjectDocument | undefined,
): ProjectDocument {
  if (stored === undefined) {
    return {schemaVersion: PROJECT_SCHEMA_VERSION, items: []};
  }
  if (typeof stored !== 'string') return stored;
  const parsed: unknown = JSON.parse(stored);
  // Before version 1, the editor kept a bare list of items.
  if (Array.isArray(parsed)) {
    return {schemaVersion: PROJECT_SCHEMA_VERSION, items: parsed};
  }
  return parsed as ProjectDocument;
}

/**
 * Applies operations to a document. Refuses ones that would leave it
 * unreadable or too large, and documents from a newer editor.
 */
export function applyToDocument(
  document: ProjectDocument,
  operations: Infer<typeof vItemOperation>[],
): ProjectDocument {
  if (document.schemaVersion > PROJECT_SCHEMA_VERSION) {
    throw new ConvexError(
      'This project was saved by a newer editor. Reload to update.',
    );
  }
  for (const operation of operations) {
    if (operation.op === 'put' && typeof operation.item?.id !== 'string') {
      throw new ConvexError('Every item needs a string id.');
    }
  }
  const items = applyOperations(
    document.items as Item[],
    operations as ItemOperation<Item>[],
  );
  const next = {schemaVersion: PROJECT_SCHEMA_VERSION, items};
  if (JSON.stringify(next).length > MAX_PROJECT_LENGTH) {
    throw new ConvexError('The project is too large to save.');
  }
  return next;
}
