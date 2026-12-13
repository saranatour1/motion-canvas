import { useAuthToken } from '@convex-dev/auth/react';
import {
  EDITOR_LOG,
  type EditorLog,
  describeError,
} from '@motion-canvas/editor-react';
import { useEffect, useRef } from 'react';
import { logUrl } from '../lib/convex';

const BATCH_SIZE = 20;
const FLUSH_EVERY = 10_000;
const MAX_PER_PAGE = 200;

export function Logger() {
  const token = useAuthToken();
  const latest = useRef(token);
  latest.current = token;

  useEffect(() => {
    const url = logUrl;
    if (!url) return;
    const queue: object[] = [];
    const seen = new Set<string>();
    let count = 0;

    const flush = () => {
      while (queue.length > 0) {
        const body = JSON.stringify(queue.splice(0, BATCH_SIZE));
        const auth = latest.current;
        fetch(url, {
          method: 'POST',
          keepalive: true,
          headers: {
            'content-type': 'application/json',
            ...(auth ? { authorization: `Bearer ${auth}` } : {}),
          },
          body,
        }).catch(() => {});
      }
    };

    const add = ({ data, ...log }: EditorLog) => {
      if (count >= MAX_PER_PAGE) return;
      if (log.level !== 'info') {
        const key = `${log.event}:${log.message}`;
        if (seen.has(key)) return;
        seen.add(key);
      }
      count++;
      queue.push({
        ...log,
        data: data && JSON.stringify(data),
        path: location.pathname,
        at: Date.now(),
      });
      if (log.level === 'error' || queue.length >= BATCH_SIZE) flush();
    };

    const onLog = (event: Event) =>
      add((event as CustomEvent<EditorLog>).detail);
    const onError = (event: ErrorEvent) =>
      add({
        level: 'error',
        event: 'uncaught',
        ...describeError(event.error ?? event.message),
      });
    const onRejection = (event: PromiseRejectionEvent) =>
      add({
        level: 'error',
        event: 'unhandled-rejection',
        ...describeError(event.reason),
      });
    const timer = setInterval(flush, FLUSH_EVERY);
    window.addEventListener(EDITOR_LOG, onLog);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    window.addEventListener('pagehide', flush);
    return () => {
      clearInterval(timer);
      flush();
      window.removeEventListener(EDITOR_LOG, onLog);
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
      window.removeEventListener('pagehide', flush);
    };
  }, []);

  return null;
}
