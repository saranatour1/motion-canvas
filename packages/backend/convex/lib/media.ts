import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { R2 } from '@convex-dev/r2';
import type { Id } from '../_generated/dataModel';
import { components } from '../_generated/api';
import { appOrigins } from './appUrl';
import { isMediaKey } from '@motion-canvas/shared/mediaKey';
import { UPLOAD_LINK_LIFETIME } from './limits';

export { isMediaKey };

export const r2 = new R2(components.r2);

const HASH = /^[0-9a-f]{64}$/;

export const isHash = (hash: string) => HASH.test(hash);

export const mediaKey = (owner: Id<'users'>, hash: string) =>
  `${owner}/${hash}`;

export const uploadUrl = (key: string, size: number, type: string) =>
  getSignedUrl(
    r2.client,
    new PutObjectCommand({
      Bucket: r2.config.bucket,
      Key: key,
      ContentLength: size,
      ContentType: type,
    }),
    {
      expiresIn: UPLOAD_LINK_LIFETIME,
      signableHeaders: new Set(['content-length', 'content-type']),
    },
  );

export const mediaPath = (key: string) => `/api/media/${key}`;

export const mediaUrl = (src: string) => new URL(src, appOrigins()[0]).href;

export function keyFromSrc(src: string): string | null {
  let path: string;
  try {
    path = new URL(src, 'https://editor.invalid').pathname;
  } catch {
    return null;
  }
  const key = path.match(/^\/api\/media\/(.+)$/)?.[1];
  return key && isMediaKey(key) ? key : null;
}

export const LINK_LIFETIME = 24 * 60 * 60;
