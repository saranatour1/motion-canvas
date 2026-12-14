import {
  type Collection,
  type PendingMutation,
  type SyncConfig,
  type Transaction,
  createCollection,
  createPacedMutations,
  createTransaction,
  throttleStrategy,
  localOnlyCollectionOptions,
} from '@tanstack/db';
import type { EditorItem } from '../items/types';
import { parseItems, parseProjectDocument } from './document';
import { type ItemOperation, applyOperations, diffItems } from './operations';
import type { ProjectStore, StoredProject } from './store';
import { reportError } from '../report';

export type SyncStatus =
  | 'local'
  | 'loading'
  | 'saving'
  | 'saved'
  | 'unkept'
  | 'error';

type Row = {
  id: string;
  order: number;
  item: EditorItem;
};

type Outbox = Record<string, ItemOperation<EditorItem>>;

type Update = (stored: unknown) => unknown;

interface Pending {
  update: Update;
  done: ((kept: boolean) => void)[];
  keep: string | null;
}

const SAVE_DELAY = 1000;
const STORE_DELAY = 250;
const RETRY_DELAYS = [1000, 2000, 5000, 10000, 30000];

const SNAPSHOT_PREFIX = 'motion-canvas-editor:items:';
const snapshotKey = (project: string) => `${SNAPSHOT_PREFIX}${project}`;
const outboxKey = (project: string) =>
  `motion-canvas-editor:unsaved:${project}`;

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

function parseStored(key: string): unknown {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? null : JSON.parse(stored);
  } catch {
    return null;
  }
}

function readJson(key: string): unknown {
  if (unstored.has(key)) storeNow();
  return parseStored(key);
}

function setStored(key: string, text: string | null) {
  try {
    if (text === null) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}

function dropCopies(keep: string) {
  try {
    const copies = Object.keys(localStorage).filter(
      key => key !== keep && key.startsWith(SNAPSHOT_PREFIX),
    );
    copies.forEach(key => localStorage.removeItem(key));
    return copies.length > 0;
  } catch {
    return false;
  }
}

function writeJson(key: string, value: unknown, keep: string | null) {
  const text = value === null ? null : JSON.stringify(value);
  return (
    setStored(key, text) ||
    (keep !== null && dropCopies(keep) && setStored(key, text))
  );
}

const unstored = new Map<string, Pending>();
let storing: ReturnType<typeof setTimeout> | undefined;

function storeNow() {
  clearTimeout(storing);
  storing = undefined;
  const pending = [...unstored];
  unstored.clear();
  for (const [key, { update, done, keep }] of pending) {
    const kept = writeJson(key, update(parseStored(key)), keep);
    done.forEach(report => report(kept));
  }
}

function storeSoon(
  key: string,
  update: Update,
  {
    done,
    keep = null,
  }: { done?: (kept: boolean) => void; keep?: string | null } = {},
) {
  const before = unstored.get(key);
  unstored.set(key, {
    update: before ? stored => update(before.update(stored)) : update,
    done: [...(before?.done ?? []), ...(done ? [done] : [])],
    keep: keep ?? before?.keep ?? null,
  });
  storing ??= setTimeout(storeNow, STORE_DELAY);
}

function mergeOutbox(stored: unknown, put: Outbox, sent: Outbox) {
  const next: Outbox = {
    ...(stored && typeof stored === 'object' ? (stored as Outbox) : {}),
    ...put,
  };
  for (const [id, operation] of Object.entries(sent)) {
    if (same(next[id], operation)) delete next[id];
  }
  return Object.keys(next).length > 0 ? next : null;
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', storeNow);
}

function storedItems(project: StoredProject | null): EditorItem[] | null {
  if (!project) return [];
  return parseProjectDocument(project.document)?.items ?? null;
}

const toRows = (items: EditorItem[]): Row[] =>
  items.map((item, order) => ({ id: item.id, order, item }));

function sorted(rows: Iterable<Row>): EditorItem[] {
  return [...rows]
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    .map(row => row.item);
}

function keptIndexes(orders: (number | undefined)[]): Set<number> {
  const tails: number[] = [];
  const previous: number[] = [];
  orders.forEach((order, index) => {
    if (order === undefined) return;
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (orders[tails[middle]]! < order) low = middle + 1;
      else high = middle;
    }
    previous[index] = low > 0 ? tails[low - 1] : -1;
    tails[low] = index;
  });
  const kept = new Set<number>();
  for (let at = tails.at(-1) ?? -1; at >= 0; at = previous[at]) kept.add(at);
  return kept;
}

