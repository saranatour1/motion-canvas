import { createFileRoute } from '@tanstack/react-router';
import { isPreview } from '../seo/site';

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const { origin } = new URL(request.url);
        const rules = isPreview(origin)
          ? ['User-agent: *', 'Disallow: /']
          : [
              'User-agent: *',
              'Allow: /',
              'Disallow: /api/',
              `Sitemap: ${origin}/sitemap.xml`,
            ];
        return new Response(`${rules.join('\n')}\n`, {
          headers: {
            'content-type': 'text/plain; charset=utf-8',
            'cache-control': 'public, max-age=3600',
          },
        });
      },
    },
  },
});
