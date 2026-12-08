import * as fs from 'fs';
import * as http from 'http';
import {toMatchImageSnapshot} from 'jest-image-snapshot';
import {AddressInfo} from 'net';
import * as os from 'os';
import * as path from 'path';
import type {Browser, Page} from 'playwright';
import {fileURLToPath} from 'url';
import {build} from 'vite';
import {afterAll, beforeAll, describe, expect, test} from 'vite-plus/test';
import {Browsers, BrowserTypes} from './app';

expect.extend({toMatchImageSnapshot});

const Package = fileURLToPath(new URL('..', import.meta.url));
const Standalone = path.resolve(Package, '../player/dist/standalone.js');

// Building the project and launching a browser can take longer than Vitest's
// default of 10 seconds for a hook.
const HookTimeout = 60000;

const ContentTypes = new Map([
  ['.html', 'text/html'],
  ['.js', 'text/javascript'],
]);

describe('Player without a bundler', () => {
  let site: string;
  let server: http.Server;
  let origin: string;

  beforeAll(async () => {
    if (!fs.existsSync(Standalone)) {
      throw new Error(
        `${Standalone} is missing. Build the player first: pnpm run player:build`,
      );
    }

    // Lay the page out the way a user would deploy it: the built project, the
    // standalone player and an HTML page, side by side in one folder.
    site = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'mc-player-'));
    await build({
      root: Package,
      configFile: path.resolve(Package, 'vite.config.ts'),
      logLevel: 'warn',
      build: {
        outDir: site,
        emptyOutDir: true,
        // Put the project next to the page, without a hash in its name.
        rolldownOptions: {output: {entryFileNames: 'project.js'}},
      },
    });
    await fs.promises.copyFile(Standalone, path.join(site, 'standalone.js'));
    await fs.promises.copyFile(
      path.resolve(Package, 'tests/player.html'),
      path.join(site, 'index.html'),
    );

    // A plain static file server: it sends the files as they are, without
    // transforming them the way a Vite dev server would.
    server = http.createServer(async (request, response) => {
      const {pathname} = new URL(request.url, 'http://localhost');
      const file = path.join(site, pathname === '/' ? 'index.html' : pathname);
      if (!file.startsWith(site)) {
        response.writeHead(403).end();
        return;
      }
      try {
        const content = await fs.promises.readFile(file);
        response.setHeader(
          'Content-Type',
          ContentTypes.get(path.extname(file)) ?? 'application/octet-stream',
        );
        response.writeHead(200).end(content);
      } catch {
        response.writeHead(404).end();
      }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, HookTimeout);

  afterAll(async () => {
    if (server) {
      await new Promise(resolve => server.close(resolve));
    }
    if (site) {
      await fs.promises.rm(site, {recursive: true, force: true});
    }
  });

  describe.each(Browsers)('in %s', browserName => {
    let browser: Browser;
    let page: Page;
    const errors: string[] = [];
    const outsideRequests: string[] = [];

    beforeAll(async () => {
      browser = await BrowserTypes[browserName].launch({headless: true});
      page = await browser.newPage();
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => {
        if (message.type() === 'error') errors.push(message.text());
      });
      page.on('request', request => {
        const url = request.url();
        if (/^https?:/.test(url) && !url.startsWith(origin)) {
          outsideRequests.push(url);
        }
      });
    }, HookTimeout);

    afterAll(async () => {
      await browser?.close();
    });

    test('Loads the project and shows its first frame', async () => {
      await page.goto(origin);
      await page
        .waitForSelector('motion-canvas-player .overlay.state-ready', {
          state: 'attached',
        })
        .catch(error => {
          throw new Error(
            `The player didn't load the project. Page errors: ${JSON.stringify(errors)}\n${error}`,
          );
        });

      // The player draws the first frame after it's ready. Wait until the
      // canvas has an opaque pixel, then read it.
      const frame = await page.waitForFunction(() => {
        const player = document.querySelector('motion-canvas-player');
        const canvas = player.shadowRoot.querySelector('canvas');
        const pixel = canvas.getContext('2d').getImageData(0, 0, 1, 1).data;
        return pixel[3] === 255 && canvas.toDataURL('image/png');
      });
      const dataUrl = (await frame.jsonValue()) as string;
      const image = Buffer.from(dataUrl.split(',')[1], 'base64');

      // The same frame the editor renders in rendering.test.ts.
      expect(image).toMatchImageSnapshot({
        customSnapshotIdentifier: 'circle',
        failureThreshold: 0.0001,
        failureThresholdType: 'percent',
      });
      expect(errors).toEqual([]);
      expect(outsideRequests).toEqual([]);
    });
  });
});
