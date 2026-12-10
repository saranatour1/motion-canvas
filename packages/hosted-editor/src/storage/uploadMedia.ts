import type {UploadMedia} from '@motion-canvas/editor-react';

/**
 * Uploads a file to the Worker's media route, which keeps it in R2 under the
 * SHA-256 hash of its contents, so the same file is only stored once. The
 * route only takes uploads from someone signed in, so the request carries
 * their access token.
 */
export function createUploadMedia(token: () => string | null): UploadMedia {
  return async file => {
    const digest = await crypto.subtle.digest(
      'SHA-256',
      await file.arrayBuffer(),
    );
    const hash = Array.from(new Uint8Array(digest), byte =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const url = `/api/media/${hash}`;
    const headers: Record<string, string> = {
      'Content-Type': file.type || 'application/octet-stream',
      // Shown in the media library. Encoded, since headers are ASCII only.
      'X-File-Name': encodeURIComponent(file.name),
    };
    const accessToken = token();
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const response = await fetch(url, {method: 'PUT', headers, body: file});
    if (!response.ok) {
      throw new Error(
        `The file could not be uploaded: ${response.status} ${await response.text()}`,
      );
    }
    return url;
  };
}
