import { PutObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { R2 } from '@convex-dev/r2';
import type { Id } from '../_generated/dataModel';
import { components } from '../_generated/api';
import { appOrigins } from './appUrl';
import { UPLOAD_LINK_LIFETIME } from './limits';

// Uploaded media lives in R2, through the R2 component. Each upload is stored
// under its uploader and the SHA-256 hash of its contents, `<user>/<hash>`, so
// one person's upload can't replace another's. Files uploaded before that are
// stored under the hash alone. The editor refers to a file by its path,
// `/api/media/<key>`, which the Worker forwards to `http.ts`, and that
// redirects to a signed R2 link.

export const r2 = new R2(components.r2);

const HASH = /^[0-9a-f]{64}$/;
const KEY = /^(?:[a-z0-9]+\/)?[0-9a-f]{64}$/;

export const isHash = (hash: string) => HASH.test(hash);

/** Where a user's upload with this hash is stored. */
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

/** The path the editor uses for a stored file. */
export const mediaPath = (key: string) => `/api/media/${key}`;

export const mediaUrl = (src: string) => new URL(src, appOrigins()[0]).href;

/** A stored file's key, when it is a valid one. */
export const isMediaKey = (key: string) => KEY.test(key);

/**
 * The key of the uploaded file a `src` points to, from its
 * `/api/media/<key>` path on any origin, or `null` for anything else.
 */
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

/** How long a download link works, in seconds. */
export const LINK_LIFETIME = 24 * 60 * 60;
