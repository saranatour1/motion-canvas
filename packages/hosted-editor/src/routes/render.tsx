import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { Id } from '../../convex/_generated/dataModel';
import { Message } from '../components/Message';
import { convex, messageOf } from '../lib/convex';
import { NOINDEX } from '../seo/site';
import { renderExport } from '../storage/renderExports';

type State = 'rendering' | 'done' | 'taken' | 'failed';

const MESSAGES: Record<State, string> = {
  rendering: 'Rendering the video',
  done: 'The video is in your media',
  taken: 'Another editor is rendering this video',
  failed: 'The video could not be rendered',
};

export const Route = createFileRoute('/render')({
  ssr: false,
  head: () => ({ meta: [NOINDEX, { title: 'Rendering' }] }),
  validateSearch: (search: Record<string, unknown>) => ({
    job: typeof search.job === 'string' ? search.job : '',
    token: typeof search.token === 'string' ? search.token : '',
    session: typeof search.session === 'string' ? search.session : '',
  }),
  component: Render,
});

function Render() {
  const { job, token, session } = Route.useSearch();
  const [state, setState] = useState<State>('rendering');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!convex || !job || !token) {
      setState('failed');
      setError('This export link isn’t complete.');
      return;
    }
    renderExport(convex, { id: job as Id<'exports'>, token, session }).then(
      setState,
      failure => {
        setState('failed');
        setError(messageOf(failure));
      },
    );
  }, [job, token, session]);

  useEffect(() => {
    document.documentElement.dataset.export = state;
  }, [state]);

  return (
    <Message>
      {error ? `${MESSAGES[state]}: ${error}` : MESSAGES[state]}
    </Message>
  );
}
