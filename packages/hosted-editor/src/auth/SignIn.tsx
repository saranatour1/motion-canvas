import {
  useOauth,
  useSignInWithGithub,
} from '@convex-dev/auth/methods/github/react';
import { useSignInWithUsernamePasskey } from '@convex-dev/auth/methods/username-passkey/react';
import { useState } from 'react';
import { reportError } from '@motion-canvas/editor-react';
import { temporaryUsername } from '@motion-canvas/shared/usernames';
import { authApi } from '../lib/api';
import { button, input } from '../components/styles';

/** What each sign-in error means, for the person signing in. */
const messages: Record<string, string> = {
  CEREMONY_ABORTED: 'The passkey prompt was closed. Try again when ready.',
  WEBAUTHN_UNSUPPORTED: "This browser can't use passkeys.",
  PASSKEY_ALREADY_REGISTERED: 'That passkey is already saved for an account.',
  USERNAME_TAKEN: 'That username is taken.',
  USERNAME_RESERVED: "That username can't be used.",
  USERNAME_TOO_SHORT: 'That username is too short.',
  USERNAME_TOO_LONG: 'That username is too long.',
  USERNAME_HAS_INVALID_CHARACTERS:
    'Use only letters, numbers, dots, dashes and underscores.',
  USERNAME_HAS_SURROUNDING_WHITESPACE: 'Remove the spaces around the username.',
  GITHUB_UNAVAILABLE:
    "GitHub sign-in couldn't start from this address. Try again, or open the editor from its usual link.",
};

export const describe = (error: string) =>
  messages[error] ?? `Signing in didn't work (${error}). Try again.`;

const failed = (
  event: string,
  userError: { error: string; cause?: unknown },
  shown = userError.error,
) => {
  if (userError.cause !== undefined) reportError(event, userError.cause);
  return describe(shown);
};

/**
 * Sign in with GitHub, or with a passkey. A new passkey account is made
 * straight away under a temporary username; its owner picks the real one
 * once signed in. A returning person types their username, or picks their
 * saved passkey from the browser's suggestions on that field.
 */
export function SignIn() {
  const github = useSignInWithGithub(authApi);
  const { flowError } = useOauth();
  const passkey = useSignInWithUsernamePasskey(authApi);
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);

  const shown =
    error ??
    (flowError ? describe(flowError.error) : null) ??
    (passkey.autofill.lastError
      ? describe(passkey.autofill.lastError.error)
      : null);

  const signInWithPasskey = async (name: string) => {
    if (passkey.pending) return;
    setError(null);
    const result = await passkey.signIn({ username: name });
    if (result.status === 'error') {
      setError(failed('sign-in.passkey', result.userError));
    }
  };

  return (
    <main className="flex h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="flex w-full max-w-80 flex-col gap-6">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="font-semibold text-lg">Sign in to Motion Canvas</h1>
          <p className="text-muted-foreground text-sm">
            Your projects and uploads are saved to your account.
          </p>
        </div>

        <div className="flex flex-col gap-2">
          <button
            className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
            onClick={async () => {
              setError(null);
              const result = await github.signIn();
              if (result.status === 'error') {
                setError(
                  failed(
                    'sign-in.github',
                    result.userError,
                    'GITHUB_UNAVAILABLE',
                  ),
                );
              }
            }}
            type="button"
          >
            Continue with GitHub
          </button>
          <button
            aria-busy={passkey.pending}
            className={`${button} border border-input hover:bg-accent`}
            onClick={() => void signInWithPasskey(temporaryUsername())}
            type="button"
          >
            Create an account with a passkey
          </button>
        </div>

        <div className="flex items-center gap-3 text-muted-foreground text-xs">
          <span className="h-px flex-1 bg-border" />
          already have a passkey?
          <span className="h-px flex-1 bg-border" />
        </div>

        <form
          className="flex flex-col gap-2"
          onSubmit={event => {
            event.preventDefault();
            void signInWithPasskey(username.trim());
          }}
        >
          <label className="font-medium text-sm" htmlFor="username">
            Username
          </label>
          <input
            autoComplete="username webauthn"
            className={input}
            id="username"
            onChange={event => setUsername(event.currentTarget.value)}
            required
            value={username}
          />
          <p className="text-muted-foreground text-xs">
            Your browser may also offer your saved passkey here.
          </p>
          <button
            aria-busy={passkey.pending}
            className={`${button} border border-input hover:bg-accent`}
            type="submit"
          >
            {passkey.pending ? 'Waiting for your passkey…' : 'Sign in'}
          </button>
        </form>

        {shown && (
          <p
            className="text-center text-destructive-foreground text-sm"
            role="alert"
          >
            {shown}
          </p>
        )}
      </div>
    </main>
  );
}
