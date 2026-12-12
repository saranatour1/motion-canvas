import {ConvexAuthProvider} from '@convex-dev/auth/react';
import {Outlet, createFileRoute} from '@tanstack/react-router';
import {authApi} from '../lib/api';
import {convex} from '../lib/convex';
import {NOINDEX} from '../seo/site';

export const Route = createFileRoute('/_app')({
  ssr: false,
  head: () => ({meta: [NOINDEX]}),
  component: AppLayout,
});

function AppLayout() {
  if (!convex) return <Outlet />;
  return (
    <ConvexAuthProvider api={authApi} client={convex}>
      <Outlet />
    </ConvexAuthProvider>
  );
}
