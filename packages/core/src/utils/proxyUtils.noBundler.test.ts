import { describe, expect, it } from 'vite-plus/test';
import { getAllowList } from './proxyUtils.js';

// Without a bundler, for example when lib/ is loaded straight in a browser,
// import.meta.env is undefined. Each test file runs in its own page, so the
// allow list cache starts empty here.
describe('proxyUtils without a bundler', () => {
  it('should return an empty allow list if import.meta.env is undefined', () => {
    expect(getAllowList(undefined)).toStrictEqual([]);
    // The second call reads the cache.
    expect(getAllowList(undefined)).toStrictEqual([]);
  });
});
