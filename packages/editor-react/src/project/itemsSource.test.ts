import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { ids, item, memoryStore } from '../testing/fixtures';
import { createItemsSource } from './itemsSource';

let count = 0;
let project = '';
const disposers: (() => void)[] = [];

function open(store?: Parameters<typeof createItemsSource>[1]) {
  const source = createItemsSource(project, store);
  disposers.push(() => source.dispose());
  return source;
}

const saved = (name = project) =>
  JSON.parse(
    localStorage.getItem(`motion-canvas-editor:items:${name}`) ?? '[]',
  );
const unsent = (name = project) =>
  JSON.parse(
    localStorage.getItem(`motion-canvas-editor:unsaved:${name}`) ?? 'null',
  );
const settled = (source: { status(): string }) =>
  expect.poll(() => source.status(), { timeout: 3000 }).toBe('saved');

beforeEach(() => {
  localStorage.clear();
  project = `test-${++count}`;
});

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose());
  vi.restoreAllMocks();
});

describe('without a store', () => {
  it('keeps items in the browser', async () => {
    const source = open();
    const listener = vi.fn();
    source.subscribe(listener);
    expect(source.status()).toBe('local');
    source.write([item('a'), item('b')]);
    expect(ids(source.items())).toEqual(['a', 'b']);
    expect(listener).toHaveBeenCalled();
    await expect.poll(() => ids(saved())).toEqual(['a', 'b']);
  });

  it('opens with what the browser kept', () => {
    open().write([item('a'), item('b')]);
    disposers.splice(0).forEach(dispose => dispose());
    const reopened = open();
    expect(ids(reopened.items())).toEqual(['a', 'b']);
    reopened.write([item('b'), item('a', { x: 1 })]);
    expect(reopened.items()).toEqual([item('b'), item('a', { x: 1 })]);
  });
});

