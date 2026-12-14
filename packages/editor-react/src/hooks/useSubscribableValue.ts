import type { SubscribableValueEvent } from '@saranatour1/core';
import { useCallback, useSyncExternalStore } from 'react';

/**
 * Reads the current value of a core value event and re-renders when it
 * changes.
 */
export function useSubscribableValue<T>(event: SubscribableValueEvent<T>): T {
  const subscribe = useCallback(
    (onChange: () => void) => event.subscribe(onChange, false),
    [event],
  );
  return useSyncExternalStore(subscribe, () => event.current);
}
