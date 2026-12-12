import {useConvexAuth, useQuery} from 'convex/react';
import type {ReactNode} from 'react';
import {Message} from '../components/Message';
import {api} from '../lib/api';
import {PickUsername} from './PickUsername';
import {SignIn} from './SignIn';

/**
 * Shows `children` once someone has signed in, and has picked a username if
 * they made a passkey account. Until then it shows the sign-in steps, on the
 * same page, so they come back here afterwards. It needs the auth provider
 * that the `_app` layout puts around every page.
 */
export function Gate({children}: {children: ReactNode}) {
  const {isLoading, isAuthenticated} = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : 'skip');
  if (isLoading) return <Message>Signing in</Message>;
  if (!isAuthenticated) return <SignIn />;
  if (me === undefined) return <Message>Signing in</Message>;
  if (me?.needsUsername) return <PickUsername />;
  return children;
}
