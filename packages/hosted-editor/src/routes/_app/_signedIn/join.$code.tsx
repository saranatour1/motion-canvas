import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useMutation } from 'convex/react';
import { useEffect, useState } from 'react';
import { Message } from '../../../components/Message';
import { api } from '../../../lib/api';
import { convex, messageOf } from '../../../lib/convex';
import { appHead } from '../../../seo/site';

export const Route = createFileRoute('/_app/_signedIn/join/$code')({
  head: () => appHead('Join a session'),
  component: Join,
});

function Join() {
  if (!convex) return <Message>Sessions need the editor's backend.</Message>;
  return <Joining />;
}

function Joining() {
  const { code } = Route.useParams();
  const join = useMutation(api.sessions.join);
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    join({ code }).then(
      project =>
        void navigate({ to: '/editor', search: { project }, replace: true }),
      reason => setError(messageOf(reason)),
    );
  }, [code, join, navigate]);
  return <Message>{error ?? 'Joining the session'}</Message>;
}
