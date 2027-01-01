import { useAuthActions } from '@convex-dev/auth/react';
import { useMutation } from 'convex/react';
import { useState } from 'react';
import { button } from '../components/styles';
import { api } from '../lib/api';
import { getPasskey } from '../lib/passkeys';
import { describe, describeFailure } from './SignIn';

/**
 * Asked right after GitHub sign-in when the account has a passkey: nothing
 * opens until the passkey confirms this session.
 */
export function ConfirmPasskey() {
  const startConfirm = useMutation(api.passkeys.startConfirm);
  const finishConfirm = useMutation(api.passkeys.finishConfirm);
  const { signOut } = useAuthActions();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await getPasskey(await startConfirm({}));
      const result = await finishConfirm({ response });
      if (!result.success) setError(describe(result.userError.error));
    } catch (failure) {
      setError(describeFailure('sign-in.confirm', failure));
    } finally {
      setPending(false);
    }
  };

  return (
    <main className="flex h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="flex w-full max-w-80 flex-col gap-6">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="font-semibold text-lg">Confirm it's you</h1>
          <p className="text-muted-foreground text-sm">
            Use the passkey saved for this account.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <button
            aria-busy={pending}
            autoFocus
            className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
            onClick={() => void confirm()}
            type="button"
          >
            {pending ? 'Waiting for your passkey…' : 'Use my passkey'}
          </button>
          <button
            className={`${button} border border-input hover:bg-accent`}
            onClick={() => void signOut()}
            type="button"
          >
            Sign out
          </button>
        </div>
        {error && (
          <p
            className="text-center text-destructive-foreground text-sm"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
