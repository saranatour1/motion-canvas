import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { Teleprompter } from './Teleprompter';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const SCRIPT = 'One two three four five.\n\nSix seven eight.\n\nNine ten.';

class FakeRecognition {
  public static last: FakeRecognition | null = null;
  public continuous = false;
  public interimResults = false;
  public lang = '';
  public onresult: ((event: unknown) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public onend: (() => void) | null = null;
  public start() {
    FakeRecognition.last = this;
  }
  public abort() {}
  public say(...transcripts: string[]) {
    const results = transcripts.map(transcript => ({ 0: { transcript } }));
    act(() => this.onresult?.({ results }));
  }
}

const unmounts: (() => void)[] = [];
afterEach(() => {
  unmounts.splice(0).forEach(unmount => unmount());
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'SpeechRecognition');
});

function Harness({ listen, paused }: { listen: boolean; paused: boolean }) {
  const [part, setPart] = useState(0);
  return (
    <Teleprompter
      listen={listen}
      onPartChange={setPart}
      part={part}
      paused={paused}
      text={SCRIPT}
    />
  );
}

function mount(listen: boolean, paused = false) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => root.render(<Harness listen={listen} paused={paused} />));
  unmounts.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  return container;
}

const partShown = (container: HTMLElement) =>
  container.querySelector('span.tabular-nums')?.textContent;

describe('Teleprompter', () => {
  it('moves on at reading pace when not listening', () => {
    vi.useFakeTimers();
    const container = mount(false);
    expect(partShown(container)).toBe('Part 1 of 3');
    act(() => vi.advanceTimersByTime(1900));
    expect(partShown(container)).toBe('Part 1 of 3');
    act(() => vi.advanceTimersByTime(200));
    expect(partShown(container)).toBe('Part 2 of 3');
  });

  it('stays put while paused', () => {
    vi.useFakeTimers();
    const container = mount(false, true);
    act(() => vi.advanceTimersByTime(10_000));
    expect(partShown(container)).toBe('Part 1 of 3');
  });

  it('stops on the last part', () => {
    vi.useFakeTimers();
    const container = mount(false);
    for (let second = 0; second < 30; second++) {
      act(() => vi.advanceTimersByTime(1000));
    }
    expect(partShown(container)).toBe('Part 3 of 3');
  });

  it('follows the voice and moves on once the part is said', () => {
    Object.assign(window, { SpeechRecognition: FakeRecognition });
    const container = mount(true);
    expect(container.textContent).toContain('Following your voice');
    const recognition = FakeRecognition.last!;
    recognition.say('one two three');
    expect(partShown(container)).toBe('Part 1 of 3');
    expect(container.querySelectorAll('.text-white\\/40')).toHaveLength(3);
    recognition.say('one two three', ' four');
    expect(partShown(container)).toBe('Part 2 of 3');
    recognition.say('one two three', ' four five', ' six seven');
    expect(partShown(container)).toBe('Part 3 of 3');
  });

  it('can be turned off', () => {
    vi.useFakeTimers();
    const container = mount(false);
    const toggle = [...container.querySelectorAll('button')].find(button =>
      button.textContent?.includes('Moving on by itself'),
    )!;
    act(() => toggle.click());
    act(() => vi.advanceTimersByTime(10_000));
    expect(partShown(container)).toBe('Part 1 of 3');
    expect(toggle.textContent).toBe('Moving on by hand');
  });
});
