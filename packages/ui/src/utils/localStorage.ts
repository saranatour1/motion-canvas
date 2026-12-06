/**
 * Read a value saved with {@link setItem}.
 *
 * @returns The saved value, or `initial` if nothing is saved, the saved value
 *          isn't valid JSON, or the browser blocks access to storage.
 */
export function getItem<T>(key: string, initial: T): T {
  try {
    const value = localStorage.getItem(key);
    return value === null ? initial : JSON.parse(value);
  } catch (_) {
    return initial;
  }
}

/**
 * Save a value as JSON.
 *
 * Does nothing if storage is full or the browser blocks access to it.
 */
export function setItem(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {
    // The editor works without saved state, it just won't be restored.
  }
}
