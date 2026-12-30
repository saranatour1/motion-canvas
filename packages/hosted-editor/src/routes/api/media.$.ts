import { createFileRoute } from '@tanstack/react-router';
import { env } from 'cloudflare:workers';
import { isMediaKey } from '@motion-canvas/shared/mediaKey';

// Uploaded images, videos, audio and fonts, at `/api/media/<key>`. They are
// in R2, read through the Worker's `MEDIA` bucket binding. A file the binding
// doesn't have, such as one in another deployment's bucket, comes through a
// signed link from Convex instead (`convex/http.ts`). Projects keep these
// paths, so they work on any origin the editor is served from.
//
// The file is passed through from here instead of redirecting to it. After a
// redirect to another origin the browser sends `Origin: null`, which R2's CORS
// rule doesn't allow, so the canvas couldn't load images (it asks for them
// with CORS, to be able to export them). Served from the editor's own origin,
// they need no CORS at all.

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL;
const MEDIA_URL = CONVEX_URL
  ? `${CONVEX_URL.replace(/\.convex\.cloud\/?$/, '.convex.site')}/media/`
  : null;

/** The headers of a request that are passed on, so videos can seek. */
const REQUEST_HEADERS = ['range', 'if-none-match', 'if-modified-since'];

/** The headers of R2's answer that are passed back. */
const RESPONSE_HEADERS = [
  'accept-ranges',
  'content-length',
  'content-range',
  'content-type',
  'etag',
  'last-modified',
];

// A key ends with the hash of the file, so the file there never changes.
const IMMUTABLE = 'public, max-age=31536000, immutable';

async function fromBucket(request: Request, key: string) {
  if (!env.MEDIA || !isMediaKey(key)) return null;
  const head = request.method === 'HEAD';
  const object = head
    ? await env.MEDIA.head(key)
    : await env.MEDIA.get(key, {
        range: request.headers,
        onlyIf: request.headers,
      });
  if (!object) return null;
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('last-modified', object.uploaded.toUTCString());
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', IMMUTABLE);
  if (head) {
    headers.set('content-length', String(object.size));
    return new Response(null, { status: 200, headers });
  }
  if (!object.body) return new Response(null, { status: 304, headers });
  const range = request.headers.has('range') ? object.range : undefined;
  if (!range) {
    headers.set('content-length', String(object.size));
    return new Response(object.body, { status: 200, headers });
  }
  const start =
    range.suffix !== undefined
      ? Math.max(0, object.size - range.suffix)
      : (range.offset ?? 0);
  const end =
    range.suffix !== undefined || range.length === undefined
      ? object.size - 1
      : start + range.length - 1;
  headers.set('content-length', String(end - start + 1));
  headers.set('content-range', `bytes ${start}-${end}/${object.size}`);
  return new Response(object.body, { status: 206, headers });
}

const LINK_REUSE = 60 * 60 * 1000;
const MAX_LINKS = 500;
const links = new Map<
  string,
  { link: Promise<string | null>; until: number }
>();

function signedLink(key: string): Promise<string | null> {
  const cached = links.get(key);
  if (cached && cached.until > Date.now()) return cached.link;
  const link = fetch(`${MEDIA_URL}${key}`, { redirect: 'manual' }).then(
    answer => answer.headers.get('location'),
  );
  if (links.size >= MAX_LINKS) links.clear();
  links.set(key, { link, until: Date.now() + LINK_REUSE });
  link.then(
    url => url || links.delete(key),
    () => links.delete(key),
  );
  return link;
}

async function forward(request: Request, key: string) {
  if (!MEDIA_URL) {
    return new Response('Media needs Convex, and VITE_CONVEX_URL is not set.', {
      status: 503,
    });
  }
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const url = await signedLink(key);
  if (!url) {
    console.warn(JSON.stringify({ event: 'media.missing', key }));
    return new Response('Not found', { status: 404 });
  }
  const head = request.method === 'HEAD';
  if (head) headers.set('range', 'bytes=0-0');
  const upstream = await fetch(url, { headers });
  if (upstream.status >= 500) {
    console.error(
      JSON.stringify({ event: 'media.upstream', key, status: upstream.status }),
    );
  }
  const answer = new Headers();
  for (const name of RESPONSE_HEADERS) {
    const value = upstream.headers.get(name);
    if (value) answer.set(name, value);
  }
  const size = upstream.headers.get('content-range')?.split('/')[1];
  if (head && upstream.ok && size) {
    await upstream.body?.cancel();
    answer.delete('content-range');
    answer.set('content-length', size);
    answer.set('accept-ranges', 'bytes');
    answer.set('cache-control', IMMUTABLE);
    return new Response(null, { status: 200, headers: answer });
  }
  if (upstream.ok) answer.set('cache-control', IMMUTABLE);
  return new Response(upstream.body, {
    status: upstream.status,
    headers: answer,
  });
}

async function serve(request: Request, key: string) {
  const stored = await fromBucket(request, key).catch(error => {
    console.error(
      JSON.stringify({ event: 'media.bucket', key, error: String(error) }),
    );
    return null;
  });
  return stored ?? forward(request, key);
}

export const Route = createFileRoute('/api/media/$')({
  server: {
    handlers: {
      GET: ({ request, params }) => serve(request, params._splat ?? ''),
      HEAD: ({ request, params }) => serve(request, params._splat ?? ''),
    },
  },
});
