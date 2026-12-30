import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';
import { LINK_LIFETIME, isMediaKey, r2 } from './lib/media';
import { preflight, receive } from './model/logs';
import { mcp } from './model/mcp';

const http = httpRouter();
mcp.registerRoutes(http);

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
        'cache-control': 'public, max-age=3600',
        'access-control-allow-origin': '*',
      },
    });
  }),
});

http.route({ path: '/log', method: 'POST', handler: receive });
http.route({ path: '/log', method: 'OPTIONS', handler: preflight });

export default http;
