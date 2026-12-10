import {createFileRoute} from '@tanstack/react-router';
import {useAction, useMutation, useQuery} from 'convex/react';
import {useState} from 'react';
import {SignedIn} from '../auth/SignedIn';
import {button, input} from '../auth/SignIn';
import {Message} from '../components/Message';
import {api} from '../lib/api';
import {convex, convexUrl} from '../lib/convex';

// The AI agents someone has connected, and API keys for agents that run in a
// terminal, such as Claude Code.
export const Route = createFileRoute('/agents')({
  ssr: false,
  component: Agents,
});

/** The MCP server URL: the deployment's HTTP actions origin, plus `/mcp`. */
const mcpUrl = convexUrl
  ? `${convexUrl.replace(/\.convex\.cloud\/?$/, '.convex.site')}/mcp`
  : null;

const dates = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function Agents() {
  if (!convex || !mcpUrl) {
    return <Message>Agents need the editor's backend.</Message>;
  }
  return (
    <SignedIn client={convex}>
      <Connections url={mcpUrl} />
    </SignedIn>
  );
}

function Connections({url}: {url: string}) {
  const connections = useQuery(api.mcp.listConnections, {});
  const revoke = useMutation(api.mcp.revokeConnection);
  const createApiKey = useAction(api.mcp.createApiKey);
  const [name, setName] = useState('Claude Code');
  const [readOnly, setReadOnly] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-8 bg-background p-6 text-foreground">
      <div className="flex flex-col gap-1">
        <h1 className="font-semibold text-lg">AI agents</h1>
        <p className="text-muted-foreground text-sm">
          Agents such as Claude, ChatGPT and Cursor can work on your projects.
          Add this URL as a connector or MCP server, and approve the agent when
          it asks.
        </p>
        <code className="mt-2 select-all rounded-lg border border-input px-3 py-2 text-sm">
          {url}
        </code>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">Connected agents</h2>
        {connections === undefined ? (
          <p className="text-muted-foreground text-sm">Loading</p>
        ) : connections.length === 0 ? (
          <p className="text-muted-foreground text-sm">None yet.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-lg border border-input">
            {connections.map(connection => (
              <li
                className="flex items-center gap-3 px-3 py-2"
                key={connection.id}
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm">
                    {connection.name}
                    {connection.kind === 'apiKey' ? ' (API key)' : ''}
                  </span>
                  <span className="text-muted-foreground text-xs">
                    {connection.scopes.includes('projects:edit')
                      ? 'Can change your projects'
                      : 'Can only look'}
                    {' · '}
                    {connection.lastUsedAt
                      ? `last used ${dates.format(connection.lastUsedAt)}`
                      : `added ${dates.format(connection.createdAt)}`}
                  </span>
                </div>
                <button
                  className={`${button.replace('w-full', 'w-auto')} shrink-0 border border-input hover:bg-accent`}
                  onClick={() => void revoke({id: connection.id})}
                  type="button"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="font-medium">API keys</h2>
        <p className="text-muted-foreground text-sm">
          For agents in a terminal that can't open a sign-in page.
        </p>
        <form
          className="flex flex-col gap-2"
          onSubmit={async event => {
            event.preventDefault();
            setError(null);
            try {
              const created = await createApiKey({
                name: name.trim() || 'API key',
                scopes: readOnly ? ['projects:read'] : undefined,
              });
              setKey(created.apiKey);
            } catch {
              setError("The key couldn't be made. Try again.");
            }
          }}
        >
          <label className="font-medium text-sm" htmlFor="key-name">
            Name
          </label>
          <input
            className={input}
            id="key-name"
            onChange={event => setName(event.currentTarget.value)}
            value={name}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              checked={readOnly}
              onChange={event => setReadOnly(event.currentTarget.checked)}
              type="checkbox"
            />
            Only let it look, not change anything
          </label>
          <button
            className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}
            type="submit"
          >
            Create API key
          </button>
        </form>
        {key && (
          <div className="flex flex-col gap-2 rounded-lg border border-input p-3 text-sm">
            <p>Copy it now. It won't be shown again. For Claude Code, run:</p>
            <code className="select-all break-all text-xs">
              {`claude mcp add --transport http motion-canvas ${url} --header "Authorization: Bearer ${key}"`}
            </code>
          </div>
        )}
        {error && (
          <p className="text-destructive-foreground text-sm" role="alert">
            {error}
          </p>
        )}
      </section>
    </main>
  );
}
