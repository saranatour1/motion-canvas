import { useMutation } from 'convex/react';
import { useState } from 'react';
import { api } from '../lib/api';
import { button, input } from '../components/styles';
import { describe } from './SignIn';

/**
 * Asked once, right after a passkey account is made: the name the person
 * signs in with from now on, and that the editor shows.
 */
export function PickUsername() {
  const setUsername = useMutation(api.users.setUsername);
  const [username, setValue] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <main className="flex h-dvh items-center justify-center bg-background p-6 text-foreground">
      <form
        className="flex w-full max-w-80 flex-col gap-6"
        onSubmit={async event => {
          event.preventDefault();
          if (pending) return;
          setPending(true);
          setError(null);
          try {
            const result = await setUsername({ username: username.trim() });
            if (!result.success) setError(describe(result.userError.error));
          } catch {
            setError("The username couldn't be saved. Try again.");
          } finally {
            setPending(false);
          }
        }}
      >
        <div className="flex flex-col gap-1 text-center">
          <h1 className="font-semibold text-lg">Pick a username</h1>
          <p className="text-muted-foreground text-sm">
            Your passkey is saved. Choose the name you'll sign in with.
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <label className="font-medium text-sm" htmlFor="new-username">
            Username
          </label>
          <input
            autoComplete="username"
            autoFocus
            className={input}
            id="new-username"
            onChange={event => setValue(event.currentTarget.value)}
            required
            value={username}
          />
          <button
            aria-busy={pending}
            className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
            type="submit"
          >
            {pending ? 'Saving…' : 'Continue'}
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
      </form>
    </main>
  );
}
