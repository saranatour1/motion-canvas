// The parts of the Workers runtime the media route uses, typed here instead of
// adding `@cloudflare/workers-types`.

interface MediaRange {
  offset?: number;
  length?: number;
  suffix?: number;
}

interface MediaObject {
  readonly size: number;
  readonly httpEtag: string;
  readonly range?: MediaRange;
  writeHttpMetadata(headers: Headers): void;
}

interface MediaObjectBody extends MediaObject {
  readonly body: ReadableStream<Uint8Array>;
}

interface MediaBucket {
  head(key: string): Promise<MediaObject | null>;
  get(
    key: string,
    options?: {range?: Headers; onlyIf?: Headers},
  ): Promise<MediaObject | MediaObjectBody | null>;
  put(
    key: string,
    value: ReadableStream<Uint8Array>,
    options?: {httpMetadata?: {contentType?: string}},
  ): Promise<unknown>;
  delete(key: string): Promise<void>;
}

declare module 'cloudflare:workers' {
  export const env: {
    /** The R2 bucket for uploaded media, bound in `vite.config.ts`. */
    MEDIA?: MediaBucket;
  };
}

/** A stream that checks the length of what passes through it. */
declare class FixedLengthStream extends TransformStream<
  Uint8Array,
  Uint8Array
> {
  constructor(length: number);
}

interface DigestStream extends WritableStream<Uint8Array> {
  readonly digest: Promise<ArrayBuffer>;
}

interface Crypto {
  DigestStream: new (algorithm: string) => DigestStream;
}
