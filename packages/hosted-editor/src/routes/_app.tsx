import {ConvexAuthProvider} from '@convex-dev/auth/react';
import {Outlet, createFileRoute} from '@tanstack/react-router';
import {authApi} from '../lib/api';
import {convex} from '../lib/convex';

/**
 * The one layout around every page of the app. It holds the sign-in session,
 * so moving between pages, or opening another project, never signs in again
 * or reloads the page. Pages that need someone signed in sit under
 * `_signedIn`.
 */
export const Route = createFileRoute('/_app')({
  // Everything below needs the browser: the canvas, passkeys, local storage.
  ssr: false,
  component: AppLayout,
});

function AppLayout() {
  // Without Convex, projects stay in the browser and nobody signs in.
  if (!convex) return <Outlet />;
  return (
    <ConvexAuthProvider api={authApi} client={convex}>
      <Outlet />
    </ConvexAuthProvider>
  );
}
