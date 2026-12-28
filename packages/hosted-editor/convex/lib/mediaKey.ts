const KEY = /^(?:[a-z0-9]+\/)?[0-9a-f]{64}$/;

/** A stored file's key, when it is a valid one. */
export const isMediaKey = (key: string) => KEY.test(key);
