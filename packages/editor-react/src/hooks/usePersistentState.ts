import { useCallback, useEffect, useState } from 'react';

/**
 * State that is saved in the browser's local storage under the key, and read
 * back from it on the next visit.
 *
 * @param parse - Turns the stored value into the state, or returns `null` when
 *                it isn't usable, for instance after the shape of the state
 *                changed.
 */
export function usePersistentState<T>(
  key: string,
  initial: T,
  parse: (stored: unknown) => T | null = stored => stored as T,
): [T, (update: T | ((previous: T) => T)) => void] {
  const [state, setState] = useState<T>(() => read(key, parse) ?? initial);

  // Reading again when the key changes, for instance for another project.
  useEffect(() => {
    setState(read(key, parse) ?? initial);
    // `initial` and `parse` only matter on the first read for a key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const update = useCallback(
    (next: T | ((previous: T) => T)) => {
      setState(previous => {
        const value =
          typeof next === 'function'
            ? (next as (previous: T) => T)(previous)
            : next;
        try {
          localStorage.setItem(key, JSON.stringify(value));
        } catch {
          // Storage can be full or unavailable; the state still updates.
        }
        return value;
      });
    },
    [key],
  );

  return [state, update];
}

function read<T>(key: string, parse: (stored: unknown) => T | null): T | null {
  try {
    const stored = localStorage.getItem(key);
    return stored === null ? null : parse(JSON.parse(stored));
  } catch {
    return null;
  }
}
