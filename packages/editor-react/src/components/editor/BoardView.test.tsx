import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { BoardIssue, TaskBoard } from '../../project/board';
import { BoardView } from './BoardView';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

const ada = { kind: 'person' as const, id: 'u1', name: 'Ada' };

const issue = (extra: Partial<BoardIssue> & { id: string }): BoardIssue => ({
  number: Number(extra.id.slice(1)),
  title: `Issue ${extra.id}`,
  status: 'todo',
  by: ada,
  updatedAt: 0,
  ...extra,
});

function mount(issues: BoardIssue[], focus?: string) {
  const change = vi.fn(() => Promise.resolve());
  const add = vi.fn(() => Promise.resolve());
  const board: TaskBoard = {
    issues,
    team: [ada, { kind: 'agent', name: 'Any agent' }],
    videos: ['Launch', 'Teaser'],
    history: () =>
      Promise.resolve([
        {
          id: 'e1',
          by: ada,
          at: Date.now(),
          kind: 'status',
          from: 'todo',
          to: 'in_progress',
        },
      ]),
    add,
    change,
    remove: () => Promise.resolve(),
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(<BoardView board={board} focus={focus} onClose={() => {}} />),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, change, add };
}

const button = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('button')].find(b => b.textContent === text);
const column = (host: HTMLElement, label: string) =>
  host.querySelector(`section[aria-label="${label}"]`)!;

describe('board', () => {
  it('puts issues in columns by status, with sub-issues and reviews', () => {
    const { host } = mount([
      issue({ id: 'i3', parent: 'i1', status: 'done' }),
      issue({ id: 'i2', status: 'in_progress', review: 'needed', rounds: 2 }),
      issue({ id: 'i1', project: 'Launch' }),
    ]);
    expect(column(host, 'To do').textContent).toContain('Issue i1');
    expect(column(host, 'To do').textContent).toContain('1/1 sub-issues');
    expect(column(host, 'In progress').textContent).toContain(
      'Needs re-review',
    );
    expect(column(host, 'Done').textContent).toContain('in #1');
    expect(button(host, 'Needs review · 1')).toBeDefined();
  });

  it('moves many issues at once', () => {
    const { host, change } = mount([issue({ id: 'i2' }), issue({ id: 'i1' })]);
    for (const box of host.querySelectorAll<HTMLInputElement>(
      'input[type="checkbox"]',
    )) {
      act(() => box.click());
    }
    expect(host.textContent).toContain('2 selected');
    act(() => button(host, 'Ask for review')!.click());
    expect(change).toHaveBeenCalledWith([
      { id: 'i1', review: 'needed' },
      { id: 'i2', review: 'needed' },
    ]);
  });

  it('approves a review, which merges its draft', async () => {
    const { host, change } = mount(
      [
        issue({
          id: 'i1',
          project: 'Launch',
          review: 'reviewing',
          draft: 'Launch~red',
        }),
      ],
      'i1',
    );
    await act(() => Promise.resolve());
    expect(host.textContent).toContain('Its changes wait in the draft');
    expect(host.textContent).toContain(
      'Ada moved it from To do to In progress',
    );
    act(() => button(host, 'Approve and merge')!.click());
    expect(change).toHaveBeenCalledWith([{ id: 'i1', review: 'approved' }]);
  });
});
