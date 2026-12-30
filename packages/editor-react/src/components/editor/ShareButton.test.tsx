import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  type ProjectSession,
  type SessionState,
  ShareButton,
  someoneWithYou,
} from './ShareButton';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

const alice = { id: 'alice', name: 'Alice' };
const bob = { id: 'bob', name: 'Bob', role: 'edit' as const };

async function open(state: SessionState | null) {
  const session: ProjectSession = {
    state,
    onStart: vi.fn(() => Promise.resolve()),
    onEnd: vi.fn(() => Promise.resolve()),
    onNewLinks: vi.fn(() => Promise.resolve()),
    onSetRole: vi.fn(() => Promise.resolve()),
    onRemove: vi.fn(() => Promise.resolve()),
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() =>
    root.render(
      <ShareButton
        linkFor={code => `https://app/join/${code}`}
        session={session}
      />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const trigger = [...host.querySelectorAll('button')].find(button =>
    button.textContent?.includes('Share'),
  );
  if (trigger) await act(async () => trigger.click());
  return { session, trigger };
}

const button = (text: string) =>
  [...document.querySelectorAll('button')].find(
    found => found.textContent === text,
  )!;

describe('ShareButton', () => {
  it('starts a session on a project nobody else is in', async () => {
    const { session } = await open({
      role: 'owner',
      you: 'alice',
      owner: alice,
      people: [],
      shared: '~alice/Launch',
    });
    await act(async () => button('Start a session').click());
    expect(session.onStart).toHaveBeenCalled();
  });

  it('copies links and the brief, and lets the owner manage people', async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    const { session } = await open({
      role: 'owner',
      you: 'alice',
      owner: alice,
      people: [bob],
      links: { edit: 'e1', view: 'v1' },
      shared: '~alice/Launch',
    });
    await act(async () => button('Copy link').click());
    expect(writeText).toHaveBeenCalledWith('https://app/join/e1');
    await act(async () => button('Copy brief').click());
    expect(writeText).toHaveBeenLastCalledWith(
      expect.stringContaining('"~alice/Launch"'),
    );
    await act(async () => button('Remove').click());
    expect(session.onRemove).toHaveBeenCalledWith('bob');
    await act(async () => button('End session').click());
    expect(session.onEnd).toHaveBeenCalled();
  });

  it('shows someone who joined who shared it, and lets them leave', async () => {
    const { session } = await open({
      role: 'edit',
      you: 'bob',
      owner: alice,
      people: [bob],
      shared: '~alice/Launch',
    });
    expect(document.body.textContent).toContain('Shared by Alice');
    expect(button('End session')).toBeUndefined();
    await act(async () => button('Leave').click());
    expect(session.onRemove).toHaveBeenCalledWith('bob');
  });

  it('shows nothing for a project the person cannot open', async () => {
    const { trigger } = await open(null);
    expect(trigger).toBeUndefined();
  });

  it('shows who has the project open and what they look at', async () => {
    const { trigger } = await open({
      role: 'owner',
      you: 'alice',
      owner: alice,
      people: [
        {
          ...bob,
          here: {
            at: Date.now(),
            view: 'Teaser',
            scene: 'Intro',
            item: 'Logo',
          },
        },
        { id: 'cara', name: 'Cara', role: 'view', here: { at: 0 } },
      ],
      links: { edit: 'e', view: 'v' },
      shared: '~alice/Demo',
    });
    expect(trigger?.textContent).toBe('BShare3');
    expect(document.body.textContent).toContain(
      'Here now · Teaser · Intro · Logo',
    );
    expect(document.body.textContent?.match(/Here now/g)).toHaveLength(1);
  });

  it('counts someone as with you only while they have the same video open', () => {
    const now = 100_000;
    const state = (bobView?: string): SessionState => ({
      role: 'owner',
      you: 'alice',
      owner: { ...alice, here: { at: now } },
      people: [
        {
          ...bob,
          here: { at: now, ...(bobView ? { view: bobView } : {}) },
        },
      ],
      shared: '~alice/Launch',
    });
    expect(someoneWithYou(state(), now)).toBe(true);
    expect(someoneWithYou(state('Teaser'), now)).toBe(false);
    expect(someoneWithYou(state(), now + 60_000)).toBe(false);
    expect(someoneWithYou({ ...state(), people: [] }, now)).toBe(false);
  });
});
