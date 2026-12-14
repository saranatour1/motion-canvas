import { useAction } from 'convex/react';
import { useId, useState } from 'react';
import { input } from '../components/styles';
import { api } from '../lib/api';
import { useConnections } from './useConnections';

/** The name agents list the editor's MCP server under. */
const SERVER_NAME = 'motion-canvas';

const small =
  'inline-flex h-6.5 shrink-0 cursor-pointer items-center justify-center rounded-md border border-input px-2 font-medium text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';

const dates = new Intl.DateTimeFormat(undefined, {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** Cursor's link that adds an MCP server, with its settings in base64. */
function cursorLink(url: string) {
  const config = btoa(JSON.stringify({ url }));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(config)}`;
}

/** VS Code's link that adds an MCP server, with its settings as JSON. */
function vsCodeLink(url: string) {
  return `vscode:mcp/install?${encodeURIComponent(
    JSON.stringify({ name: SERVER_NAME, type: 'http', url }),
  )}`;
}

/**
 * Connecting AI agents, for the editor's settings and the agents page: a
 * button per agent that adds the editor to it in one click, or copies what to
 * paste, the agents already connected with a way to disconnect them, and API
 * keys for agents that can't open a sign-in page.
 */
export function AgentSettings({ url }: { url: string }) {
  const { connections, revoke } = useConnections();
  const [copied, setCopied] = useState<string | null>(null);

  const copy = (what: string, text: string) => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(what);
      setTimeout(
        () => setCopied(current => (current === what ? null : current)),
        2000,
      );
    });
  };

  const agents = [
    {
      name: 'Claude Code',
      hint: 'Paste in a terminal, then run /mcp to sign in.',
      action: (
        <button
          className={small}
          onClick={() =>
            copy(
              'claude-code',
              `claude mcp add --transport http ${SERVER_NAME} ${url}`,
            )
          }
          type="button"
        >
          {copied === 'claude-code' ? 'Copied' : 'Copy command'}
        </button>
      ),
    },
    {
      name: 'Cursor',
      action: (
        <a className={small} href={cursorLink(url)}>
          Add to Cursor
        </a>
      ),
    },
    {
      name: 'VS Code',
      action: (
        <a className={small} href={vsCodeLink(url)}>
          Add to VS Code
        </a>
      ),
    },
    {
      name: 'Other apps',
      hint: 'In Claude, ChatGPT and others, add it as a custom connector.',
      action: (
        <button
          className={small}
          onClick={() => copy('url', url)}
          type="button"
        >
          {copied === 'url' ? 'Copied' : 'Copy URL'}
        </button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-8 text-sm">
      <section className="flex flex-col">
        <h2 className="mb-1 font-medium">Connect an agent</h2>
        <ul className="flex flex-col">
          {agents.map(agent => (
            <li
              className="flex min-h-12 items-center gap-4 border-b py-2 last:border-b-0"
              key={agent.name}
            >
              <div className="flex min-w-0 flex-1 flex-col">
                <span>{agent.name}</span>
                {agent.hint && (
                  <span className="text-muted-foreground text-xs">
                    {agent.hint}
                  </span>
                )}
              </div>
              {agent.action}
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col">
        <h2 className="mb-1 font-medium">Connected agents</h2>
        {connections === undefined ? (
          <p className="py-2 text-muted-foreground">Loading…</p>
        ) : connections.length === 0 ? (
          <p className="py-2 text-muted-foreground">None yet.</p>
        ) : (
          <ul className="flex flex-col">
            {connections.map(connection => (
              <li
                className="flex min-h-12 items-center gap-4 border-b py-2 last:border-b-0"
                key={connection.id}
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">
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
                  className={small}
                  onClick={() => revoke(connection.id)}
                  type="button"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <ApiKeys url={url} />
    </div>
  );
}

function ApiKeys({ url }: { url: string }) {
  const createApiKey = useAction(api.mcp.createApiKey);
  const [name, setName] = useState('Claude Code');
  const [readOnly, setReadOnly] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="font-medium">API keys</h2>
        <p className="text-muted-foreground text-xs">
          For agents in a terminal that can't open a sign-in page.
        </p>
      </div>
      <form
        className="flex flex-wrap items-center gap-2"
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
        <label className="sr-only" htmlFor={nameId}>
          Key name
        </label>
        <input
          className={`${input} h-8 w-48`}
          id={nameId}
          onChange={event => setName(event.currentTarget.value)}
          value={name}
        />
        <label className="flex items-center gap-2">
          <input
            checked={readOnly}
            onChange={event => setReadOnly(event.currentTarget.checked)}
            type="checkbox"
          />
          Only let it look
        </label>
        <button className={`${small} ml-auto`} type="submit">
          Create API key
        </button>
      </form>
      {key && (
        <div className="flex flex-col gap-2 rounded-lg border border-input p-3">
          <p>Copy it now. It won't be shown again. For Claude Code, run:</p>
          <code className="select-all break-all text-xs">
            {`claude mcp add --transport http ${SERVER_NAME} ${url} --header "Authorization: Bearer ${key}"`}
          </code>
        </div>
      )}
      {error && (
        <p className="text-destructive-foreground" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
