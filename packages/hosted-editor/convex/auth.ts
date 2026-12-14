import { setupGithub } from '@convex-dev/auth/methods/github/server';
import { setupUsernamePasskey } from '@convex-dev/auth/methods/username-passkey/server';
import { setupConvexAuth } from '@convex-dev/auth/server';
import { components, internal } from './_generated/api';
import { appOrigins, passkeyDomain } from './lib/appUrl';

// Sign-in, with GitHub or with a username and a passkey. The app reaches these
// as `authApi`, from src/lib/api.ts. The users they create are made in
// model/users.ts.

const auth = setupConvexAuth({
  component: components.auth,
  accessTokenTtlSeconds: 60 * 60,
});
export const { signOut, refreshSession, isAuthenticated } = auth;

export const { startSignInWithGithub, completeSignInWithGithub } = setupGithub(
  auth,
  { component: components.authGithub, allowedRedirectOrigins: appOrigins() },
).attachUserCallbacks({ createUser: internal.model.users.createGithubUser });

export const {
  startSignInWithUsernamePasskey,
  startAutofillSignInWithUsernamePasskey,
  finishSignUpWithUsernamePasskey,
  finishSignInWithUsernamePasskey,
} = setupUsernamePasskey(auth, {
  component: components.authPasskey,
  usernameComponent: components.authUsername,
  rpId: passkeyDomain(),
  rpName: 'Motion Canvas',
  origin: appOrigins(),
}).attachUserCallbacks({ createUser: internal.model.users.createPasskeyUser });