function ordersFor(next: EditorItem[], current: Map<string, Row>): number[] {
  const old = next.map(item => current.get(item.id)?.order);
  const kept = keptIndexes(old);
  const result = old.map((order, index) => (kept.has(index) ? order! : NaN));
  for (let start = 0; start < result.length;) {
    if (!Number.isNaN(result[start])) {
      start++;
      continue;
    }
    let end = start;
    while (end < result.length && Number.isNaN(result[end])) end++;
    const count = end - start;
    const low = start > 0 ? result[start - 1] : (result[end] ?? 0) - count - 1;
    const high = end < result.length ? result[end] : low + count + 1;
    const step = (high - low) / (count + 1);
    for (let index = start; index < end; index++) {
      result[index] = low + step * (index - start + 1);
    }
    start = end;
  }
  const crowded = result.some(
    (order, index) => index > 0 && order - result[index - 1] < 1e-6,
  );
  return crowded ? next.map((_, index) => index) : result;
}

function writeRows(collection: Collection<Row, string>, next: EditorItem[]) {
  const current = new Map([...collection.values()].map(row => [row.id, row]));
  const changed = new Set(
    diffItems(sorted(current.values()), next).flatMap(operation =>
      operation.op === 'put' ? [operation.item.id] : [],
    ),
  );
  const orders = ordersFor(next, current);
  const kept = new Set(next.map(item => item.id));
  const gone = [...current.keys()].filter(id => !kept.has(id));
  if (gone.length > 0) collection.delete(gone);
  next.forEach((item, index) => {
    const row = current.get(item.id);
    const order = orders[index];
    if (!row) collection.insert({ id: item.id, order, item });
    else if (row.order !== order || changed.has(item.id)) {
      collection.update(item.id, draft => {
        draft.order = order;
        draft.item = item as typeof draft.item;
      });
    }
  });
}

interface ItemsSource {
  items(): EditorItem[];
  write(next: EditorItem[]): void;
  subscribe(listener: () => void): () => void;
  status(): SyncStatus;
  saved(): Promise<void>;
  dispose(): void;
}

