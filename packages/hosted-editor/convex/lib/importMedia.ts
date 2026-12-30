import { ConvexError } from 'convex/values';
import { IMPORT_TIMEOUT, MAX_IMPORT_SIZE } from './limits';
import { logFailure } from './log';

// Agents add files to a person's media from a link, or send the file itself
// as base64 data, such as an image they made. Either way the file is read
// here, checked, and then stored in R2 like a file the person uploaded.

/** A file an agent sent, ready to check and store. */
export interface ImportedFile {
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
  name: string | null;
}

const tooLarge = () =>
  new ConvexError(
    `The file is too large: files added by link or as data can be at most ${MAX_IMPORT_SIZE / 1024 / 1024} MB. Upload bigger files in the editor.`,
  );

/** A MIME type without its parameters, such as `image/png`. */
const bareType = (type: string | null | undefined) =>
  type?.split(';')[0].trim().toLowerCase() ?? '';

/** The last part of a link's path, as a file name, if it has one. */
function nameFromUrl(url: URL) {
  const last = url.pathname.split('/').filter(Boolean).at(-1);
  if (!last) return null;
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function privateHost(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  const v4 = host.match(/^(\d+)\.(\d+)\.\d+\.\d+$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  return (
    host.includes(':') &&
    (host === '::' ||
      host === '::1' ||
      host.startsWith('::ffff:') ||
      /^f[cd]/.test(host) ||
      /^fe[89ab]/.test(host))
  );
}

function checkLink(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new ConvexError('Only http and https links can be added.');
  }
  if (privateHost(url.hostname)) {
    throw new ConvexError(
      'Links to private or local addresses can’t be added.',
    );
  }
}

/** Reads a response's body, refusing it once it passes the size limit. */
async function readCapped(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > MAX_IMPORT_SIZE) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Decodes base64 data, or a `data:` URL, which carries its type. A plain
 * base64 string needs the type given.
 */
function textBytes(text: string) {
  let decoded: string;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    throw new ConvexError('The `data:` URL isn’t valid.');
  }
  const bytes = new TextEncoder().encode(decoded);
  if (bytes.byteLength > MAX_IMPORT_SIZE) throw tooLarge();
  return bytes;
}

export function decodeData(data: string, type?: string): ImportedFile {
  const match = data.match(/^data:([^;,]*)[^,]*?(;base64)?,/);
  const fileType = bareType(match ? match[1] : type);
  if (!fileType) {
    throw new ConvexError(
      'Give the file’s `type`, such as image/png, with base64 data.',
    );
  }
  if (match && !match[2]) {
    return {
      bytes: textBytes(data.slice(match[0].length)),
      type: fileType,
      name: null,
    };
  }
  const base64 = (match ? data.slice(match[0].length) : data).replace(
    /\s/g,
    '',
  );
  // Four base64 characters hold three bytes.
  if ((base64.length * 3) / 4 > MAX_IMPORT_SIZE + 3) throw tooLarge();
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new ConvexError('The data isn’t valid base64.');
  }
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  if (bytes.byteLength > MAX_IMPORT_SIZE) throw tooLarge();
  return { bytes, type: fileType, name: null };
}

/**
 * Downloads a file from a web link. Its type is the one the site sends, or
 * `type` when the site sends none that says what the file is.
 */
export async function download(
  link: string,
  type?: string,
): Promise<ImportedFile> {
  if (link.startsWith('data:')) return decodeData(link, type);
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    throw new ConvexError('The link isn’t a valid URL.');
  }
  checkLink(url);
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(IMPORT_TIMEOUT),
  }).catch((error: unknown) => {
    logFailure('import.fetch', { host: url.host }, error);
    return null;
  });
  if (!response) throw new ConvexError('The link could not be reached.');
  if (response.url) {
    try {
      checkLink(new URL(response.url));
    } catch (error) {
      await response.body?.cancel();
      throw error;
    }
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new ConvexError(
      `The link answered with ${response.status} ${response.statusText}`.trim() +
        '.',
    );
  }
  const declared = Number(response.headers.get('content-length'));
  if (declared > MAX_IMPORT_SIZE) {
    await response.body?.cancel();
    throw tooLarge();
  }
  const sent = bareType(response.headers.get('content-type'));
  const fileType =
    !sent || sent === 'application/octet-stream'
      ? bareType(type) || sent
      : sent;
  return {
    bytes: await readCapped(response),
    type: fileType,
    name: nameFromUrl(url),
  };
}

/** The SHA-256 hash of a file's bytes, as hex, which names it in storage. */
export async function hashBytes(bytes: Uint8Array<ArrayBuffer>) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
