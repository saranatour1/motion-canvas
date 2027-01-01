import { env } from '../_generated/server';

const LOOPBACK = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$|\.localhost$/;

export function appOrigin(value: string): string {
  const url = new URL(value.trim());
  if (url.protocol === 'http:' && !LOOPBACK.test(url.hostname)) {
    url.protocol = 'https:';
  }
  return url.origin;
}

export function appOrigins(): string[] {
  return (env.APP_URLS ?? 'http://localhost:4173')
    .split(',')
    .filter(origin => origin.trim())
    .map(appOrigin);
}

export function passkeyDomain(): string {
  return new URL(appOrigins()[0]).hostname;
}
