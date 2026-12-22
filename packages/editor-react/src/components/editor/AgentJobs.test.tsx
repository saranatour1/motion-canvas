import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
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

function mount(list: AgentCheckpoint[]) {
  const retry = vi.fn(() => Promise.resolve());
  const ask = vi.fn(() => Promise.resolve());
  const cancel = vi.fn(() => Promise.resolve());
  const restore = vi.fn(() => Promise.resolve());
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ActivityPanel
        checkpoints={{ list, retry, ask, cancel }}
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
  return { host, retry, restore, ask, cancel };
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
    expect(host.querySelector('h3')?.textContent).toBe('1 agent working');
    expect(host.textContent).toContain('1 of 4 checkpoints done · 1 failed');
    expect(host.textContent).toContain('Agent 1 · 52 cues');
    expect(host.textContent).toContain('Waiting for an agent');
    expect(host.textContent).toContain('Step 2WorkingAgent 2 ·');
  });

  it('sends an ask to the agents and cancels one nobody took', async () => {
    const { host, ask, cancel } = mount([
      checkpoint('5', 'open', { group: 'Asks from the editor', ask: true }),
    ]);
    expect(host.textContent).toContain(
      'Goes to the next agent that works on this project',
    );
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
    expect(ask).toHaveBeenCalledWith('Also make the title red');
    expect(box.value).toBe('');
    click(button(host, 'Cancel'));
    expect(cancel).toHaveBeenCalledWith('5');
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
