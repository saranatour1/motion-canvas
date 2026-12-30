import { env } from '../_generated/server';

export function appOrigins(): string[] {
  const origins = (env.APP_URLS ?? 'http://localhost:4173')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean);
  return origins.map(origin => new URL(origin).origin);
}

export function passkeyDomain(): string {
  return new URL(appOrigins()[0]).hostname;
}
