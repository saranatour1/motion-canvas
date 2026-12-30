const KEY = /^(?:[a-z0-9]+\/)?[0-9a-f]{64}$/;

export const isMediaKey = (key: string) => KEY.test(key);
