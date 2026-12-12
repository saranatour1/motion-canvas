import {Outlet, createFileRoute} from '@tanstack/react-router';
import {useLiveQuery} from '@tanstack/react-db';
import type {ConvexReactClient} from 'convex/react';
import {Gate} from '../../auth/Gate';
import {mediaCollection} from '../../lib/collections';
import {convex} from '../../lib/convex';
import {useListenToMedia} from '../../storage/listenToMedia';

/**
 * The layout for pages that need someone signed in: the editor and the
 * agents page. It stays mounted while they move between those pages, so the
 * sign-in check and the background work below run once, not per page.
 */
export const Route = createFileRoute('/_app/_signedIn')({
  component: SignedInLayout,
});

function SignedInLayout() {
  if (!convex) return <Outlet />;
  return (
    <Gate>
      <ListenToMedia client={convex} />
      <Outlet />
    </Gate>
  );
}

/** Keeps listening to new uploads whichever page is open. */
function ListenToMedia({client}: {client: ConvexReactClient}) {
  const {data} = useLiveQuery(() => mediaCollection);
  useListenToMedia(client, data);
  return null;
}
