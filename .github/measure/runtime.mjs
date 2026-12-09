// Measures the hosted editor in headless Chromium: how long a cold load takes
// until the editor is ready, and how much main-thread time playback and
// scrubbing cost with a busy scene. Prints RESULT lines.
//
// Usage (from a folder where `playwright` resolves):
//   node runtime.mjs runs label=url [label=url ...]
// With two or more urls, every run measures each url in turn on the same
// machine, so their numbers can be compared directly.
import {chromium} from 'playwright';

const runs = Number(process.argv[2] ?? 5);
const targets = process.argv.slice(3).map(arg => {
  const at = arg.indexOf('=');
  return {label: arg.slice(0, at), url: arg.slice(at + 1)};
});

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
  // One item that doesn't move, picked for the playback with a selection.
  items.push({
    id: 'seed-static',
    type: 'rect',
    name: 'static box',
    scene: 'example',
    hidden: false,
    layer: 'front',
    values: {x: 0, y: 300, width: 200, height: 100, fill: '#ff6470'},
  });
  return items;
}

async function metrics(client) {
  const {metrics: list} = await client.send('Performance.getMetrics');
  return Object.fromEntries(list.map(({name, value}) => [name, value]));
}

const delta = (before, after, name) => (after[name] - before[name]) * 1000;


const browser = await chromium.launch();

// A 10 Mbps connection with 40 ms of latency, for the throttled loads.
const NETWORK = {
  offline: false,
  latency: 40,
  downloadThroughput: (10 * 1000 * 1000) / 8,
  uploadThroughput: (5 * 1000 * 1000) / 8,
};

async function coldLoad(url, throttled = false) {
  const context = await browser.newContext();
  const page = await context.newPage();
  if (throttled) {
    const client = await context.newCDPSession(page);
    await client.send('Network.enable');
    await client.send('Network.emulateNetworkConditions', NETWORK);
  }
  await page.goto(url, {waitUntil: 'commit'});
  await page.waitForFunction(ready, null, {timeout: 60000, polling: 16});
  const result = await page.evaluate(() => ({
    readyAt: performance.now(),
    scripts: performance
      .getEntriesByType('resource')
      .filter(entry => /\.m?js(\?|$)/.test(entry.name))
      .reduce((sum, entry) => sum + entry.decodedBodySize, 0),
    transferred: performance
      .getEntriesByType('resource')
      .reduce((sum, entry) => sum + entry.transferSize, 0),
  }));
  await context.close();
  return result;
}

async function interaction(url) {
  const context = await browser.newContext({
    viewport: {width: 1600, height: 1000},
  });
  await context.addInitScript(seeded => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem(
        'motion-canvas-editor:items:project',
        JSON.stringify(seeded),
      );
      sessionStorage.setItem('seeded', '1');
    }
  }, seedItems());
  const page = await context.newPage();
  const client = await context.newCDPSession(page);
  await client.send('Performance.enable');
  await page.goto(url);
  await page.waitForFunction(ready, null, {timeout: 60000, polling: 16});
  await page.waitForTimeout(1500);

  const before = await metrics(client);
  await page.evaluate(() => {
    window.__frames = 0;
    const tick = () => {
      window.__frames++;
      window.__raf = requestAnimationFrame(tick);
    };
    window.__raf = requestAnimationFrame(tick);
  });
  await page.getByRole('button', {name: 'Play', exact: true}).click();
  await page.waitForTimeout(5000);
  const frames = await page.evaluate(() => {
    cancelAnimationFrame(window.__raf);
    return window.__frames;
  });
  const after = await metrics(client);
  await page.getByRole('button', {name: 'Pause', exact: true}).click();

  const ruler = page.locator('[data-slot="timeline-ruler"]').first();
  const box = await ruler.boundingBox();
  const beforeScrub = await metrics(client);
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

  // Playback again, with the item that doesn't move selected.
  let selTask = NaN;
  let selScript = NaN;
  try {
    await page.getByText('static box', {exact: true}).first().click();
    await page.waitForTimeout(500);
    const beforeSel = await metrics(client);
    await page.getByRole('button', {name: 'Play', exact: true}).click();
    await page.waitForTimeout(5000);
    const afterSel = await metrics(client);
    await page.getByRole('button', {name: 'Pause', exact: true}).click();
    selTask = delta(beforeSel, afterSel, 'TaskDuration');
    selScript = delta(beforeSel, afterSel, 'ScriptDuration');
  } catch (error) {
    console.log('selected playback failed:', String(error).slice(0, 200));
  }
  await context.close();
  return {
    playTask: delta(before, after, 'TaskDuration'),
    playScript: delta(before, after, 'ScriptDuration'),
    playLayout:
      delta(before, after, 'LayoutDuration') +
      delta(before, after, 'RecalcStyleDuration'),
    fps: frames / 5,
    scrubTask: delta(beforeScrub, afterScrub, 'TaskDuration'),
    scrubScript: delta(beforeScrub, afterScrub, 'ScriptDuration'),
    selTask,
    selScript,
  };
}

