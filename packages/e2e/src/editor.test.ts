import type { Page, Request } from 'playwright';
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from 'vite-plus/test';
import { App, Browsers, start } from './app';

// The editor footer checks this URL for a newer Motion Canvas release.
const LatestVersionUrl = 'https://registry.npmjs.org/@saranatour1/core/latest';

describe.each(Browsers)('Editor in %s', browserName => {
  let app: App;
  let errors: string[];

  beforeAll(async () => {
    app = await start(browserName);
    errors = await collectErrors(app.page);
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
      route.fulfill({ status: 503, json: { error: 'Service Unavailable' } }),
    );
    await reloadAndCheckVersion(app.page);

    expect(errors).toEqual([]);
  });

  test('Shows when an update is available', async () => {
    await app.page.route(LatestVersionUrl, route =>
      route.fulfill({ json: { version: '999.0.0' } }),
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

  test('Loads when saved state is corrupt', async () => {
    await app.page.evaluate(() => {
      const keys = [
        ...Object.keys(localStorage),
        'project-timeline-offset',
        'project-viewport-zoom',
      ];
      for (const key of keys) {
        localStorage.setItem(key, '{');
      }
    });
    try {
      await app.page.reload();
      await app.page.waitForSelector('main');
      await app.page.waitForTimeout(500);

      expect(errors).toEqual([]);
    } finally {
      await app.page.evaluate(() => localStorage.clear());
    }
  });

  test('Loads when the browser blocks storage', async () => {
    // The editor page belongs to an implicit context that takes no new pages.
    const page = await app.page.context().browser()!.newPage();
    try {
      const pageErrors = await collectErrors(page);
      // Browsers set to block site data throw on any access to localStorage.
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException(
              'The operation is insecure.',
              'SecurityError',
            );
          },
        });
      });
      await page.goto(app.page.url());
      await page.waitForSelector('main');
      await page.waitForTimeout(500);

      expect(pageErrors).toEqual([]);
    } finally {
      await page.close();
    }
  });
});

/**
 * Collects the page's uncaught errors and unhandled promise rejections.
 */
async function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', error => {
    // WebKit reports this browser notice as an error. It means some resize
    // notifications wait for the next frame, which is harmless.
    if (error.message.startsWith('ResizeObserver loop')) return;
    errors.push(String(error));
  });
  // Firefox doesn't report unhandled promise rejections as page errors.
  await page.exposeFunction('reportRejection', (reason: string) =>
    errors.push(reason),
  );
  await page.addInitScript(() => {
    window.addEventListener('unhandledrejection', event => {
      (
        window as unknown as { reportRejection: (reason: string) => void }
      ).reportRejection(String(event.reason));
    });
  });
  return errors;
}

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
