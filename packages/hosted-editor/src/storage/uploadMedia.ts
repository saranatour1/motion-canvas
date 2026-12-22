import {
  type UploadMedia,
  type UploadProgress,
  logEvent,
} from '@motion-canvas/editor-react';
import type { ConvexReactClient } from 'convex/react';
import { api } from '../lib/api';

/**
 * How big each part of a large upload is. Matches `PART_SIZE` in
 * `convex/lib/multipart.ts`, and names large files (`partHash`), so it must
 * not change while uploads are under way.
 */
const PART_SIZE = 16 * 1024 * 1024;

/** How many parts are sent at once. */
const PARALLEL_PARTS = 4;

/** How many times a part is tried before the upload stops. */
const PART_ATTEMPTS = 5;

type Report = (progress: UploadProgress) => void;

export const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('');

/**
 * Uploads a file straight to R2. Convex checks the person's limits and signs
 * the links; the bytes never pass through it. A file the person already
 * stored isn't sent again.
 *
 * Files up to one part are put in one request. Larger ones go in parts, which
 * a workflow in Convex puts together and checks (`convex/model/uploads.ts`).
 * An upload in parts that stopped, because the tab closed or the network
 * dropped, carries on from the parts R2 has when the same file is uploaded
 * again.
 */
export function createUploadMedia(client: ConvexReactClient): UploadMedia {
  return async (file, options) => {
    const report: Report = options?.onProgress ?? (() => {});
    const started = performance.now();
    const src = await (file.size > PART_SIZE
      ? uploadInParts(client, file, report)
      : uploadWhole(client, file));
    logEvent({
      level: 'info',
      event: 'upload',
      data: {
        type: file.type,
        size: file.size,
        ms: Math.round(performance.now() - started),
      },
    });
    return src;
  };
}

async function uploadWhole(client: ConvexReactClient, file: File) {
  const hash = hex(
    await crypto.subtle.digest('SHA-256', await file.arrayBuffer()),
  );
  const type = file.type || 'application/octet-stream';
  const { src, uploadUrl } = await client.mutation(api.media.reserve, {
    hash,
    type,
    size: file.size,
    name: file.name,
  });
  if (!uploadUrl) return src;
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': type },
    body: file,
  }).catch(() => null);
  if (!response?.ok) {
    await client.mutation(api.media.release, { hash });
    throw new Error(
      `The file could not be uploaded${response ? `: ${response.status}` : ''}.`,
    );
  }
  return client.action(api.media.confirm, { hash });
}

/**
 * A large file's name: the SHA-256 hash of its parts' SHA-256 hashes. Read
 * one part at a time, so a file of gigabytes is never held in memory.
 */
async function partHash(file: File, report: Report) {
  const count = Math.ceil(file.size / PART_SIZE);
  const digests = new Uint8Array(count * 32);
  for (let part = 0; part < count; part++) {
    report({ stage: 'preparing', done: part / count });
    const bytes = await file
      .slice(part * PART_SIZE, (part + 1) * PART_SIZE)
      .arrayBuffer();
    digests.set(
      new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)),
      part * 32,
    );
  }
  return hex(await crypto.subtle.digest('SHA-256', digests));
}

async function uploadInParts(
  client: ConvexReactClient,
  file: File,
  report: Report,
): Promise<string> {
  const hash = await partHash(file, report);
  const begun = await client.action(api.uploadParts.begin, {
    hash,
    type: file.type || 'application/octet-stream',
    size: file.size,
    name: file.name,
  });
  if (begun.stored) return begun.src;
  if (begun.partSize !== PART_SIZE) {
    throw new Error('The editor is out of date. Reload the page.');
  }

  if (!begun.finishing) {
    const count = Math.ceil(file.size / PART_SIZE);
    const sizeOf = (part: number) =>
      Math.min(PART_SIZE, file.size - (part - 1) * PART_SIZE);
    const uploaded = new Set(begun.uploaded);
    const todo: number[] = [];
    for (let part = 1; part <= count; part++) {
      if (!uploaded.has(part)) todo.push(part);
    }

    // Bytes sent: whole parts R2 has, plus how far each running part is.
    let sent = begun.uploaded.reduce((sum, part) => sum + sizeOf(part), 0);
    const running = new Map<number, number>();
    const tell = () => {
      let now = sent;
      for (const loaded of running.values()) now += loaded;
      report({ stage: 'uploading', done: now / file.size });
    };
    tell();

    // Links are signed in batches, as the parts are about to go.
    const links = new Map<number, string>();
    const linkFor = async (part: number, fresh = false) => {
      if (fresh || !links.has(part)) {
        const batch = [part, ...todo.slice(0, PARALLEL_PARTS * 2 - 1)];
        for (const signed of await client.action(api.uploadParts.parts, {
          hash,
          parts: batch,
        })) {
          links.set(signed.part, signed.url);
        }
      }
      return links.get(part)!;
    };

    const sendPart = async (part: number) => {
      const body = file.slice((part - 1) * PART_SIZE, part * PART_SIZE);
      for (let attempt = 1; ; attempt++) {
        // An expired link is signed again on the next attempt.
        const url = await linkFor(part, attempt > 1);
        const status = await put(url, body, loaded => {
          running.set(part, loaded);
          tell();
        });
        if (status >= 200 && status < 300) break;
        running.delete(part);
        if (attempt === PART_ATTEMPTS) {
          throw new Error(
            'The upload stopped. Upload the same file again to carry on where it left off.',
          );
        }
        await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt));
      }
      running.delete(part);
      sent += body.size;
      tell();
    };

    const worker = async () => {
      for (let part = todo.shift(); part !== undefined; part = todo.shift()) {
        await sendPart(part);
      }
    };
    await Promise.all(Array.from({ length: PARALLEL_PARTS }, worker));
    await client.mutation(api.uploads.finish, { hash });
  }

  report({ stage: 'finishing', done: 0 });
  return finished(client, hash);
}

/**
 * Puts a part with XHR, which, unlike fetch, tells how far an upload is.
 * Resolves to the status, 0 when the network failed.
 */
function put(url: string, body: Blob, onProgress: (loaded: number) => void) {
  return new Promise<number>(resolve => {
    const request = new XMLHttpRequest();
    request.open('PUT', url);
    request.upload.onprogress = event => onProgress(event.loaded);
    request.onload = () => resolve(request.status);
    request.onerror = () => resolve(0);
    request.ontimeout = () => resolve(0);
    request.send(body);
  });
}

/** Waits for the workflow in Convex to store a large file, or to refuse it. */
function finished(client: ConvexReactClient, hash: string) {
  return new Promise<string>((resolve, reject) => {
    const watch = client.watchQuery(api.uploads.state, { hash });
    const check = () => {
      let state;
      try {
        state = watch.localQueryResult();
      } catch (error) {
        stop();
        reject(error);
        return;
      }
      if (state === undefined) return;
      if (state?.state === 'stored') {
        stop();
        resolve(state.src);
      } else if (state === null || state.state === 'failed') {
        stop();
        reject(
          new Error(
            state?.error ??
              "The upload couldn't be finished. Upload the file again.",
          ),
        );
      }
    };
    const stop = watch.onUpdate(check);
    check();
  });
}
