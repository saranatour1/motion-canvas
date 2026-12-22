import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type {
  ActivityEntry,
  AgentCheckpoint,
  AgentStep,
} from '../../project/store';
import { ActivityPanel } from './ActivityPanel';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: (() => void)[] = [];
afterEach(() => {
  unmounts.splice(0).forEach(unmount => unmount());
  vi.useRealTimers();
});

const NOW = Date.UTC(2026, 11, 22, 15, 0);

const step = (
  id: string,
  agent: string,
  tool: string,
  ago: number,
  extra: Partial<AgentStep> = {},
): AgentStep => ({
  id,
  at: NOW - ago,
  tool,
  kind: 'edit',
  agent,
  app: 'Claude',
  status: 'done',
  durationMs: 400,
  ...extra,
});

function mount(
  steps: AgentStep[],
  entries: ActivityEntry[] = [],
  list?: AgentCheckpoint[],
) {
  vi.useFakeTimers({ now: NOW });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ActivityPanel
        checkpoints={list && { list, retry: () => Promise.resolve() }}
        entries={entries}
        history={{
          diff: () => Promise.resolve(null),
          restore: () => Promise.resolve(),
        }}
        items={[
          {
            id: 'b1',
            type: 'circle',
            name: 'Ball',
            scene: 'intro',
            hidden: false,
            layer: 'front',
            values: {},
          },
        ]}
        onSelect={() => {}}
        selectedId={null}
        steps={steps}
      />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  return host;
}

const text = (host: HTMLElement, selector: string) =>
  [...host.querySelectorAll(selector)].map(node => node.textContent);

describe('agents working live in the Activity tab', () => {
  it('shows each agent with what it is doing now, and one count', () => {
    const host = mount([
      step('3', 'sub 2', 'get_frame', 2000, {
        kind: 'read',
        status: 'running',
        frame: 90,
        durationMs: undefined,
      }),
      step('2', 'sub 1', 'apply_batch', 30_000, { steps: 12 }),
      step('1', 'Claude', 'create_shards', 60_000, { kind: 'coordinate' }),
    ]);
    expect(host.querySelector('h3')!.textContent).toBe('3 agents working');
    expect(text(host, 'ol[aria-label="Agents"] > li')).toEqual([
      'sub 2WorkingLooking at frame 90…',
      'sub 1WorkingMade 12 changes at once',
      'ClaudeWorkingSplit the job into checkpoints',
    ]);
  });

  it('names an agent after the checkpoint it is on', () => {
    const host = mount(
      [step('1', 'sub 2', 'style_captions', 3000, { items: ['b1'] })],
      [],
      [
        {
          id: 'c1',
          group: 'Launch video',
          name: 'Captions',
          task: 'Add captions',
          status: 'claimed',
          claimedBy: 'sub 2',
        },
      ],
    );
    expect(text(host, 'ol[aria-label="Checkpoints"] > li')).toEqual([
      'CaptionsWorkingsub 2 ·Styled the captions Ball',
    ]);
    expect(host.querySelector('ol[aria-label="Agents"]')).toBeNull();
    expect(text(host, 'ol[aria-label="Activity"] > li')).toEqual([
      expect.stringMatching(/^Styled the captions BallCaptions · /),
    ]);
  });

  it('lists what happened in plain words, details one click away', () => {
    const host = mount(
      [
        step('2', 'sub 1', 'remove_item', 5000, {
          status: 'failed',
          message: 'There is no item named "x".',
          items: ['x'],
        }),
        step('1', 'sub 1', 'update_item', 20_000, {
          items: ['b1'],
          rev: 7,
          data: JSON.stringify({
            operation: 'update_item',
            service: 'motion-canvas-mcp',
            step: { tool: 'update_item', items: ['b1'] },
            result: { rev: 7 },
          }),
        }),
      ],
      [
        { rev: 8, by: 'editor', at: NOW - 1000, items: ['b1'] },
        { rev: 7, by: 'sub 1', at: NOW - 19_000, items: ['b1'] },
      ],
    );
    const rows = host.querySelectorAll('ol[aria-label="Activity"] > li');
    expect([...rows].map(row => row.textContent)).toEqual([
      expect.stringMatching(/^Changed BallYou · /),
      expect.stringMatching(/^RemovedThere is no item named "x"\.sub 1 · /),
      expect.stringMatching(/^Changed Ballsub 1 · /),
    ]);
    expect(host.textContent).not.toContain('update_item');
    act(() => rows[2].querySelector('button')!.click());
    expect(host.textContent).toContain('Go back to here');
    expect(text(host, 'dl[aria-label="Wide event"] dt')).toEqual([
      'tool',
      'took',
      'operation',
      'step.tool',
      'step.items',
      'result.rev',
    ]);
  });

  it("shows only one agent's history when its card is picked", () => {
    const host = mount([
      step('2', 'sub 2', 'add_item', 3000),
      step('1', 'sub 1', 'add_item', 4000),
    ]);
    const card = host.querySelector<HTMLButtonElement>(
      'ol[aria-label="Agents"] li button',
    )!;
    act(() => card.click());
    expect(card.getAttribute('aria-pressed')).toBe('true');
    expect(
      host.querySelector('section[aria-label="History"] h3')!.textContent,
    ).toBe('History of sub 2Show all');
    expect(
      text(host, 'ol[aria-label="Activity"] > li').every(row =>
        row!.includes('sub 2 · '),
      ),
    ).toBe(true);
  });
});
