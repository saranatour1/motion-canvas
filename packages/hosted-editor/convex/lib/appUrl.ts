import { env } from '../_generated/server';

/**
 * The web origins the editor is served from, from `APP_URLS`: a
 * comma-separated list such as `http://localhost:4173,https://editor.example`.
 * Sign-in only redirects to these, and passkeys only work on them.
 */
export function appOrigins(): string[] {
  const origins = (env.APP_URLS ?? 'http://localhost:4173')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
  return origins.map(origin => new URL(origin).origin);
}

/**
 * The domain passkeys belong to, from the first origin. Passkeys made on it
 * work on all of its subdomains.
 */
export function passkeyDomain(): string {
  return new URL(appOrigins()[0]).hostname;
}
