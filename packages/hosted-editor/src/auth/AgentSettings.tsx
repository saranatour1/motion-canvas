import {Link} from '@tanstack/react-router';
import {useMutation, useQuery} from 'convex/react';
import {useState} from 'react';
import {api} from '../lib/api';

/** The name agents list the editor's MCP server under. */
const SERVER_NAME = 'motion-canvas';

const small =
  'inline-flex h-6.5 shrink-0 cursor-pointer items-center justify-center rounded-md border border-input px-2 font-medium text-xs outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring';

/** Cursor's link that adds an MCP server, with its settings in base64. */
function cursorLink(url: string) {
  const config = btoa(JSON.stringify({url}));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER_NAME}&config=${encodeURIComponent(config)}`;
}

/** VS Code's link that adds an MCP server, with its settings as JSON. */
function vsCodeLink(url: string) {
  return `vscode:mcp/install?${encodeURIComponent(
    JSON.stringify({name: SERVER_NAME, type: 'http', url}),
  )}`;
}

/**
 * Connecting AI agents, for the editor's settings: a button per agent that
 * adds the editor to it in one click, or copies what to paste. The agent
 * then opens a page here to approve it, so no key is copied around. The
 * agents already connected are listed with a way to disconnect them.
 */
export function AgentSettings({url}: {url: string}) {
  const connections = useQuery(api.mcp.listConnections, {});
  const revoke = useMutation(api.mcp.revokeConnection);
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
    <div className="flex flex-col gap-3 text-sm">
      <ul className="flex flex-col gap-2">
        {agents.map(agent => (
          <li className="flex items-center gap-2" key={agent.name}>
            <div className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-xs">{agent.name}</span>
              {agent.hint && (
                <span className="text-[11px] text-muted-foreground leading-snug">
                  {agent.hint}
                </span>
              )}
            </div>
            {agent.action}
          </li>
        ))}
      </ul>
      {connections && connections.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <span className="text-muted-foreground text-xs">Connected</span>
          <ul className="flex flex-col gap-1">
            {connections.map(connection => (
              <li className="flex items-center gap-2" key={connection.id}>
                <span className="min-w-0 flex-1 truncate text-xs">
                  {connection.name}
                  {connection.scopes.includes('projects:edit')
                    ? ''
                    : ' (can only look)'}
                </span>
                <button
                  className={small}
                  onClick={() => void revoke({id: connection.id})}
                  type="button"
                >
                  Disconnect
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Link
        className="text-muted-foreground text-xs underline-offset-2 hover:text-foreground hover:underline"
        to="/agents"
      >
        API keys and all connections
      </Link>
    </div>
  );
}
