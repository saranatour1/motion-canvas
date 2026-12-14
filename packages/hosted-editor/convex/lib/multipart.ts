import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  ListPartsCommand,
  type Part,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { r2 } from './media';

// Large files go to R2 in parts, straight from the browser: Convex starts a
// multipart upload, signs a link per part, and puts the parts together once
// the browser has sent them all. Parts already in R2 are listed, so an upload
// that stopped picks up where it was. R2 drops a multipart upload that isn't
// finished within 7 days.

/**
 * How big each part is, except the last. R2 wants every part but the last to
 * be the same size, at least 5 MiB, and at most 10,000 parts.
 */
export const PART_SIZE = 16 * 1024 * 1024;

/** How long a part's upload link works, in seconds. */
export const PART_LINK_LIFETIME = 60 * 60;

const bucket = () => r2.config.bucket;

/** Starts a multipart upload to a key, and returns its id. */
export async function createMultipart(key: string, type: string) {
  const { UploadId } = await r2.client.send(
    new CreateMultipartUploadCommand({
      Bucket: bucket(),
      Key: key,
      ContentType: type,
    }),
  );
  if (!UploadId) throw new Error('R2 gave no upload id.');
  return UploadId;
}

/** Signed links to put the given parts of an upload to. */
export function partUrls(key: string, uploadId: string, parts: number[]) {
  return Promise.all(
    parts.map(async part => ({
      part,
      url: await getSignedUrl(
        r2.client,
        new UploadPartCommand({
          Bucket: bucket(),
          Key: key,
          UploadId: uploadId,
          PartNumber: part,
        }),
        { expiresIn: PART_LINK_LIFETIME },
      ),
    })),
  );
}

/**
 * The parts of an upload that are in R2, with their ETags, or `null` when R2
 * no longer knows the upload (finished, aborted or expired).
 */
export async function listParts(
  key: string,
  uploadId: string,
): Promise<Part[] | null> {
  const parts: Part[] = [];
  let marker: string | undefined;
  try {
    do {
      const page = await r2.client.send(
        new ListPartsCommand({
          Bucket: bucket(),
          Key: key,
          UploadId: uploadId,
          PartNumberMarker: marker,
        }),
      );
      parts.push(...(page.Parts ?? []));
      marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
    } while (marker);
  } catch (error) {
    if (isNoSuchUpload(error)) return null;
    throw error;
  }
  return parts;
}

/**
 * Puts an upload's parts together into the file, once all `expected` parts
 * are there. Safe to run again: an upload
 * that was already completed is left as it is.
 */
export async function completeMultipart(
  key: string,
  uploadId: string,
  expected: number,
) {
  const parts = await listParts(key, uploadId);
  if (parts === null) return;
  if (parts.length !== expected) {
    throw new Error(`${parts.length} of ${expected} parts were uploaded.`);
  }
  parts.sort((a, b) => (a.PartNumber ?? 0) - (b.PartNumber ?? 0));
  await r2.client.send(
    new CompleteMultipartUploadCommand({
      Bucket: bucket(),
      Key: key,
      UploadId: uploadId,
      MultipartUpload: {
        Parts: parts.map(({ PartNumber, ETag }) => ({ PartNumber, ETag })),
      },
    }),
  );
}

/** Drops an upload's parts. One R2 no longer knows is left alone. */
export async function abortMultipart(key: string, uploadId: string) {
  try {
    await r2.client.send(
      new AbortMultipartUploadCommand({
        Bucket: bucket(),
        Key: key,
        UploadId: uploadId,
      }),
    );
  } catch (error) {
    if (!isNoSuchUpload(error)) throw error;
  }
}

function isNoSuchUpload(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === 'NoSuchUpload' ||
      (error as { Code?: string }).Code === 'NoSuchUpload')
  );
}
