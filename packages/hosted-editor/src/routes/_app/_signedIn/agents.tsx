import { createFileRoute } from '@tanstack/react-router';
import { AgentSettings } from '../../../auth/AgentSettings';
import { Message } from '../../../components/Message';
import { mcpUrl } from '../../../lib/convex';
import { appHead } from '../../../seo/site';

export const Route = createFileRoute('/_app/_signedIn/agents')({
  head: () => appHead('AI agents'),
  component: Agents,
});

function Agents() {
  if (!mcpUrl) return <Message>Agents need the editor's backend.</Message>;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col gap-6 bg-background p-6 text-foreground">
      <h1 className="font-semibold text-lg">AI agents</h1>
      <AgentSettings url={mcpUrl} />
    </main>
  );
}
