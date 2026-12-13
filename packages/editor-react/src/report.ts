export const EDITOR_ERROR = 'motion-canvas:error';

export interface EditorError {
  event: string;
  message: string;
  stack?: string;
}

export function reportError(event: string, error: unknown) {
  console.error(error);
  if (typeof window === 'undefined') return;
  const detail: EditorError =
    error instanceof Error
      ? {event, message: error.message, stack: error.stack}
      : {event, message: String(error)};
  window.dispatchEvent(new CustomEvent(EDITOR_ERROR, {detail}));
}
