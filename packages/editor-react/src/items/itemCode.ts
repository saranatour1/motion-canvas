import { useSyncExternalStore } from 'react';

/**
 * An item's own code, made into a function. It runs before every frame the
 * item is drawn in, with the item's node, the frame and time in its scene and
 * the values the item has at that frame.
 */
type ItemCode = (
  node: unknown,
  frame: number,
  time: number,
  values: Record<string, unknown>,
) => void;

interface Compiled {
  source: string;
  run: ItemCode | null;
  error: string | null;
}

const compiled = new Map<string, Compiled>();

/** A readable message for something thrown by an item's code. */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

/**
 * Makes an item's code into a function, reusing the last one while the code
 * stays the same. Code that doesn't parse gives its error instead.
 */
export function compileItemCode(id: string, source: string): Compiled {
  const cached = compiled.get(id);
  if (cached && cached.source === source) return cached;

  let result: Compiled;
  try {
    const run = new Function(
      'node',
      'frame',
      'time',
      'values',
      `"use strict";\n${source}`,
    ) as ItemCode;
    result = { source, run, error: null };
  } catch (error) {
    result = { source, run: null, error: errorMessage(error) };
  }
  compiled.set(id, result);
  return result;
}

/** Whether an item has code to run. */
export function hasCode(code: string | undefined): code is string {
  return typeof code === 'string' && code.trim() !== '';
}

let errors: ReadonlyMap<string, string> = new Map();
const listeners = new Set<() => void>();

/** Records the error an item's code last gave, or clears it with `null`. */
export function setCodeError(id: string, message: string | null) {
  if ((errors.get(id) ?? null) === message) return;
  const next = new Map(errors);
  if (message === null) next.delete(id);
  else next.set(id, message);
  errors = next;
  for (const listener of listeners) listener();
}

export function codeErrorOf(id: string) {
  return errors.get(id) ?? null;
}

/** Clears the errors of items that no longer have code. */
export function keepCodeErrors(ids: Set<string>) {
  for (const id of errors.keys()) {
    if (!ids.has(id)) setCodeError(id, null);
  }
  for (const id of compiled.keys()) {
    if (!ids.has(id)) compiled.delete(id);
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The error an item's code last gave, if any. */
export function useCodeError(id: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => errors.get(id) ?? null,
    () => null,
  );
}
