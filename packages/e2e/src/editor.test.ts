import type {Page, Request} from 'playwright';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from 'vite-plus/test';
import {App, start} from './app';

// The editor footer checks this URL for a newer Motion Canvas release.
const LatestVersionUrl =
  'https://registry.npmjs.org/@motion-canvas/core/latest';

describe('Editor', () => {
  let app: App;
  const errors: string[] = [];

  beforeAll(async () => {
    app = await start();
    app.page.on('pageerror', error => errors.push(String(error)));
    // Firefox doesn't report unhandled promise rejections as page errors.
    await app.page.exposeFunction('reportRejection', (reason: string) =>
      errors.push(reason),
    );
    await app.page.addInitScript(() => {
      window.addEventListener('unhandledrejection', event => {
        (
          window as unknown as {reportRejection: (reason: string) => void}
        ).reportRejection(String(event.reason));
      });
    });
  });

  afterAll(async () => {
    await app.stop();
  });

  afterEach(async () => {
    await app.page.unroute(LatestVersionUrl);
    errors.length = 0;
  });

  test('Loads when the npm registry is unreachable', async () => {
    await app.page.route(LatestVersionUrl, route => route.abort());
    await reloadAndCheckVersion(app.page);

    expect(errors).toEqual([]);
  });

  test('Loads when the npm registry returns an error', async () => {
    await app.page.route(LatestVersionUrl, route =>
      route.fulfill({status: 503, json: {error: 'Service Unavailable'}}),
    );
    await reloadAndCheckVersion(app.page);

    expect(errors).toEqual([]);
  });

  test('Shows when an update is available', async () => {
    await app.page.route(LatestVersionUrl, route =>
      route.fulfill({json: {version: '999.0.0'}}),
    );
    await reloadAndCheckVersion(app.page);

    expect(errors).toEqual([]);
    expect(await app.page.getByText('UPDATE AVAILABLE').isVisible()).toBe(true);
  });

  test('Bundles the code theme instead of loading it from a CDN', async () => {
    const requests: string[] = [];
    const onRequest = (request: Request) => requests.push(request.url());
    app.page.on('request', onRequest);
    try {
      await app.page.reload();
      await app.page.waitForSelector('main');
    } finally {
      app.page.off('request', onRequest);
    }

    expect(requests.filter(url => url.includes('unpkg.com'))).toEqual([]);
    const keywordColor = await app.page.evaluate(() => {
      const keyword = document.createElement('span');
      keyword.className = 'hljs-keyword';
      document.body.append(keyword);
      const color = getComputedStyle(keyword).color;
      keyword.remove();
      return color;
    });
    // `.hljs-keyword` in highlight.js's atom-one-dark theme: #c678dd.
    expect(keywordColor).toBe('rgb(198, 120, 221)');
  });
});

/**
 * Reloads the editor and waits until its version check has finished, plus a
 * moment for the page to handle the result.
 */
async function reloadAndCheckVersion(page: Page) {
  let onDone: (request: Request) => void = () => undefined;
  const checked = new Promise<void>(resolve => {
    onDone = request => {
      if (request.url() === LatestVersionUrl) resolve();
    };
  });
  page.on('requestfinished', onDone);
  page.on('requestfailed', onDone);

  try {
    await page.reload();
    await page.waitForSelector('main');
    await checked;
    await page.waitForTimeout(500);
  } finally {
    page.off('requestfinished', onDone);
    page.off('requestfailed', onDone);
  }
}
