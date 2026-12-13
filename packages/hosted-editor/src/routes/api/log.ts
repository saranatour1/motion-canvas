import {createFileRoute} from '@tanstack/react-router';

const MAX_BODY = 16 * 1024;
const FIELDS = {event: 100, message: 2000, stack: 8000, path: 500};

function text(value: unknown, max: number) {
  return typeof value === 'string' ? value.slice(0, max) : undefined;
}

async function record(request: Request) {
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) {
    return new Response(null, {status: 403});
  }
  const body = await request.text();
  if (body.length > MAX_BODY) return new Response(null, {status: 413});
  let report: Record<string, unknown>;
  try {
    report = JSON.parse(body);
  } catch {
    return new Response(null, {status: 400});
  }
  const line: Record<string, string | undefined> = {};
  for (const [name, max] of Object.entries(FIELDS)) {
    line[name] = text(report[name], max);
  }
  if (!line.event || !line.message) return new Response(null, {status: 400});
  console.error(
    JSON.stringify({
      ...line,
      event: `client.${line.event}`,
      userAgent: request.headers.get('user-agent') ?? undefined,
    }),
  );
  return new Response(null, {status: 204});
}

export const Route = createFileRoute('/api/log')({
  server: {
    handlers: {
      POST: ({request}) => record(request),
    },
  },
});
