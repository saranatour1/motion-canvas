import type React from 'react';
import { useState } from 'react';
import type { ActivityEntry, ActivityHistory } from '../../project/store';
import { Button } from '../ui/button';

export function DetailsBox({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-2 mb-2 flex flex-col gap-2 rounded-md border bg-background p-2 text-xs">
      {children}
    </div>
  );
}

/** How many changes came after a revision, which going back to it undoes. */
export const laterThan = (entries: ActivityEntry[], rev: number) =>
  entries.filter(e => e.rev > rev && e.checkpoint === undefined).length;

/** A button that takes the project back to right after a revision. */
export function GoBack({
  history,
  later,
  rev,
}: {
  history: ActivityHistory;
  later: number;
  rev: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const [state, setState] = useState<'idle' | 'working' | 'done' | string>(
    'idle',
  );

  const restore = async () => {
    if (state === 'working') return;
    setState('working');
    try {
      await history.restore(rev);
      setState('done');
      setConfirming(false);
    } catch (error) {
      setState(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <>
      {later > 0 &&
        state !== 'done' &&
        (confirming ? (
          <div className="flex flex-col gap-1.5">
            <p>
              This undoes the {later} change{later === 1 ? '' : 's'} after it,
              yours and your agents'. You can undo going back the same way.
            </p>
            <div className="flex gap-1.5">
              <Button onClick={restore} size="xs" variant="destructive">
                {state === 'working' ? 'Going back…' : 'Go back'}
              </Button>
              <Button
                onClick={() => setConfirming(false)}
                size="xs"
                variant="outline"
              >
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button
            className="self-start"
            onClick={() => setConfirming(true)}
            size="xs"
            variant="outline"
          >
            Go back to here
          </Button>
        ))}
      {state === 'done' && <p>Done. The project is back to this point.</p>}
      {state !== 'idle' && state !== 'working' && state !== 'done' && (
        <p className="text-destructive-foreground">{state}</p>
      )}
    </>
  );
}
