import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { BoardIssue, TaskBoard } from '../../project/board';
import type { AgentCheckpoint } from '../../project/store';
import { ActivityPanel } from './ActivityPanel';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

const checkpoint = (
  id: string,
  status: AgentCheckpoint['status'],
  extra: Partial<AgentCheckpoint> = {},
): AgentCheckpoint => ({
  id,
  group: 'Polish the launch video',
  name: `Step ${id}`,
  task: `Do step ${id}`,
  status,
  ...extra,
});

const issue = (extra: Partial<BoardIssue>): BoardIssue => ({
  id: 'i1',
  number: 1,
  title: 'Make the title red',
  status: 'todo',
  project: 'Launch',
  by: { kind: 'person', name: 'Ada' },
  updatedAt: 0,
  ...extra,
});

function mount(list: AgentCheckpoint[], issues: BoardIssue[] = []) {
  const retry = vi.fn(() => Promise.resolve());
  const add = vi.fn(() => Promise.resolve());
  const onOpen = vi.fn();
  const board: TaskBoard = {
    issues,
    team: [],
    videos: ['Launch'],
    history: () => Promise.resolve([]),
    add,
    change: () => Promise.resolve(),
    remove: () => Promise.resolve(),
  };
  const restore = vi.fn(() => Promise.resolve());
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ActivityPanel
        board={{ board, video: 'Launch', onOpen }}
        checkpoints={{ list, retry }}
        entries={[
          {
            rev: 4,
            by: 'Agent 2',
            at: Date.UTC(2026, 0, 1, 9, 30),
            via: { app: 'Claude', tool: 'set_keyframes' },
            items: [],
          },
          { rev: 3, by: 'Agent 1', at: 0, items: [] },
        ]}
        history={{ diff: () => Promise.resolve(null), restore }}
        items={[]}
        onSelect={() => {}}
        selectedId={null}
      />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return { host, retry, restore, add, onOpen };
}

const click = (element: Element | null | undefined) =>
  act(() => (element as HTMLElement).click());
const button = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('button')].find(b => b.textContent === text);

describe('agent checkpoints in the Activity tab', () => {
  it('shows how far the job got and who is on what', () => {
    const { host } = mount([
      checkpoint('1', 'done', {
        claimedBy: 'Agent 1',
        result: '52 cues',
        rev: 3,
      }),
      checkpoint('2', 'claimed', { claimedBy: 'Agent 2', scene: 'Intro' }),
      checkpoint('3', 'failed', { result: 'No clear background' }),
      checkpoint('4', 'open'),
    ]);
    expect(host.querySelector('h4')?.textContent).toBe(
      'Polish the launch video',
    );
    expect([...host.querySelectorAll('h3')].map(h => h.textContent)).toContain(
      '1 agent working',
    );
    expect(host.textContent).toContain('1 of 4 checkpoints done · 1 failed');
    expect(host.textContent).toContain('Agent 1 · 52 cues');
    expect(host.textContent).toContain('Waiting for an agent');
    expect(host.textContent).toContain('Step 2WorkingAgent 2 ·');
  });

  it("asks the agents through the board and lists this video's issues", async () => {
    const { host, add, onOpen } = mount(
      [],
      [
        issue({
          id: 'i2',
          number: 2,
          title: 'Fix the logo',
          review: 'needed',
          rounds: 2,
        }),
        issue({ id: 'i3', number: 3, title: 'Old', status: 'done' }),
        issue({ id: 'i4', number: 4, title: 'Elsewhere', project: 'Other' }),
      ],
    );
    const open = host.querySelector('[aria-label="Open issues"]')!;
    expect(open.textContent).toBe('Fix the logoNeeds re-review');
    const box = host.querySelector('textarea')!;
    const setValue = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'value',
    )!.set!;
    act(() => {
      setValue.call(box, 'Also make the title red');
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => button(host, 'Ask')!.click());
    expect(add).toHaveBeenCalledWith([
      {
        title: 'Also make the title red',
        project: 'Launch',
        assignee: { kind: 'agent', name: 'Any agent' },
      },
    ]);
    expect(box.value).toBe('');
    click(open.querySelector('button'));
    expect(onOpen).toHaveBeenCalledWith('i2');
  });

  it('retries a failed checkpoint', () => {
    const { host, retry } = mount([checkpoint('3', 'failed')]);
    click(button(host, 'Retry'));
    expect(retry).toHaveBeenCalledWith('3');
  });

  it('takes the project back to a finished checkpoint', async () => {
    const { host, restore } = mount([
      checkpoint('1', 'done', { claimedBy: 'Agent 1', rev: 3 }),
    ]);
    click(host.querySelector('[aria-expanded="false"]'));
    expect(host.textContent).toContain('Do step 1');
    click(button(host, 'Go back to here'));
    expect(host.textContent).toContain('This undoes the 1 change after it');
    await act(async () => button(host, 'Go back')!.click());
    expect(restore).toHaveBeenCalledWith(3);
  });
});
