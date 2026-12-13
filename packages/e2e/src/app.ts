import * as path from 'path';
import { BrowserType, Page, chromium, firefox, webkit } from 'playwright';
import { fileURLToPath } from 'url';
import { createServer } from 'vite';

const Root = fileURLToPath(new URL('.', import.meta.url));

export const BrowserTypes: Record<string, BrowserType> = {
  chromium,
  firefox,
  webkit,
};

/**
 * The browsers to test in. Set `E2E_BROWSER` to one of them to test only that
 * browser, as CI does in a separate job for each.
 */
export const Browsers = (() => {
  const name = process.env.E2E_BROWSER;
  if (!name) return Object.keys(BrowserTypes);
  if (!(name in BrowserTypes)) {
    throw new Error(
      `Unknown E2E_BROWSER "${name}". Use one of: ${Object.keys(BrowserTypes).join(', ')}.`,
    );
  }
  return [name];
})();

export interface App {
  page: Page;
  stop: () => Promise<void>;
}

export async function start(browserName: string): Promise<App> {
  const [browser, server] = await Promise.all([
    BrowserTypes[browserName].launch({
      headless: true,
    }),
    createServer({
      root: Root,
      configFile: path.resolve(Root, '../vite.config.ts'),
    }).then(server => server.listen()),
  ]);

  const page = await browser.newPage();
  await page.goto(`http://localhost:${server.config.server.port}`);
  await page.waitForSelector('main');

  return {
    page,
    async stop() {
      await Promise.all([browser.close(), server.close()]);
    },
  };
}
