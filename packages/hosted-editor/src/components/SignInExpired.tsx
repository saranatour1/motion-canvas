import { EDITOR_LOG, type EditorLog } from '@motion-canvas/editor-react';
import { useEffect, useState } from 'react';
import { smallButton } from './styles';

const PROBE = '/site.webmanifest';
const CHECK_EVERY = 5 * 60_000;
const MIN_GAP = 30_000;

const redirected = () =>
  fetch(PROBE, { method: 'HEAD', redirect: 'manual', cache: 'no-store' }).then(
    answer => answer.type === 'opaqueredirect',
    () => false,
  );

export function SignInExpired() {
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (expired) return;
    let last = 0;
    let stopped = false;
    const check = () => {
      if (document.hidden || Date.now() - last < MIN_GAP) return;
      last = Date.now();
      redirected().then(found => {
        if (found && !stopped) setExpired(true);
      });
    };
    const onLog = (event: Event) => {
      if ((event as CustomEvent<EditorLog>).detail.level !== 'info') check();
    };
    const timer = setInterval(check, CHECK_EVERY);
    window.addEventListener('error', check, true);
    window.addEventListener('unhandledrejection', check);
    window.addEventListener(EDITOR_LOG, onLog);
    document.addEventListener('visibilitychange', check);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('error', check, true);
      window.removeEventListener('unhandledrejection', check);
      window.removeEventListener(EDITOR_LOG, onLog);
      document.removeEventListener('visibilitychange', check);
    };
  }, [expired]);

  if (!expired) return null;
  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-3 z-50 mx-auto flex w-fit items-center gap-3 rounded-lg border bg-background px-3 py-2 text-sm shadow-lg"
    >
      Your sign-in expired, so images and videos can't load.
      <button
        type="button"
        className={smallButton}
        onClick={() => location.reload()}
      >
        Reload
      </button>
    </div>
  );
}
