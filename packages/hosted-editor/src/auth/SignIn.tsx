import {
  useOauth,
  useSignInWithGithub,
} from '@convex-dev/auth/methods/github/react';
import {useSignInWithUsernamePasskey} from '@convex-dev/auth/methods/username-passkey/react';
import {useState} from 'react';
import {authApi} from '../lib/api';

/** What each sign-in error means, for the person signing in. */
const messages: Record<string, string> = {
  CEREMONY_ABORTED: 'The passkey prompt was closed. Try again when ready.',
  WEBAUTHN_UNSUPPORTED: "This browser can't use passkeys.",
  PASSKEY_ALREADY_REGISTERED: 'That passkey is already saved for an account.',
  USERNAME_TAKEN: 'That username is taken.',
  USERNAME_TOO_SHORT: 'That username is too short.',
  USERNAME_TOO_LONG: 'That username is too long.',
  USERNAME_HAS_INVALID_CHARACTERS:
    'Use only letters, numbers, dots, dashes and underscores.',
  USERNAME_HAS_SURROUNDING_WHITESPACE: 'Remove the spaces around the username.',
};

const describe = (error: string) =>
  messages[error] ?? `Signing in didn't work (${error}). Try again.`;

const button =
  'flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg px-3 font-medium text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring';

/**
 * Sign in with GitHub, or with a username and a passkey. A new username makes
 * a new account; a known one asks for its passkey. Browsers also offer saved
 * passkeys straight from the username field.
 */
export function SignIn() {
  const github = useSignInWithGithub(authApi);
  const {flowError} = useOauth();
  const passkey = useSignInWithUsernamePasskey(authApi);
  const [username, setUsername] = useState('');
  const [error, setError] = useState<string | null>(null);

  const shown =
    error ??
    (flowError ? describe(flowError.error) : null) ??
    (passkey.autofill.lastError
      ? describe(passkey.autofill.lastError.error)
      : null);

  return (
    <main className="flex h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="flex w-full max-w-80 flex-col gap-6">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="font-semibold text-lg">Sign in to Motion Canvas</h1>
          <p className="text-muted-foreground text-sm">
            Your projects and uploads are saved to your account.
          </p>
        </div>

        <button
          className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
          onClick={() => {
            setError(null);
            void github.signIn();
          }}
          type="button"
        >
          Continue with GitHub
        </button>

        <div className="flex items-center gap-3 text-muted-foreground text-xs">
          <span className="h-px flex-1 bg-border" />
          or use a passkey
          <span className="h-px flex-1 bg-border" />
        </div>

        <form
          className="flex flex-col gap-2"
          onSubmit={async event => {
            event.preventDefault();
            if (passkey.pending) return;
            setError(null);
            const result = await passkey.signIn({username: username.trim()});
            if (result.status === 'error') {
              setError(describe(result.userError.error));
            }
          }}
        >
          <label className="font-medium text-sm" htmlFor="username">
            Username
          </label>
          <input
            autoComplete="username webauthn"
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/24"
            id="username"
            onChange={event => setUsername(event.currentTarget.value)}
            required
            value={username}
          />
          <p className="text-muted-foreground text-xs">
            A new username creates an account and saves a passkey for it.
          </p>
          <button
            aria-busy={passkey.pending}
            className={`${button} border border-input hover:bg-accent`}
            type="submit"
          >
            {passkey.pending ? 'Waiting for your passkey…' : 'Continue'}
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
