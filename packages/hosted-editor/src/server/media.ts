import {env} from 'cloudflare:workers';

// Uploaded media, kept in R2 under the SHA-256 hash of their contents. A
// file's address never changes, so browsers can cache it for good.

const HASH = /^[0-9a-f]{64}$/;

/** Workers take request bodies of up to 100 MB on the Free and Pro plans. */
const MAX_SIZE = 100 * 1024 * 1024;

const ALLOWED_TYPES = ['image/', 'video/', 'audio/', 'font/'];

const text = (status: number, message: string) =>
  new Response(message, {status, headers: {'content-type': 'text/plain'}});

const unavailable = () =>
  text(503, 'Media storage is not set up: the MEDIA R2 bucket is not bound.');

function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

/** Serves a file, or the part of it a `Range` header asks for. */
export async function getMedia(request: Request, hash: string) {
  if (!HASH.test(hash)) return text(404, 'Not found');
  const bucket = env.MEDIA;
  if (!bucket) return unavailable();

  const object = await bucket.get(hash, {
    range: request.headers,
    onlyIf: request.headers,
  });
  if (!object) return text(404, 'Not found');

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set('etag', object.httpEtag);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  headers.set('accept-ranges', 'bytes');

  // Without a body, the browser's copy is still current.
  if (!('body' in object)) return new Response(null, {status: 304, headers});

  // Video players ask for parts of a file as they seek.
  if (request.headers.has('range') && object.range) {
    const {size} = object;
    const {suffix} = object.range;
    const offset =
      suffix !== undefined ? size - suffix : (object.range.offset ?? 0);
    const length = object.range.length ?? size - offset;
    headers.set(
      'content-range',
      `bytes ${offset}-${offset + length - 1}/${size}`,
    );
    headers.set('content-length', String(length));
    return new Response(object.body, {status: 206, headers});
  }
  headers.set('content-length', String(object.size));
  return new Response(object.body, {headers});
}

/**
 * Stores an uploaded file under its hash. The contents are hashed as they
 * arrive, and a file whose contents don't match the hash is removed.
 */
export async function putMedia(request: Request, hash: string) {
  if (!HASH.test(hash)) {
    return text(400, 'The address must be the SHA-256 hash of the file.');
  }
  const bucket = env.MEDIA;
  if (!bucket) return unavailable();

  const type = request.headers.get('content-type') ?? '';
  if (!ALLOWED_TYPES.some(prefix => type.startsWith(prefix))) {
    return text(415, 'Only images, videos, audio and fonts can be uploaded.');
  }
  const size = Number(request.headers.get('content-length'));
  if (!Number.isInteger(size) || size <= 0) {
    return text(411, 'The upload needs a Content-Length.');
  }
  if (size > MAX_SIZE) {
    return text(413, 'Files can be at most 100 MB.');
  }
  if (!request.body) return text(400, 'The upload is empty.');

  const url = `/api/media/${hash}`;
  const created = () =>
    Response.json({url}, {status: 201, headers: {location: url}});

  // The same contents are already stored. Uploads never replace a file, so a
  // wrong upload can't overwrite a good one.
  if (await bucket.head(hash)) return created();

  const [toBucket, toDigest] = request.body.tee();
  const digest = new crypto.DigestStream('SHA-256');
  const digested = toDigest.pipeTo(digest);
  const sized = new FixedLengthStream(size);
  const piped = toBucket.pipeTo(sized.writable);
  await bucket.put(hash, sized.readable, {httpMetadata: {contentType: type}});
  await Promise.all([digested, piped]);

  if (toHex(await digest.digest) !== hash) {
    await bucket.delete(hash);
    return text(400, 'The file does not match its hash.');
  }
  return created();
}