const results = Object.fromEntries(targets.map(({label}) => [label, {}]));
const push = (label, key, value) =>
  (results[label][key] ??= []).push(value);

for (let run = 0; run < runs; run++) {
  for (const {label, url} of run % 2 ? [...targets].reverse() : targets) {
    const load = await coldLoad(url);
    push(label, 'ready', load.readyAt);
    push(label, 'scripts', load.scripts / 1000);
    console.log(`LOAD ${label} run ${run}: ready after ${load.readyAt.toFixed(0)} ms, ${(load.scripts / 1000).toFixed(0)} kB of scripts`);
  }
}
for (let run = 0; run < Math.max(3, Math.ceil(runs / 2)); run++) {
  for (const {label, url} of run % 2 ? [...targets].reverse() : targets) {
    const load = await coldLoad(url, true);
    push(label, 'slowReady', load.readyAt);
    push(label, 'transferred', load.transferred / 1000);
    console.log(`SLOW ${label} run ${run}: ready after ${load.readyAt.toFixed(0)} ms, ${(load.transferred / 1000).toFixed(0)} kB sent over the network`);
  }
}
const interactionRuns = Math.max(3, Math.ceil(runs / 2));
for (let run = 0; run < interactionRuns; run++) {
  for (const {label, url} of run % 2 ? [...targets].reverse() : targets) {
    const r = await interaction(url);
    for (const [key, value] of Object.entries(r)) push(label, key, value);
    console.log(`PLAY ${label} run ${run}: busy ${r.playTask.toFixed(0)} ms, script ${r.playScript.toFixed(0)} ms, style+layout ${r.playLayout.toFixed(0)} ms, ${r.fps.toFixed(1)} fps; SCRUB busy ${r.scrubTask.toFixed(0)} ms, script ${r.scrubScript.toFixed(0)} ms; SELECTED busy ${r.selTask.toFixed(0)} ms, script ${r.selScript.toFixed(0)} ms`);
  }
}

const names = {
  ready: 'cold load to ready (ms)',
  scripts: 'scripts before ready (kB)',
  slowReady: 'cold load to ready on 10 Mbps, 40 ms (ms)',
  transferred: 'bytes over the network before ready (kB)',
  playTask: 'playback busy per 5 s (ms)',
  playScript: 'playback script per 5 s (ms)',
  playLayout: 'playback style+layout per 5 s (ms)',
  fps: 'playback fps',
  scrubTask: 'scrub busy per 150 moves (ms)',
  scrubScript: 'scrub script per 150 moves (ms)',
  selTask: 'playback busy with an item selected, per 5 s (ms)',
  selScript: 'playback script with an item selected, per 5 s (ms)',
};
for (const [key, name] of Object.entries(names)) {
  const cells = targets.map(
    ({label}) => `${label} ${median(results[label][key]).toFixed(key === 'fps' ? 1 : 0)}`,
  );
  console.log(`RESULT ${name}: ${cells.join(' | ')}`);
}
await browser.close();
