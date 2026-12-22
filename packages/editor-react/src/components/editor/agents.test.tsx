import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { EditorItem } from '../../items/types';
import type { AgentStep } from '../../project/store';
import { type AgentMark, useAgentMarks } from './agents';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => vi.useRealTimers());

const NOW = Date.UTC(2026, 11, 22, 15, 0);

const item = (id: string, name: string): EditorItem => ({
  id,
  type: 'circle',
  name,
  scene: 'intro',
  hidden: false,
  layer: 'front',
  values: {},
});

const step = (
  id: string,
  agent: string,
  ago: number,
  extra: Partial<AgentStep> = {},
): AgentStep => ({
  id,
  at: NOW - ago,
  tool: 'update_item',
  kind: 'edit',
  agent,
  app: 'Claude',
  status: 'done',
  durationMs: 500,
  ...extra,
});

describe('agent marks on the canvas and timeline', () => {
  it('marks what agents touch now, in their colors, then lets go', () => {
    vi.useFakeTimers({ now: NOW });
    const seen: AgentMark[][] = [];
    function Probe({ steps }: { steps: AgentStep[] }) {
      seen.push(
        useAgentMarks(
          steps,
          [item('b1', 'Ball'), item('t1', 'Title')],
          [
            {
              id: 'c',
              group: 'Launch',
              name: 'Captions',
              task: 'Captions',
              status: 'claimed',
              claimedBy: 'sub 2',
            },
          ],
        ),
      );
      return null;
    }
    const host = document.createElement('div');
    const root = createRoot(host);
    act(() =>
      root.render(
        <Probe
          steps={[
            step('3', 'sub 2', 1000, { items: ['Title'] }),
            step('2', 'sub 1', 2000, {
              items: ['b1'],
              status: 'running',
              durationMs: undefined,
            }),
            step('1', 'sub 1', 60_000, { items: ['Title'] }),
          ]}
        />,
      ),
    );
    expect(seen.at(-1)).toEqual([
      { id: 't1', color: '#8b5cf6', label: 'Captions' },
      { id: 'b1', color: '#0ea5e9', label: 'sub 1' },
    ]);
    act(() => vi.advanceTimersByTime(10_000));
    expect(seen.at(-1)).toEqual([
      { id: 'b1', color: '#0ea5e9', label: 'sub 1' },
    ]);
    act(() => root.unmount());
  });
});
