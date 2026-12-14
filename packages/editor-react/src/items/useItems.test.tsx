import { act } from 'react';
import { createRoot } from 'react-dom/client';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import type { ProjectStore } from '../project/store';
import { arrangeItems } from '../actions/arrange';
import { ids, item, memoryStore } from '../testing/fixtures';
import { type ItemsStore, useItems } from './useItems';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let count = 0;
const unmounts: (() => void)[] = [];

function mount(project: string, store?: ProjectStore) {
  const hook = { current: null as unknown as ItemsStore };
  const props = { project, store };
  function Probe() {
    hook.current = useItems(props.project, props.store);
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  unmounts.push(() => act(() => root.unmount()));
  return {
    hook,
    rerender(next: string) {
      props.project = next;
      act(() => root.render(<Probe />));
    },
  };
}

function setup(initial = [item('a'), item('b'), item('c')]) {
  const view = mount(`undo-${++count}`);
  act(() => view.hook.current.run(replaceAll, { items: initial }, { fps: 60 }));
  return view.hook;
}

const replaceAll = {
  name: 'test.replace',
  title: 'Replace',
  description: '',
  apply: (_items: unknown, args: { items: ReturnType<typeof item>[] }) =>
    args.items,
} as unknown as Parameters<ItemsStore['run']>[0];

const step = (hook: { current: ItemsStore }, apply: (s: ItemsStore) => void) =>
  act(() => apply(hook.current));

beforeEach(() => localStorage.clear());
afterEach(() => {
  unmounts.splice(0).forEach(unmount => unmount());
  vi.restoreAllMocks();
});

describe('undo and redo', () => {
  it('takes a change back and makes it again', () => {
    const hook = setup();
    step(hook, s => s.update('b', { name: 'renamed', hidden: true }));
    expect(hook.current.items[1].name).toBe('renamed');
    expect(hook.current.canUndo).toBe(true);
    step(hook, s => s.undo());
    expect(hook.current.items[1]).toEqual(item('b'));
    expect(hook.current.canRedo).toBe(true);
    step(hook, s => s.redo());
    expect(hook.current.items[1].name).toBe('renamed');
    expect(hook.current.canRedo).toBe(false);
  });

  it('brings back removed items at their place', () => {
    const hook = setup();
    step(hook, s => s.removeMany(['a', 'c']));
    expect(ids(hook.current.items)).toEqual(['b']);
    step(hook, s => s.undo());
    expect(ids(hook.current.items)).toEqual(['a', 'b', 'c']);
  });

  it('takes back a move and a split', () => {
    const hook = setup();
    step(hook, s =>
      s.run(arrangeItems, { items: ['a'], to: 'forward' }, { fps: 60 }),
    );
    expect(ids(hook.current.items)).toEqual(['b', 'a', 'c']);
    step(hook, s => s.undo());
    expect(ids(hook.current.items)).toEqual(['a', 'b', 'c']);
    step(hook, s => s.duplicate('b'));
    expect(hook.current.items).toHaveLength(4);
    step(hook, s => s.undo());
    expect(ids(hook.current.items)).toEqual(['a', 'b', 'c']);
  });

  it('duplicates a group as a new group next to it', () => {
    const hook = setup([
      item('a'),
      { ...item('b'), group: 'Group 1' },
      { ...item('c'), group: 'Group 1' },
      item('d'),
    ]);
    let copies: string[] = [];
    step(hook, s => {
      copies = s.duplicateMany(['b', 'c']);
    });
    const items = hook.current.items;
    expect(ids(items)).toEqual(['a', 'b', 'c', ...copies, 'd']);
    expect(items.map(each => each.group)).toEqual([
      undefined,
      'Group 1',
      'Group 1',
      'Group 2',
      'Group 2',
      undefined,
    ]);
  });

  it('makes nothing to undo when nothing changed', () => {
    const hook = setup();
    step(hook, s => s.undo());
    step(hook, s => s.update('b', { name: 'b' }));
    step(hook, s => s.remove('missing'));
    expect(hook.current.canUndo).toBe(false);
  });

  it('undoes quick changes of one kind together', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    const hook = setup();
    step(hook, s => s.update('a', { name: 'x' }));
    now.mockReturnValue(1500);
    step(hook, s => s.update('a', { name: 'xy' }));
    now.mockReturnValue(2000);
    step(hook, s => s.update('a', { name: 'xyz' }));
    now.mockReturnValue(5000);
    step(hook, s => s.update('a', { name: 'later' }));
    step(hook, s => s.update('b', { name: 'other' }));
    step(hook, s => s.undo());
    step(hook, s => s.undo());
    expect(hook.current.items[0].name).toBe('xyz');
    step(hook, s => s.undo());
    expect(hook.current.items[0]).toEqual(item('a'));
    expect(hook.current.canUndo).toBe(true);
  });

  it('never merges into a step that was undone and redone', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    const hook = setup();
    step(hook, s => s.update('a', { name: 'x' }));
    step(hook, s => s.undo());
    step(hook, s => s.redo());
    step(hook, s => s.update('a', { name: 'xy' }));
    step(hook, s => s.undo());
    expect(hook.current.items[0].name).toBe('x');
  });

  it('forgets what was undone once something new changes', () => {
    const hook = setup();
    step(hook, s => s.update('a', { hidden: true }));
    step(hook, s => s.undo());
    step(hook, s => s.update('b', { hidden: true }));
    expect(hook.current.canRedo).toBe(false);
    step(hook, s => s.redo());
    expect(hook.current.items[0].hidden).toBe(false);
  });

  it('keeps the last hundred steps', () => {
    const hook = setup([item('a')]);
    for (let n = 1; n <= 105; n++) {
      step(hook, s => s.update('a', { hidden: n % 2 === 1 }));
    }
    let undone = 0;
    while (hook.current.canUndo) {
      step(hook, s => s.undo());
      undone++;
    }
    expect(undone).toBe(100);
    expect(hook.current.items[0].hidden).toBe(true);
  });

  it('starts a new history in another project', () => {
    const view = mount(`undo-${++count}`);
    step(view.hook, s =>
      s.add(
        { type: 'rect', defaults: {}, label: 'Rect' } as never,
        'main',
        'front',
      ),
    );
    expect(view.hook.current.canUndo).toBe(true);
    view.rerender(`undo-${++count}`);
    expect(view.hook.current.canUndo).toBe(false);
    expect(view.hook.current.items).toEqual([]);
  });
});

