/**
 * Fonts added to a project, kept in the browser's IndexedDB so that font
 * files, which can be large, don't fill up local storage.
 */
export interface StoredFont {
  id: string;
  project: string;
  /** The family name the font is registered under. */
  family: string;
  /** The name of the font file, shown in the list. */
  fileName: string;
  /** The font file, for a font added from a file. */
  data?: ArrayBuffer;
  /** Where the font file is, for a font added from a URL. */
  url?: string;
}

const DATABASE = 'motion-canvas-editor';
const STORE = 'fonts';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore(STORE, { keyPath: 'id' });
      store.createIndex('project', 'project');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const database = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(
        database.transaction(STORE, mode).objectStore(STORE),
      );
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    database.close();
  }
}

export function listFonts(project: string) {
  return run<StoredFont[]>('readonly', store =>
    store.index('project').getAll(project),
  );
}

export async function saveFont(font: StoredFont): Promise<void> {
  await run('readwrite', store => store.put(font));
}

export async function deleteFont(id: string): Promise<void> {
  await run('readwrite', store => store.delete(id));
}
