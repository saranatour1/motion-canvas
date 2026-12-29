import { env } from '../_generated/server';

const KEEP_ALIVE = 20 * 60 * 1000;

function account() {
  const id = env.BROWSER_RUN_ACCOUNT_ID;
  const token = env.BROWSER_RUN_TOKEN;
  return id && token
    ? {
        base: `https://api.cloudflare.com/client/v4/accounts/${id}/browser-run/devtools/browser`,
        headers: { Authorization: `Bearer ${token}` },
      }
    : null;
}

export const browserRunReady = () => account() !== null;

async function call(path: string, init: RequestInit) {
  const run = account();
  if (!run) throw new Error('Browser Run is not set up.');
  const response = await fetch(`${run.base}${path}`, {
    ...init,
    headers: { ...run.headers, ...init.headers },
  });
  if (!response.ok) {
    throw new Error(
      `Browser Run answered ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }
  return response;
}

export async function openBrowser(): Promise<string> {
  const response = await call(`?keep_alive=${KEEP_ALIVE}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const { sessionId } = (await response.json()) as { sessionId: string };
  return sessionId;
}

export async function openPage(session: string, url: string) {
  await call(`/${session}/json/new?url=${encodeURIComponent(url)}`, {
    method: 'PUT',
  });
}

export async function touchBrowser(session: string) {
  await call(`/${session}/json/version`, { method: 'GET' });
}

export async function closeBrowser(session: string) {
  await call(`/${session}`, { method: 'DELETE' });
}
