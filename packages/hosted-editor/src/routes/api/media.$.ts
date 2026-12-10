import {createFileRoute} from '@tanstack/react-router';

// Uploaded images, videos, audio and fonts, at `/api/media/<key>`. They are
// in R2, and Convex hands out signed links to them (`convex/http.ts`), so
// this forwards there. Projects keep these paths, so they work on any origin
// the editor is served from.

const CONVEX_URL = import.meta.env.VITE_CONVEX_URL;
const MEDIA_URL = CONVEX_URL
  ? `${CONVEX_URL.replace(/\.convex\.cloud\/?$/, '.convex.site')}/media/`
  : null;

export const Route = createFileRoute('/api/media/$')({
  server: {
    handlers: {
      GET: ({params}) =>
        MEDIA_URL
          ? new Response(null, {
              status: 302,
              headers: {
                location: `${MEDIA_URL}${params._splat ?? ''}`,
                'cache-control': 'public, max-age=3600',
              },
            })
          : new Response(
              'Media needs Convex, and VITE_CONVEX_URL is not set.',
              {
                status: 503,
              },
            ),
    },
  },
});
