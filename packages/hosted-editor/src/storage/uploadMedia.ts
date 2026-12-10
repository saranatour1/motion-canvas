import type {UploadMedia} from '@motion-canvas/editor-react';
import type {ConvexReactClient} from 'convex/react';
import {api} from '../lib/api';

/**
 * Uploads a file straight to R2 through Convex's R2 component. Convex checks
 * the person's limits and gives a signed link to put the file to, then checks
 * the stored file. A file the person already stored isn't sent again.
 */
export function createUploadMedia(client: ConvexReactClient): UploadMedia {
  return async file => {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await file.arrayBuffer(),
    );
    const hash = Array.from(new Uint8Array(digest), byte =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const type = file.type || 'application/octet-stream';
    const {src, uploadUrl} = await client.mutation(api.media.reserve, {
      hash,
      type,
      size: file.size,
      name: file.name,
    });
    if (!uploadUrl) return src;
    const response = await fetch(uploadUrl, {
      method: 'PUT',
      headers: {'Content-Type': type},
      body: file,
    }).catch(() => null);
    if (!response?.ok) {
      await client.mutation(api.media.release, {hash});
      throw new Error(
        `The file could not be uploaded${response ? `: ${response.status}` : ''}.`,
      );
    }
    return client.action(api.media.confirm, {hash});
  };
}