describe('with a store', () => {
  it('shows the browser copy at once, then the saved one', async () => {
    localStorage.setItem(
      `motion-canvas-editor:items:${project}`,
      JSON.stringify([item('cached')]),
    );
    const remote = memoryStore([item('a'), item('b')]);
    const source = open(remote.store);
    expect(source.status()).toBe('loading');
    expect(ids(source.items())).toEqual(['cached']);
    await settled(source);
    expect(ids(source.items())).toEqual(['a', 'b']);
    await expect.poll(() => ids(saved())).toEqual(['a', 'b']);
  });

  it('sends quick edits as one batch of operations', async () => {
    const remote = memoryStore([item('a'), item('b'), item('c')]);
    const source = open(remote.store);
    await settled(source);
    source.write([item('a', { x: 1 }), item('b'), item('c')]);
    source.write([item('a', { x: 2 }), item('c')]);
    expect(source.status()).toBe('saving');
    await expect.poll(() => Object.keys(unsent() ?? {})).toEqual(['a', 'b']);
    await settled(source);
    expect(remote.applied).toEqual([
      [
        { op: 'remove', id: 'b' },
        { op: 'put', item: item('a', { x: 2 }), index: 0 },
      ],
    ]);
    expect(remote.items()).toEqual([item('a', { x: 2 }), item('c')]);
    await expect.poll(() => unsent()).toBeNull();
  });

  it('keeps showing its own saved edits when the store only reports others', async () => {
    const remote = memoryStore([item('a'), item('b')]);
    const source = open({ ...remote.store, watch: () => () => {} });
    await settled(source);
    source.write([item('a', { x: 5 }), item('b')]);
    source.write([item('a', { x: 9 }), item('b')]);
    await settled(source);
    expect(remote.items()).toEqual([item('a', { x: 9 }), item('b')]);
    expect(source.items()).toEqual([item('a', { x: 9 }), item('b')]);
  });

  it('saves while edits keep coming', async () => {
    const remote = memoryStore([item('a')]);
    const source = open(remote.store);
    await settled(source);
    for (let x = 1; x <= 12; x++) {
      source.write([item('a', { x })]);
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    expect(remote.applied.length).toBeGreaterThan(0);
    await settled(source);
    expect(remote.items()).toEqual([item('a', { x: 12 })]);
    expect(source.items()).toEqual([item('a', { x: 12 })]);
  });

  it('waits until a new item reaches the store', async () => {
    const remote = memoryStore([item('a')]);
    const source = open(remote.store);
    await settled(source);
    source.write([item('a'), item('voiceover')]);
    expect(ids(remote.items())).toEqual(['a']);
    await source.saved();
    expect(ids(remote.items())).toEqual(['a', 'voiceover']);
  });

  it('is saved at once when nothing is waiting', async () => {
    const remote = memoryStore([item('a')]);
    const source = open(remote.store);
    await settled(source);
    await source.saved();
    expect(remote.applied).toEqual([]);
  });

  it('saves new and moved items at their place', async () => {
    const remote = memoryStore([item('a'), item('b'), item('c')]);
    const source = open(remote.store);
    await settled(source);
    source.write([item('c'), item('a'), item('new'), item('b')]);
    await settled(source);
    expect(ids(remote.items())).toEqual(['c', 'a', 'new', 'b']);
    source.write([item('a'), item('new'), item('b'), item('c')]);
    await settled(source);
    expect(ids(remote.items())).toEqual(['a', 'new', 'b', 'c']);
    expect(ids(source.items())).toEqual(['a', 'new', 'b', 'c']);
  });

  it('keeps edits made before the saved copy loads', async () => {
    const remote = memoryStore([item('a')]);
    let finish!: () => void;
    remote.control.loading = new Promise(resolve => (finish = resolve));
    const source = open(remote.store);
    source.write([item('a'), item('early')]);
    expect(ids(source.items())).toEqual(['a', 'early']);
    finish();
    await settled(source);
    expect(ids(remote.items())).toEqual(['a', 'early']);
    expect(ids(source.items())).toEqual(['a', 'early']);
  });

  it('shows changes made elsewhere and skips old revisions', async () => {
    const remote = memoryStore([item('a')]);
    const source = open(remote.store);
    await settled(source);
    remote.publish([item('a'), item('agent')]);
    expect(ids(source.items())).toEqual(['a', 'agent']);
    remote.send({
      document: { schemaVersion: 1, items: [item('old')] },
      rev: 0,
    });
    expect(ids(source.items())).toEqual(['a', 'agent']);
  });

  it('keeps unsent edits on top of changes made elsewhere', async () => {
    const remote = memoryStore([item('a'), item('b')]);
    const source = open(remote.store);
    await settled(source);
    source.write([item('a', { x: 1 }), item('b')]);
    remote.publish([item('a'), item('b', { y: 1 })]);
    expect(source.items()).toEqual([item('a', { x: 1 }), item('b', { y: 1 })]);
    await settled(source);
    expect(remote.items()).toEqual([item('a', { x: 1 }), item('b', { y: 1 })]);
    expect(source.items()).toEqual([item('a', { x: 1 }), item('b', { y: 1 })]);
  });

  it('keeps showing an edit the store refused and saves it later', async () => {
    const remote = memoryStore([item('a'), item('b')]);
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const source = open(remote.store);
    await settled(source);
    remote.control.failApply = true;
    source.write([item('a', { x: 1 })]);
    await expect.poll(() => source.status(), { timeout: 3000 }).toBe('error');
    expect(source.items()).toEqual([item('a', { x: 1 })]);
    await expect.poll(() => Object.keys(unsent() ?? {})).toEqual(['b', 'a']);
    remote.control.failApply = false;
    await settled(source);
    expect(remote.items()).toEqual([item('a', { x: 1 })]);
    expect(source.items()).toEqual([item('a', { x: 1 })]);
    await expect.poll(() => unsent()).toBeNull();
    expect(errors).toHaveBeenCalled();
  });

  it('replays unsent edits after a reload', async () => {
    const remote = memoryStore([item('a'), item('b')]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = open(remote.store);
    await settled(first);
    remote.control.failApply = true;
    first.write([item('a', { x: 1 })]);
    await expect.poll(() => first.status(), { timeout: 3000 }).toBe('error');
    disposers.splice(0).forEach(dispose => dispose());

    remote.control.failApply = false;
    remote.publish([item('a'), item('b'), item('c')]);
    const second = open(remote.store);
    await expect
      .poll(() => remote.items(), { timeout: 3000 })
      .toEqual([item('a', { x: 1 }), item('c')]);
    await settled(second);
    expect(second.items()).toEqual([item('a', { x: 1 }), item('c')]);
    await expect.poll(() => unsent()).toBeNull();
  });

  it('keeps the unsent edits of two tabs on the same project', async () => {
    const remote = memoryStore([item('a'), item('b')]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = open(remote.store);
    const second = open(remote.store);
    await settled(first);
    await settled(second);
    remote.control.failApply = true;
    first.write([item('a', { x: 1 }), item('b')]);
    second.write([item('a'), item('b', { y: 1 })]);
    await expect
      .poll(() => Object.keys(unsent() ?? {}).sort())
      .toEqual(['a', 'b']);
    disposers.splice(0).forEach(dispose => dispose());

    remote.control.failApply = false;
    const reopened = open(remote.store);
    await expect
      .poll(() => remote.items(), { timeout: 3000 })
      .toEqual([item('a', { x: 1 }), item('b', { y: 1 })]);
    await settled(reopened);
    await expect.poll(() => unsent()).toBeNull();
  });

  it('makes room by dropping copies of other projects', async () => {
    localStorage.setItem(
      'motion-canvas-editor:items:other',
      JSON.stringify([item('x')]),
    );
    const remote = memoryStore([item('a')]);
    const source = open(remote.store);
    await settled(source);
    const setItem = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (
      this: Storage,
      key,
      value,
    ) {
      if (localStorage.getItem('motion-canvas-editor:items:other') !== null) {
        throw new DOMException('full', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    });
    source.write([item('a', { x: 1 })]);
    await expect.poll(() => ids(saved())).toEqual(['a']);
    expect(localStorage.getItem('motion-canvas-editor:items:other')).toBeNull();
    await settled(source);
  });

  it('says so when the browser has no room for unsent edits', async () => {
    const remote = memoryStore([item('a')]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const source = open(remote.store);
    await settled(source);
    remote.control.failApply = true;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    source.write([item('a', { x: 1 })]);
    await expect.poll(() => source.status(), { timeout: 3000 }).toBe('unkept');
    remote.control.failApply = false;
    await settled(source);
  });

  it('reports a saved copy it cannot read and never saves over it', async () => {
    const remote = memoryStore();
    remote.control.loading = Promise.resolve();
    remote.store.load = async () => ({
      document: { schemaVersion: 99, items: [] },
      rev: 3,
    });
    const apply = vi.spyOn(remote.store, 'apply');
    const source = open(remote.store);
    await expect.poll(() => source.status()).toBe('error');
    source.write([item('a')]);
    await new Promise(resolve => setTimeout(resolve, 1000));
    expect(apply).not.toHaveBeenCalled();
  });

  it('reports a store that cannot be reached', async () => {
    const remote = memoryStore();
    remote.store.load = () => Promise.reject(new Error('offline'));
    const source = open(remote.store);
    await expect.poll(() => source.status()).toBe('error');
  });

  it('stops watching once disposed', async () => {
    const remote = memoryStore([item('a')]);
    const source = open(remote.store);
    await settled(source);
    expect(remote.watching()).toBe(1);
    disposers.splice(0).forEach(dispose => dispose());
    await expect.poll(() => remote.watching()).toBe(0);
  });
});
