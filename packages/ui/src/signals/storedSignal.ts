import { Signal, useSignal, useSignalEffect } from '@preact/signals';
import { getItem, setItem } from '../utils';
import { projectNameSignal } from './projectName';

export function storedSignal<T>(
  value: T,
  id: string,
  parse?: (value: any) => T,
): Signal<T> {
  const stored = useSignal(value);

  useSignalEffect(() => {
    const name = projectNameSignal.value;
    if (name !== null) {
      const key = `${name}-${id}`;
      const storedValue = getItem<unknown>(key, undefined);
      if (storedValue !== undefined) {
        try {
          stored.value = parse ? parse(storedValue) : (storedValue as T);
        } catch {
          setItem(key, value);
        }
      }
    }
  });

  useSignalEffect(() => {
    const value = stored.value;
    const name = projectNameSignal.value;
    if (name !== null) {
      setItem(`${name}-${id}`, value);
    }
  });

  return stored;
}
