interface ImportMetaEnv {
  /** The Convex deployment projects are saved to, set by `convex dev`. */
  readonly VITE_CONVEX_URL?: string;
  readonly PREVIEW_BUILD: boolean;
}

interface MediaObject {
  size: number;
  httpEtag: string;
  uploaded: Date;
  range?: { offset?: number; length?: number; suffix?: number };
  body?: ReadableStream;
  writeHttpMetadata(headers: Headers): void;
}

interface MediaBucket {
  head(key: string): Promise<MediaObject | null>;
  get(
    key: string,
    options: { range: Headers; onlyIf: Headers },
  ): Promise<MediaObject | null>;
}

declare module 'cloudflare:workers' {
  export const env: { MEDIA?: MediaBucket };
}