describe('copies', () => {
  it('duplicates items next to their originals in one step', () => {
    const hook = setup();
    let copies: string[] = [];
    step(hook, s => (copies = s.duplicateMany(['a', 'c'])));
    expect(ids(hook.current.items)).toEqual([
      'a',
      copies[0],
      'b',
      'c',
      copies[1],
    ]);
    step(hook, s => s.undo());
    expect(ids(hook.current.items)).toEqual(['a', 'b', 'c']);
  });

  it('pastes items into a scene with new ids', () => {
    const hook = setup();
    let pasted: string[] = [];
    step(hook, s => (pasted = s.paste([item('b')], 'other')));
    const copy = hook.current.items.at(-1)!;
    expect(copy.id).toBe(pasted[0]);
    expect(copy.id).not.toBe('b');
    expect(copy.scene).toBe('other');
  });

  it('says which items undo and redo brought back', () => {
    const hook = setup();
    step(hook, s => s.removeMany(['b']));
    let restored: string[] = [];
    step(hook, s => (restored = s.undo()));
    expect(restored).toEqual(['b']);
  });
});

describe('undo with a store', () => {
  async function connected() {
    const remote = memoryStore([item('a'), item('b'), item('c')]);
    const { hook } = mount(`synced-${++count}`, remote.store);
    await expect.poll(() => hook.current.sync).toBe('saved');
    return { hook, remote };
  }

  it('saves what undo brings back', async () => {
    const { hook, remote } = await connected();
    step(hook, s => s.remove('b'));
    step(hook, s => s.undo());
    await expect.poll(() => hook.current.sync, { timeout: 3000 }).toBe('saved');
    expect(ids(remote.items())).toEqual(['a', 'b', 'c']);
  });

  it('keeps changes made elsewhere and their order', async () => {
    const { hook, remote } = await connected();
    step(hook, s => s.update('b', { name: 'mine' }));
    await expect.poll(() => hook.current.sync, { timeout: 3000 }).toBe('saved');
    act(() => {
      remote.publish([
        item('agent'),
        ...remote.items().slice(0, 2),
        item('c', { x: 9 }),
      ]);
    });
    expect(ids(hook.current.items)).toEqual(['agent', 'a', 'b', 'c']);
    step(hook, s => s.undo());
    expect(hook.current.items).toEqual([
      item('agent'),
      item('a'),
      item('b'),
      item('c', { x: 9 }),
    ]);
    step(hook, s => s.redo());
    expect(ids(hook.current.items)).toEqual(['agent', 'a', 'b', 'c']);
    expect(hook.current.items[2].name).toBe('mine');
  });

  it('brings a removed item back next to its neighbour after others were added', async () => {
    const { hook, remote } = await connected();
    step(hook, s => s.remove('c'));
    await expect.poll(() => hook.current.sync, { timeout: 3000 }).toBe('saved');
    act(() => {
      remote.publish([item('x'), item('y'), ...remote.items()]);
    });
    step(hook, s => s.undo());
    expect(ids(hook.current.items)).toEqual(['x', 'y', 'a', 'b', 'c']);
  });
});
