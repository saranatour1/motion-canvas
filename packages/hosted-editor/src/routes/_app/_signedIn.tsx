import { Outlet, createFileRoute } from '@tanstack/react-router';
import { useLiveQuery } from '@tanstack/react-db';
import type { ConvexReactClient } from 'convex/react';
import { Gate } from '../../auth/Gate';
import { mediaCollection } from '../../lib/collections';
import { convex } from '../../lib/convex';
import { useListenToMedia } from '../../storage/listenToMedia';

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

function ListenToMedia({ client }: { client: ConvexReactClient }) {
  const { data } = useLiveQuery(() => mediaCollection);
  useListenToMedia(client, data);
  return null;
}
