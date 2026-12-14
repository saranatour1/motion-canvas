import { createFileRoute } from '@tanstack/react-router';
import { INDEXED_PATHS } from '../seo/site';

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const { origin } = new URL(request.url);
        const urls = INDEXED_PATHS.map(
          path => `  <url><loc>${origin}${path}</loc></url>`,
        );
        return new Response(
          [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            ...urls,
            '</urlset>',
            '',
          ].join('\n'),
          {
            headers: {
              'content-type': 'application/xml; charset=utf-8',
              'cache-control': 'public, max-age=3600',
            },
          },
        );
      },
    },
  },
});
