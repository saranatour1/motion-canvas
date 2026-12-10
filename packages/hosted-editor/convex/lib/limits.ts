// Every cap in one place.

/** Convex documents hold at most 1 MiB; this leaves room for the other fields. */
export const MAX_PROJECT_LENGTH = 900_000;

/** Workers take request bodies of up to 100 MB on the Free and Pro plans. */
export const MAX_UPLOAD_SIZE = 100 * 1024 * 1024;

/** How much a person can upload in all. */
export const MAX_UPLOADED_BYTES = 2 * 1024 * 1024 * 1024;

/** The kinds of files that can be uploaded, by the start of their type. */
export const UPLOAD_TYPES = ['image/', 'video/', 'audio/', 'font/'];