export function createItemsSource(
  project: string,
  store?: ProjectStore,
): ItemsSource {
  const listeners = new Set<() => void>();
  let snapshot = parseItems(readJson(snapshotKey(project))) ?? [];
  let status: SyncStatus = store ? 'loading' : 'local';
  let unkept = false;
  const notify = () => listeners.forEach(listener => listener());
  const setStatus = (next: SyncStatus) => {
    status = next;
    notify();
  };
  const kept = (stored: boolean) => {
    if (stored !== unkept) return;
    unkept = !stored;
    if (unkept) {
      reportError('store', new Error('This browser has no room for changes.'));
    }
    notify();
  };
  const keep = store ? snapshotKey(project) : null;

  const stored = readJson(outboxKey(project));
  const legacy = stored === 1;
  const outbox: Outbox = legacy ? {} : ((stored as Outbox | null) ?? {});
  let confirm: (operations: ItemOperation<EditorItem>[]) => void = () => {};
  const local = store
    ? null
    : createCollection(
        localOnlyCollectionOptions<Row, string>({
          id: `items:${project}`,
          getKey: row => row.id,
          initialData: toRows(snapshot),
        }),
      );
  const collection: Collection<Row, string> =
    local ??
    createCollection<Row, string>({
      id: `items:${project}`,
      getKey: row => row.id,
      startSync: true,
      sync: { rowUpdateMode: 'full', sync: params => syncFromStore(params) },
    });

  let resolveLoaded!: () => void;
  let rejectLoaded!: (error: unknown) => void;
  const loaded = new Promise<void>((resolve, reject) => {
    resolveLoaded = resolve;
    rejectLoaded = reject;
  });
  loaded.catch(() => {});
  let stopWatching: (() => void) | undefined;

  function syncFromStore({
    begin,
    write,
    commit,
    markReady,
  }: Parameters<SyncConfig<Row, string>['sync']>[0]) {
    let synced = new Map<string, Row>();
    let rev = -1;
    let live = true;
    const replace = (items: EditorItem[]) => {
      const next = new Map(toRows(items).map(row => [row.id, row]));
      begin();
      for (const id of synced.keys()) {
        if (!next.has(id)) write({ type: 'delete', key: id });
      }
      for (const [id, row] of next) {
        const before = synced.get(id);
        if (!before) write({ type: 'insert', value: row });
        else if (before.order !== row.order || !same(before.item, row.item)) {
          write({ type: 'update', value: row });
        }
      }
      commit();
      synced = next;
    };
    replace(snapshot);
    markReady();
    confirm = operations =>
      replace(applyOperations(sorted(synced.values()), operations));
    store!.load(project).then(
      saved => {
        if (!live) return;
        const remote = storedItems(saved);
        if (!remote) {
          rejectLoaded(
            new Error(`The saved copy of ${project} can't be read.`),
          );
          setStatus('error');
          return;
        }
        rev = saved?.rev ?? -1;
        const pending = legacy
          ? diffItems(remote, snapshot)
          : Object.values(outbox);
        replace(remote);
        resolveLoaded();
        setStatus(open.size > 0 ? 'saving' : 'saved');
        if (pending.length > 0) source.write(applyOperations(remote, pending));
        stopWatching = store!.watch?.(project, changed => {
          const items = storedItems(changed);
          if (!live || !items || (changed?.rev ?? -1) <= rev) return;
          rev = changed!.rev;
          replace(items);
        });
      },
      error => {
        if (!live) return;
        rejectLoaded(error);
        setStatus('error');
      },
    );
    return () => {
      live = false;
      stopWatching?.();
    };
  }

  const open = new Set<Transaction<Row>>();
  let sending = Promise.resolve();

  let disposed = false;
  const applyUntilSaved = async (operations: ItemOperation<EditorItem>[]) => {
    for (let attempt = 0; ; attempt++) {
      try {
        await store!.apply(project, operations);
        if (attempt > 0) setStatus('saving');
        return;
      } catch (error) {
        if (disposed) throw error;
        reportError('save', error);
        setStatus('error');
        const wait = RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)];
        await new Promise(resolve => setTimeout(resolve, wait));
      }
    }
  };

  const send = async (mutations: PendingMutation<Row>[]) => {
    await loaded;
    const visible = sorted(collection.values());
    const index = new Map(visible.map((item, at) => [item.id, at]));
    const operations: ItemOperation<EditorItem>[] = [
      ...mutations
        .filter(mutation => mutation.type === 'delete')
        .map(mutation => ({ op: 'remove' as const, id: mutation.key })),
      ...mutations
        .filter(mutation => mutation.type !== 'delete')
        .map(mutation => ({
          op: 'put' as const,
          item: mutation.modified.item,
          index: index.get(mutation.key) ?? visible.length,
        }))
        .sort((a, b) => a.index - b.index),
    ];
    await applyUntilSaved(operations);
    confirm(operations);
    const sent: Outbox = {};
    for (const operation of operations) {
      const id = operation.op === 'put' ? operation.item.id : operation.id;
      sent[id] = operation;
      if (same(outbox[id], operation)) delete outbox[id];
    }
    keepUnsent({}, sent);
  };

  const keepUnsent = (put: Outbox, sent: Outbox = {}) =>
    storeSoon(outboxKey(project), stored => mergeOutbox(stored, put, sent), {
      done: kept,
      keep,
    });

  const save = store
    ? createPacedMutations<EditorItem[], Row>({
        onMutate: next => writeRows(collection, next),
        mutationFn: ({ transaction }) => {
          const run = sending.then(() => send(transaction.mutations));
          sending = run.catch(() => {});
          return run;
        },
        strategy: throttleStrategy({ wait: SAVE_DELAY, trailing: true }),
      })
    : null;

  const track = (transaction: Transaction<Row>) => {
    if (open.has(transaction)) return;
    open.add(transaction);
    setStatus('saving');
    transaction.when('settled').then(
      () => {
        open.delete(transaction);
        if (open.size === 0 && status === 'saving') setStatus('saved');
      },
      error => {
        open.delete(transaction);
        reportError('save', error);
        setStatus('error');
      },
    );
  };

  const show = (items: EditorItem[]) => {
    snapshot = items;
    storeSoon(snapshotKey(project), () => items, {
      done: local ? kept : undefined,
      keep,
    });
    notify();
  };
  const changes = collection.subscribeChanges(() =>
    show(sorted(collection.values())),
  );

  const source: ItemsSource = {
    items: () => snapshot,
    write(next) {
      if (local) {
        const transaction = createTransaction({
          mutationFn: async ({ transaction }) =>
            local.utils.acceptMutations(transaction),
        });
        transaction.mutate(() => writeRows(collection, next));
        show(next);
        return;
      }
      const put: Outbox = {};
      for (const operation of diffItems(snapshot, next)) {
        put[operation.op === 'put' ? operation.item.id : operation.id] =
          operation;
      }
      Object.assign(outbox, put);
      keepUnsent(put);
      track(save!(next));
      show(next);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    status: () =>
      unkept && status !== 'saved' && status !== 'loading' ? 'unkept' : status,
    async saved() {
      await Promise.allSettled(
        [...open].map(transaction => transaction.when('settled')),
      );
    },
    dispose() {
      disposed = true;
      storeNow();
      changes.unsubscribe();
      listeners.clear();
      void Promise.allSettled(
        [...open].map(transaction => transaction.when('settled')),
      ).then(() => collection.cleanup({ dependents: true }).catch(() => {}));
    },
  };
  return source;
}
