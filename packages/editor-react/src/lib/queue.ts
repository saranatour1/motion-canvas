/**
 * Runs async work at most `parallel` at a time. Work that waits starts newest
 * first, so what was asked for last, such as what just came on screen, comes
 * before older requests.
 */
export function workQueue(parallel: number) {
  const waiting: (() => void)[] = [];
  let running = 0;
  return async function queued<T>(work: () => Promise<T>): Promise<T> {
    if (running >= parallel) {
      await new Promise<void>(resolve => waiting.push(resolve));
    }
    running++;
    try {
      return await work();
    } finally {
      running--;
      waiting.pop()?.();
    }
  };
}
