import type {UploadMedia} from '@motion-canvas/editor-react';

/**
 * Uploads a file to the Worker's media route, which keeps it in R2 under the
 * SHA-256 hash of its contents. The same file is only stored once.
 */
export const uploadMedia: UploadMedia = async file => {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await file.arrayBuffer(),
  );
  const hash = Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
  const url = `/api/media/${hash}`;
  const response = await fetch(url, {
    method: 'PUT',
    headers: {'Content-Type': file.type || 'application/octet-stream'},
    body: file,
  });
  if (!response.ok) {
    throw new Error(
      `The file could not be uploaded: ${response.status} ${await response.text()}`,
    );
  }
  return url;
};
