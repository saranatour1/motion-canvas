// Measures the hosted editor in headless Chromium: how long a cold load takes
// until the editor is ready, and how much main-thread time playback and
// scrubbing cost with a busy scene. Prints RESULT lines.
//
// Usage (from a folder where `playwright` resolves):
//   node runtime.mjs http://localhost:4173/ [runs]
import {chromium} from 'playwright';

const url = process.argv[2] ?? 'http://localhost:4173/';
const runs = Number(process.argv[3] ?? 5);

const median = values => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
};

const ready = () =>
  !!document.querySelector('[data-slot="timeline"]') &&
  !!document.querySelector('canvas') &&
  !document.body.innerText.includes('Loading the project');

// 40 items, each moving across the scene with three keyframes.
function seedItems() {
  const items = [];
  for (let i = 0; i < 40; i++) {
    const kind = i % 3 === 0 ? 'circle' : 'rect';
    items.push({
      id: `seed-${i}`,
      type: kind,
      name: `${kind} ${i}`,
      scene: 'example',
      hidden: false,
      layer: 'front',
      values: {
        x: -800 + (i % 10) * 160,
        y: -400 + Math.floor(i / 10) * 200,
        width: 120,
        height: 80,
        size: 100,
        fill: '#68abdf',
      },
      keyframes: [
        {id: `k${i}a`, frame: 0, values: {x: -800, rotation: 0}},
        {id: `k${i}b`, frame: 120, values: {x: 800, rotation: 180}},
        {id: `k${i}c`, frame: 280, values: {x: -400, rotation: 360}},
      ],
    });
  }
  return items;
}

async function metrics(client) {
  const {metrics: list} = await client.send('Performance.getMetrics');
  return Object.fromEntries(list.map(({name, value}) => [name, value]));
}

const delta = (before, after, name) => (after[name] - before[name]) * 1000;

const browser = await chromium.launch();

// Cold loads, each in a fresh context with an empty cache.
const loads = [];
const bytes = [];
for (let run = 0; run < runs; run++) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url, {waitUntil: 'commit'});
  await page.waitForFunction(ready, null, {timeout: 60000, polling: 16});
  const result = await page.evaluate(() => ({
    readyAt: performance.now(),
    scripts: performance
      .getEntriesByType('resource')
      .filter(entry => /\.m?js(\?|$)/.test(entry.name))
      .reduce((sum, entry) => sum + entry.decodedBodySize, 0),
  }));
  loads.push(result.readyAt);
  bytes.push(result.scripts);
  console.log(
    `LOAD run ${run}: ready after ${result.readyAt.toFixed(0)} ms, ${(result.scripts / 1000).toFixed(0)} kB of scripts`,
  );
  await context.close();
}
console.log(
  `RESULT cold load to ready: median ${median(loads).toFixed(0)} ms over ${runs} runs`,
);
console.log(
  `RESULT scripts downloaded before ready: ${(median(bytes) / 1000).toFixed(0)} kB (uncompressed)`,
);

// Playback and scrubbing with 40 moving items.
const playback = [];
const scrub = [];
const fps = [];
for (let run = 0; run < Math.max(3, Math.ceil(runs / 2)); run++) {
  const context = await browser.newContext({
    viewport: {width: 1600, height: 1000},
  });
  const items = seedItems();
  await context.addInitScript(seeded => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(
        'motion-canvas-editor:items:project',
        JSON.stringify(seeded),
      );
      sessionStorage.setItem('seeded', '1');
    }
  }, items);
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Performance.enable');
  await page.goto(url);
  await page.waitForFunction(ready, null, {timeout: 60000, polling: 16});
  await page.waitForTimeout(1500);

  // Playback: five seconds.
  const before = await metrics(client);
  await page.evaluate(() => {
    window.__frames = 0;
    const tick = () => {
      window.__frames++;
      window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
  await page.getByRole('button', {name: 'Play'}).click();
  await page.waitForTimeout(5000);
  const frames = await page.evaluate(() => {
    cancelAnimationFrame(window.__raf);
    return window.__frames;
  });
  const after = await metrics(client);
  await page.getByRole('button', {name: 'Pause'}).click();
  const script = delta(before, after, 'ScriptDuration');
  const task = delta(before, after, 'TaskDuration');
  const layout =
    delta(before, after, 'LayoutDuration') +
    delta(before, after, 'RecalcStyleDuration');
  playback.push(task);
  fps.push(frames / 5);
  console.log(
    `PLAY run ${run}: busy ${task.toFixed(0)} ms (script ${script.toFixed(0)}, style+layout ${layout.toFixed(0)}) in 5 s, ${(frames / 5).toFixed(1)} fps`,
  );

  // Scrubbing: drag across the ruler in 150 steps.
  const ruler = page.locator('[data-slot="timeline-ruler"]').first();
  const box = await ruler.boundingBox();
  const beforeScrub = await metrics(client);
  const started = Date.now();
  if (box) {
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let step = 0; step <= 150; step++) {
      await page.mouse.move(
        box.x + 2 + ((box.width - 4) * step) / 150,
        box.y + box.height / 2,
      );
    }
    await page.mouse.up();
  }
  await page.waitForTimeout(300);
  const afterScrub = await metrics(client);
  const scrubTask = delta(beforeScrub, afterScrub, 'TaskDuration');
  scrub.push(scrubTask);
  console.log(
    `SCRUB run ${run}: busy ${scrubTask.toFixed(0)} ms for 150 moves, took ${Date.now() - started} ms`,
  );
  await context.close();
}
console.log(
  `RESULT playback main-thread busy time: median ${median(playback).toFixed(0)} ms per 5 s of playback`,
);
console.log(`RESULT playback frame rate: median ${median(fps).toFixed(1)} fps`);
console.log(
  `RESULT scrubbing main-thread busy time: median ${median(scrub).toFixed(0)} ms per 150 pointer moves`,
);
await browser.close();
