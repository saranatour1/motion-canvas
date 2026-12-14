import { errorMessage } from './itemCode';
import type { MotionLibrary, NodeLibrary } from './types';

type Motion = (node: unknown, values: Record<string, unknown>) => Generator;

interface Parent {
  children(): unknown[];
}

interface Removable {
  remove(): unknown;
  dispose(): unknown;
}

interface Signal {
  (value?: unknown): unknown;
  isInitial(): boolean;
  reset(): unknown;
}

interface Saved {
  signal: Signal;
  value: unknown;
  initial: boolean;
}

interface Playing {
  source: string;
  node: unknown;
  values: string;
  runner: Generator;
  frame: number;
  done: boolean;
  error: string | null;
  added: Removable[];
  saved: Saved[];
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

export function isMotionCode(source: string) {
  return /\byield\b/.test(source);
}

export function motionOf(library: NodeLibrary): MotionLibrary | null {
  const entry = library.motion;
  return entry && typeof entry === 'object' && 'runtime' in entry
    ? entry
    : null;
}

function saveState(node: unknown): Saved[] {
  const iterable = node as Partial<Iterable<{ signal: Signal }>> | null;
  if (typeof iterable?.[Symbol.iterator] !== 'function') return [];
  const saved: Saved[] = [];
  for (const { signal } of iterable as Iterable<{ signal: Signal }>) {
    const initial = signal.isInitial();
    saved.push({ signal, initial, value: initial ? undefined : signal() });
  }
  return saved;
}

function childrenOf(node: unknown): unknown[] {
  const parent = node as Partial<Parent> | null;
  return typeof parent?.children === 'function' ? parent.children() : [];
}

export class ItemMotion {
  private readonly compiled = new Map<
    string,
    { source: string; make: Motion | null; error: string | null }
  >();
  private readonly playing = new Map<string, Playing>();
  private readonly names: string[];
  private readonly helpers: unknown[];

  public constructor(private readonly library: MotionLibrary) {
    const entries = Object.entries(library.scope).filter(([name]) =>
      IDENTIFIER.test(name),
    );
    this.names = entries.map(([name]) => name);
    this.helpers = entries.map(([, value]) => value);
  }

  public continues(
    id: string,
    source: string,
    node: unknown,
    values: Record<string, unknown>,
    frame: number,
  ) {
    const playing = this.playing.get(id);
    return (
      !!playing &&
      playing.source === source &&
      playing.node === node &&
      playing.frame === frame - 1 &&
      playing.values === JSON.stringify(values)
    );
  }

  public play(
    id: string,
    source: string,
    node: unknown,
    values: Record<string, unknown>,
    frame: number,
    fps: number,
  ): string | null {
    const { make, error } = this.compile(id, source);
    if (!make) return error;

    let playing = this.playing.get(id);
    if (!playing || !this.continues(id, source, node, values, frame)) {
      this.rewind(id);
      const generator = make(node, { ...values });
      playing = {
        source,
        node,
        values: JSON.stringify(values),
        runner: this.library.runtime.threads(() => generator),
        frame: -1,
        done: false,
        error: null,
        added: [],
        saved: saveState(node),
      };
      this.playing.set(id, playing);
    }

    const { runtime } = this.library;
    const status = runtime.playback(fps);
    const before = new Set(childrenOf(node));
    runtime.startPlayback(status);
    try {
      while (playing.frame < frame) {
        playing.frame++;
        if (!playing.done) playing.done = !!playing.runner.next().done;
      }
    } catch (thrown) {
      playing.done = true;
      playing.error = errorMessage(thrown);
    } finally {
      runtime.endPlayback(status);
      for (const child of childrenOf(node)) {
        if (!before.has(child)) playing.added.push(child as Removable);
      }
    }
    return playing.error;
  }

  public rewind(id: string) {
    const playing = this.playing.get(id);
    if (!playing) return;
    this.playing.delete(id);
    playing.runner.return(undefined);
    for (const child of playing.added) {
      child.remove();
      child.dispose();
    }
    for (const { signal, value, initial } of playing.saved) {
      if (initial) signal.reset();
      else signal(value);
    }
  }

  public keep(ids: Set<string>) {
    for (const id of this.playing.keys()) {
      if (!ids.has(id)) this.rewind(id);
    }
    for (const id of this.compiled.keys()) {
      if (!ids.has(id)) this.compiled.delete(id);
    }
  }

  private compile(id: string, source: string) {
    const cached = this.compiled.get(id);
    if (cached && cached.source === source) return cached;
    let result: { source: string; make: Motion | null; error: string | null };
    try {
      const outer = new Function(
        ...this.names,
        `"use strict";\nreturn function* (node, values) {\n${source}\n};`,
      ) as (...helpers: unknown[]) => Motion;
      result = { source, make: outer(...this.helpers), error: null };
    } catch (error) {
      result = { source, make: null, error: errorMessage(error) };
    }
    this.compiled.set(id, result);
    return result;
  }
}
