import {createFileRoute} from '@tanstack/react-router';
import {useAction, useQuery} from 'convex/react';
import {useState} from 'react';
import {Gate} from '../../auth/Gate';
import {button} from '../../auth/SignIn';
import {Message} from '../../components/Message';
import {api} from '../../lib/api';
import {convex} from '../../lib/convex';

// Where people approve an AI agent that wants to work on their projects. The
// agent sends them here with `?request=<id>` (`convex/model/mcp.ts`). It is
// not under `_signedIn`, because the frame check must come before sign-in.
export const Route = createFileRoute('/_app/connect')({
  validateSearch: (search: Record<string, unknown>): {request?: string} =>
    typeof search.request === 'string' && search.request
      ? {request: search.request}
      : {},
  component: Connect,
});

function Connect() {
  const {request: requestId} = Route.useSearch();
  // Another site could frame this page to trick a click on Allow.
  if (window.top !== window.self) {
    return <Message>Open this page in its own tab to continue.</Message>;
  }
  if (!convex) return <Message>Agents need the editor's backend.</Message>;
  if (!requestId) {
    return <Message>Start connecting from your AI agent.</Message>;
  }
  return (
    <Gate>
      <Consent requestId={requestId} />
    </Gate>
  );
}

function Consent({requestId}: {requestId: string}) {
  const request = useQuery(api.mcp.getAuthRequest, {requestId});
  const authorize = useAction(api.mcp.authorize);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (request === undefined) return <Message>Loading the request</Message>;
  if (request === null) {
    return (
      <Message>
        This request has expired. Connect again from your agent.
      </Message>
    );
  }
  if (request.status !== 'pending') {
    return (
      <Message>
        {request.status === 'approved'
          ? 'Done. You can go back to your agent.'
          : 'You turned this agent away.'}
      </Message>
    );
  }

  const decide = async (approve: boolean) => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const {redirectUrl} = await authorize({requestId, approve});
      if (redirectUrl) window.location.assign(redirectUrl);
    } catch {
      setError("That didn't work. Try again.");
      setPending(false);
    }
  };

  const name = request.clientName ?? 'An app';
  const host = request.redirectUri ? new URL(request.redirectUri).host : null;

  return (
    <main className="flex h-dvh items-center justify-center bg-background p-6 text-foreground">
      <div className="flex w-full max-w-96 flex-col gap-6">
        <div className="flex flex-col gap-1 text-center">
          <h1 className="font-semibold text-lg">
            Let {name} use Motion Canvas?
          </h1>
          <p className="text-muted-foreground text-sm">
            The name is what the agent says about itself, so only continue if
            you just asked it to connect.
            {host && ` It will be sent back to ${host}.`}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <p className="font-medium text-sm">It will be able to:</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
            {request.scopes.map(scope => (
              <li key={scope.name}>{scope.description}</li>
            ))}
          </ul>
          <p className="text-muted-foreground text-xs">
            You can disconnect it at any time on the Agents page.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            className={`${button} border border-input hover:bg-accent`}
            onClick={() => void decide(false)}
            type="button"
          >
            Deny
          </button>
          <button
            aria-busy={pending}
            className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
            onClick={() => void decide(true)}
            type="button"
          >
            Allow
          </button>
        </div>
        {error && (
          <p
            className="text-center text-destructive-foreground text-sm"
            role="alert"
          >
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
