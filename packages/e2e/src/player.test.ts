import * as fs from 'fs';
import * as http from 'http';
import { toMatchImageSnapshot } from 'jest-image-snapshot';
import { AddressInfo } from 'net';
import * as os from 'os';
import * as path from 'path';
import type { Browser, Page } from 'playwright';
import { fileURLToPath } from 'url';
import { build } from 'vite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  test,
} from 'vite-plus/test';
import { Browsers, BrowserTypes } from './app';

expect.extend({ toMatchImageSnapshot });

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
        rolldownOptions: { output: { entryFileNames: 'project.js' } },
      },
    });
    await fs.promises.copyFile(Standalone, path.join(site, 'standalone.js'));
    await fs.promises.copyFile(
      path.resolve(Package, 'tests/player.html'),
      path.join(site, 'index.html'),
    );
    await fs.promises.copyFile(
      path.resolve(Package, 'tests/player-auto.html'),
      path.join(site, 'auto.html'),
    );

    // A plain static file server: it sends the files as they are, without
    // transforming them the way a Vite dev server would.
    server = http.createServer(async (request, response) => {
      const { pathname } = new URL(request.url, 'http://localhost');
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
      await fs.promises.rm(site, { recursive: true, force: true });
    }
  });

  describe.each(Browsers)('in %s', browserName => {
    let browser: Browser;
    let page: Page;
    const errors: string[] = [];
    const outsideRequests: string[] = [];

    beforeAll(async () => {
      browser = await BrowserTypes[browserName].launch({ headless: true });
    }, HookTimeout);

    // Each test gets a page of its own. Navigating away from a playing
    // animation can log errors in Firefox that belong to the old page.
    beforeEach(async () => {
      page?.removeAllListeners();
      await page?.close();
      errors.length = 0;
      outsideRequests.length = 0;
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

    /**
     * Wait until the overlay of the player is ready and shows the given state.
     * The overlay gets the `auto` class in auto mode, where clicks don't pause
     * the animation, and the `playing` class while the animation plays.
     */
    async function expectPlayer(state: { auto: boolean; playing: boolean }) {
      const selector =
        'motion-canvas-player .overlay.state-ready' +
        (state.auto ? '.auto' : ':not(.auto)') +
        (state.playing ? '.playing' : ':not(.playing)');
      await page
        .waitForSelector(selector, { state: 'attached', timeout: 10000 })
        .catch(async error => {
          const actual = await page.evaluate(
            () =>
              document
                .querySelector('motion-canvas-player')
                ?.shadowRoot.querySelector('.overlay')?.className,
          );
          throw new Error(
            `Expected the player to be ${JSON.stringify(state)}, but its overlay is "${actual}". Page errors: ${JSON.stringify(errors)}\n${error}`,
          );
        });
    }

    function setAuto(value: string | null) {
      return page.evaluate(value => {
        const player = document.querySelector('motion-canvas-player');
        if (value === null) {
          player.removeAttribute('auto');
        } else {
          player.setAttribute('auto', value);
        }
      }, value);
    }

    // The pointer rests in the margin of the page, outside the player.
    const moveAway = () => page.mouse.move(1, 1);

    test('Shows a play button without the auto attribute', async () => {
      await page.goto(origin);
      await expectPlayer({ auto: false, playing: false });
      expect(errors).toEqual([]);
    });

    test('Plays on a loop with a bare auto attribute', async () => {
      await page.goto(`${origin}/auto.html`);
      await expectPlayer({ auto: true, playing: true });

      // The project has two scenes. Seeing two different frames on the canvas
      // shows that the animation moves on by itself.
      await page.waitForFunction(() => {
        const player = document.querySelector('motion-canvas-player');
        const canvas = player.shadowRoot.querySelector('canvas');
        const seen = ((window as any).seenFrames ??= new Set<string>());
        seen.add(canvas.toDataURL('image/png'));
        return seen.size >= 2;
      });

      // Auto mode has no controls: a click doesn't pause it.
      await page.click('motion-canvas-player');
      await expectPlayer({ auto: true, playing: true });
      expect(errors).toEqual([]);
    });

    test('Takes auto={true} from React as a bare attribute', async () => {
      await page.goto(origin);
      await expectPlayer({ auto: false, playing: false });

      // React 19 assigns a prop to the element's property of the same name
      // when the element has one, and sets the attribute otherwise, with an
      // empty value for `true`.
      await page.evaluate(() => {
        'use strict';
        const player = document.querySelector('motion-canvas-player') as any;
        if ('auto' in player) {
          player.auto = true;
        } else {
          player.setAttribute('auto', '');
        }
      });
      await expectPlayer({ auto: true, playing: true });
      expect(errors).toEqual([]);
    });

    test('Keeps the other values of the auto attribute working', async () => {
      await page.goto(`${origin}/auto.html`);
      await expectPlayer({ auto: true, playing: true });

      // "hover" plays the animation only while the pointer is over the player.
      await setAuto('hover');
      await page.hover('motion-canvas-player');
      await expectPlayer({ auto: true, playing: true });
      await moveAway();
      await expectPlayer({ auto: true, playing: false });
      await page.hover('motion-canvas-player');
      await expectPlayer({ auto: true, playing: true });
      await moveAway();
      await expectPlayer({ auto: true, playing: false });

      // "false" turns auto mode off, so the play button works again.
      await setAuto('false');
      await expectPlayer({ auto: false, playing: false });
      await page.click('motion-canvas-player');
      await expectPlayer({ auto: false, playing: true });
      await page.click('motion-canvas-player');
      await expectPlayer({ auto: false, playing: false });
      await moveAway();

      // "true", as pages written for earlier versions use it, still loops.
      await setAuto('true');
      await expectPlayer({ auto: true, playing: true });

      // Removing the attribute turns auto mode off and gives the controls back.
      // Like removing `autoplay` from a playing video, it doesn't pause the
      // animation by itself; a click does.
      await setAuto(null);
      await expectPlayer({ auto: false, playing: true });
      await page.click('motion-canvas-player');
      await expectPlayer({ auto: false, playing: false });
      expect(errors).toEqual([]);
    });
  });
});
