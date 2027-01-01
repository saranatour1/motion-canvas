import {
  useOauth,
  useSignInWithGithub,
} from '@convex-dev/auth/methods/github/react';
import { useAuthActions } from '@convex-dev/auth/react';
import { useConvex } from 'convex/react';
import { ConvexError } from 'convex/values';
import { useState } from 'react';
import { reportError } from '@motion-canvas/editor-react';
import { authApi } from '../lib/api';
import { PasskeyError, getPasskey } from '../lib/passkeys';
import { button } from '../components/styles';

const messages: Record<string, string> = {
  CEREMONY_ABORTED: 'The passkey prompt was closed. Try again when ready.',
  WEBAUTHN_UNSUPPORTED: "This browser can't use passkeys.",
  PASSKEY_ALREADY_REGISTERED: 'That passkey is already saved for an account.',
  UNKNOWN_CREDENTIAL:
    "That passkey isn't saved for an account. Sign in with GitHub, then add it.",
  CHALLENGE_EXPIRED: 'The passkey prompt timed out. Try again.',
  TOO_MANY_PASSKEYS: 'This account has as many passkeys as it can hold.',
  LAST_WAY_IN: 'This passkey is the only way into this account, so it stays.',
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

export const describeFailure = (event: string, error: unknown) => {
  if (error instanceof PasskeyError) return describe(error.message);
  if (error instanceof ConvexError) return String(error.data);
  reportError(event, error);
  return describe('OTHER_ERROR');
};

/**
 * Accounts are made with GitHub. Once one has a passkey, every GitHub sign-in
 * asks for it too. Older accounts made with a passkey alone still sign in
 * with it here.
 */
export function SignIn() {
  const github = useSignInWithGithub(authApi);
  const { flowError } = useOauth();
  const convex = useConvex();
  const { setSession } = useAuthActions();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const shown = error ?? (flowError ? describe(flowError.error) : null);

  const signInWithGithub = async () => {
    setError(null);
    const result = await github.signIn();
    if (result.status === 'error') {
      if (result.userError.cause !== undefined) {
        reportError('sign-in.github', result.userError.cause);
      }
      setError(describe('GITHUB_UNAVAILABLE'));
    }
  };

  const signInWithPasskey = async () => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const { options } = await convex.mutation(
        authApi.startAutofillSignInWithUsernamePasskey,
        {},
      );
      const response = await getPasskey(options);
      const result = await convex.mutation(
        authApi.finishSignInWithUsernamePasskey,
        { response },
      );
      if (result.status === 'error') setError(describe(result.userError.error));
      else await setSession(result.tokens);
    } catch (failure) {
      setError(describeFailure('sign-in.passkey', failure));
    } finally {
      setPending(false);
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
            onClick={() => void signInWithGithub()}
            type="button"
          >
            Continue with GitHub
          </button>
          <button
            aria-busy={pending}
            className={`${button} border border-input hover:bg-accent`}
            onClick={() => void signInWithPasskey()}
            type="button"
          >
            {pending
              ? 'Waiting for your passkey…'
              : 'Made your account with a passkey? Use it'}
          </button>
          <p className="text-center text-muted-foreground text-xs">
            New here? Continue with GitHub. Once you're in, add a passkey and
            each sign-in will ask for it after GitHub.
          </p>
        </div>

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
