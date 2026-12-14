import * as fs from 'fs';
import { toMatchImageSnapshot } from 'jest-image-snapshot';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';
import { App, Browsers, start } from './app';

expect.extend({ toMatchImageSnapshot });

describe.each(Browsers)('Rendering in %s', browserName => {
  let app: App;

  beforeAll(async () => {
    app = await start(browserName);
  });

  afterAll(async () => {
    await app.stop();
  });

  test('Animation renders correctly', async () => {
    await app.page.click('#render');
    await app.page.waitForSelector('#render:not([data-rendering="true"])');

    const images = await readOutputFiles();
    for (const { name, content } of images) {
      expect(content).toMatchImageSnapshot({
        customSnapshotIdentifier: name,
        // Browsers antialias edges a little differently. Allow up to 0.01% of
        // the pixels, 10 in a 320x320 frame, to differ by more than the
        // default per-pixel threshold.
        failureThreshold: 0.0001,
        failureThresholdType: 'percent',
      });
    }
  });
});

async function readOutputFiles() {
  const files = await fs.promises.readdir('./output/project');
  const images = await Promise.all(
    files.map(async file => {
      const stat = await fs.promises.stat(`./output/project/${file}`);
      return stat.isDirectory()
        ? {
            name: file,
            content: await fs.promises.readFile(
              `./output/project/${file}/000000.png`,
            ),
          }
        : null;
    }),
  );

  return images.filter(image => image !== null);
}
