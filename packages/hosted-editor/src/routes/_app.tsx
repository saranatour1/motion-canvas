import { ConvexAuthProvider } from '@convex-dev/auth/react';
import { Outlet, createFileRoute } from '@tanstack/react-router';
import { Logger } from '../components/Logger';
import { SignInExpired } from '../components/SignInExpired';
import { authApi } from '../lib/api';
import { convex } from '../lib/convex';
import { NOINDEX } from '../seo/site';

export const Route = createFileRoute('/_app')({
  ssr: false,
  head: () => ({ meta: [NOINDEX] }),
  component: AppLayout,
});

function AppLayout() {
  if (!convex) return <Outlet />;
  return (
    <ConvexAuthProvider api={authApi} client={convex}>
      <Logger />
      <SignInExpired />
      <Outlet />
    </ConvexAuthProvider>
  );
}
