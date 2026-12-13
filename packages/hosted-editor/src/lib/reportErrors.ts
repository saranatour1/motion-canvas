import {EDITOR_ERROR, type EditorError} from '@motion-canvas/editor-react';

const MAX_REPORTS = 20;

export function reportErrors() {
  const sent = new Set<string>();
  const send = (report: EditorError) => {
    const key = `${report.event}:${report.message}`;
    if (sent.has(key) || sent.size >= MAX_REPORTS) return;
    sent.add(key);
    const body = JSON.stringify({...report, path: location.pathname});
    if (!navigator.sendBeacon('/api/log', body)) {
      fetch('/api/log', {method: 'POST', body, keepalive: true}).catch(
        () => {},
      );
    }
  };
  const fromError = (event: string, error: unknown): EditorError =>
    error instanceof Error
      ? {event, message: error.message, stack: error.stack}
      : {event, message: String(error)};
  const onEditor = (event: Event) =>
    send((event as CustomEvent<EditorError>).detail);
  const onError = (event: ErrorEvent) =>
    send(fromError('uncaught', event.error ?? event.message));
  const onRejection = (event: PromiseRejectionEvent) =>
    send(fromError('unhandled-rejection', event.reason));
  window.addEventListener(EDITOR_ERROR, onEditor);
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener(EDITOR_ERROR, onEditor);
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
}
