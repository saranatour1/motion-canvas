import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { buttonBase, dateTime, smallButton } from '../components/styles';
import { api } from '../lib/api';
import { createPasskey } from '../lib/passkeys';
import { describe, describeFailure } from './SignIn';

/**
 * The passkeys on the signed-in person's account. With one added, each GitHub
 * sign-in asks for a passkey before anything opens.
 */
export function Passkeys() {
  const passkeys = useQuery(api.passkeys.list);
  const startAdd = useMutation(api.passkeys.startAdd);
  const finishAdd = useMutation(api.passkeys.finishAdd);
  const remove = useMutation(api.passkeys.remove);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const start = await startAdd({});
      if (!start.success) return setError(describe(start.userError.error));
      const response = await createPasskey(start.options);
      const result = await finishAdd({ response });
      if (!result.success) setError(describe(result.userError.error));
    } catch (failure) {
      setError(describeFailure('passkeys.add', failure));
    } finally {
      setPending(false);
    }
  };

  const drop = async (passkeyId: string) => {
    setError(null);
    const result = await remove({ passkeyId });
    if (!result.success) setError(describe(result.userError.error));
  };

  return (
    <section className="flex flex-col gap-4">
      <p className="text-muted-foreground text-sm">
        After you sign in with GitHub, a passkey confirms it's you with your
        fingerprint, face or device PIN. Once you add one, every sign-in asks
        for it. Removing your last passkey turns this off.
      </p>
      {passkeys && passkeys.length > 0 && (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {passkeys.map(passkey => (
            <li
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
              key={passkey.passkeyId}
            >
              <span>
                {passkey.name ?? 'Passkey'}
                <span className="ml-2 text-muted-foreground text-xs">
                  added {dateTime.format(passkey.createdAt)}
                </span>
              </span>
              <button
                className={smallButton}
                onClick={() => void drop(passkey.passkeyId)}
                type="button"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {passkeys?.length === 0 && (
        <p className="text-muted-foreground text-sm">No passkeys yet.</p>
      )}
      <button
        aria-busy={pending}
        className={`${buttonBase} self-start border border-input hover:bg-accent`}
        onClick={() => void add()}
        type="button"
      >
        {pending ? 'Waiting for your passkey…' : 'Add a passkey'}
      </button>
      {error && (
        <p className="text-destructive-foreground text-sm" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
