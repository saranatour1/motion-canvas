import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation } from 'convex/react';
import { useEffect, useState } from 'react';
import { Message } from '../../../components/Message';
import { api } from '../../../lib/api';
import { convex, messageOf } from '../../../lib/convex';
import { appHead } from '../../../seo/site';

export const Route = createFileRoute('/_app/_signedIn/invite/$code')({
  head: () => appHead('Join an organization'),
  component: Invite,
});

function Invite() {
  if (!convex) {
    return <Message>Organizations need the editor's backend.</Message>;
  }
  return <Joining />;
}

function Joining() {
  const { code } = Route.useParams();
  const join = useMutation(api.orgs.join);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    join({ code }).then(
      id => void navigate({ to: '/org', search: { id }, replace: true }),
      reason => setError(messageOf(reason)),
    );
  }, [code, join, navigate]);
  return <Message>{error ?? 'Joining the organization'}</Message>;
}
