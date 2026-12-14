import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { LINK_LIFETIME, isMediaKey, r2 } from './lib/media';
import { preflight, receive } from './model/logs';
import { mcp } from './model/mcp';

// The MCP endpoint (`/mcp`), its OAuth routes and `/.well-known` discovery,
// and `/media/<key>` for uploaded files. Sign-in's own routes come from its
// components.
const http = httpRouter();
mcp.registerRoutes(http);

// An uploaded file, by its key: a redirect to a signed R2 link. Files are
// readable by anyone with the key, so images and videos load in the canvas
// without a token. The Worker forwards `/api/media/<key>` here.
http.route({
  pathPrefix: '/media/',
  method: 'GET',
  handler: httpAction(async (_, request) => {
    const key = new URL(request.url).pathname.slice('/media/'.length);
    if (!isMediaKey(key)) return new Response('Not found', { status: 404 });
    const url = await r2.getUrl(key, { expiresIn: LINK_LIFETIME });
    return new Response(null, {
      status: 302,
      headers: {
        location: url,
        // Shorter than the link lasts, so a cached redirect still works.
        'cache-control': 'public, max-age=3600',
        'access-control-allow-origin': '*',
      },
    });
  }),
});

http.route({ path: '/log', method: 'POST', handler: receive });
http.route({ path: '/log', method: 'OPTIONS', handler: preflight });

export default http;
