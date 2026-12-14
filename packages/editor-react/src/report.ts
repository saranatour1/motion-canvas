export const EDITOR_LOG = 'motion-canvas:log';

export type LogLevel = 'info' | 'warn' | 'error';

export interface EditorLog {
  level: LogLevel;
  event: string;
  message?: string;
  stack?: string;
  data?: Record<string, unknown>;
}

export function logEvent(log: EditorLog) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(EDITOR_LOG, { detail: log }));
}

export function reportError(
  event: string,
  error: unknown,
  data?: Record<string, unknown>,
) {
  console.error(error);
  logEvent({ level: 'error', event, data, ...describeError(error) });
}

export function describeError(error: unknown) {
  return error instanceof Error
    ? { message: error.message, stack: error.stack }
    : { message: String(error) };
}
