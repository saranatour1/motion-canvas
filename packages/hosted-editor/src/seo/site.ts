import { createIsomorphicFn } from '@tanstack/react-start';
import { getRequestUrl } from '@tanstack/react-start/server';

export const SITE_NAME = 'Motion Canvas editor';

export const SITE_DESCRIPTION =
  'Edit videos in the browser with a timeline, captions, effects and MP4 export, and let AI agents such as Claude cut clips and draft edits for you.';

export const siteOrigin = createIsomorphicFn()
  .server(() => getRequestUrl().origin)
  .client(() => window.location.origin);

export const isPreview = (origin: string) =>
  import.meta.env.PREVIEW_BUILD ||
  new URL(origin).hostname.endsWith('.workers.dev');

export const NOINDEX = { name: 'robots', content: 'noindex, nofollow' };

export const INDEXED_PATHS = ['/'];

interface Page {
  title: string;
  description: string;
  path: string;
}

export function pageHead({ title, description, path }: Page) {
  const origin = siteOrigin();
  const url = `${origin}${path}`;
  const image = `${origin}/og.png`;
  return {
    meta: [
      { title },
      { name: 'description', content: description },
      {
        name: 'robots',
        content: isPreview(origin)
          ? NOINDEX.content
          : 'index, follow, max-image-preview:large',
      },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: SITE_NAME },
      { property: 'og:locale', content: 'en_US' },
      { property: 'og:url', content: url },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:image', content: image },
      { property: 'og:image:type', content: 'image/png' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      {
        property: 'og:image:alt',
        content: `${SITE_NAME} with a video project open`,
      },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: image },
    ],
    links: [{ rel: 'canonical', href: url }],
  };
}

export const appHead = (title: string) => ({
  meta: [{ title: `${title} · ${SITE_NAME}` }],
});
