import { useCallback, useMemo, useState } from 'preact/hooks';
import { useApplication } from '../contexts';
import { getItem, setItem } from '../utils';

export function useStorage<T>(
  id: string,
  initialState: T = null,
): [T, (newState: T) => void, boolean] {
  const name = useApplication().project.name;
  const key = `${name}-${id}`;
  const [savedState, wasLoaded] = useMemo<[T, boolean]>(() => {
    const savedState = getItem<T | undefined>(key, undefined);
    return savedState === undefined
      ? [initialState, false]
      : [savedState, true];
  }, [key]);
  const [state, setState] = useState<T>(savedState);

  const updateState = useCallback(
    (newState: T) => {
      if (key) {
        setItem(key, newState);
      }
      setState(newState);
    },
    [setState, key],
  );

  return [state, updateState, wasLoaded];
}
