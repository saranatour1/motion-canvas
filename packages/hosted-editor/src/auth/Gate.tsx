import { useConvexAuth, useQuery } from 'convex/react';
import type { ReactNode } from 'react';
import { Message } from '../components/Message';
import { api } from '../lib/api';
import { ConfirmPasskey } from './ConfirmPasskey';
import { PickUsername } from './PickUsername';
import { SignIn } from './SignIn';

export function Gate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : 'skip');
  if (isLoading) return <Message>Signing in</Message>;
  if (!isAuthenticated) return <SignIn />;
  if (me === undefined) return <Message>Signing in</Message>;
  if (me?.needsPasskey) return <ConfirmPasskey />;
  if (me?.needsUsername) return <PickUsername />;
  return children;
}
