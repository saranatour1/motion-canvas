// Deploys the built editor with Wrangler.
//
// The Cloudflare Vite plugin 2.x writes its build to `.cloudflare/output/v1`,
// which Wrangler doesn't read on its own. This passes the Worker's settings
// from that output to `wrangler deploy`, so `vite.config.ts` stays the only
// place they are set. Any extra arguments, such as `--dry-run`, are passed on.
//
// Wrangler reads CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID from the
// environment. Never put them in this repository.
//
// Run it through the package scripts, which put `vp` on the PATH.
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const output = fileURLToPath(
  new URL('../.cloudflare/output/v1/workers/default/', import.meta.url),
);

let worker;
try {
  worker = JSON.parse(readFileSync(`${output}worker.config.json`, 'utf8'));
} catch {
  console.error('No build found. Run `pnpm build` first.');
  process.exit(1);
}

const args = [
  'exec',
  'wrangler',
  'deploy',
  `${output}bundle/${worker.manifest.mainModule}`,
  '--name',
  worker.name,
  '--compatibility-date',
  worker.compatibilityDate,
  '--assets',
  `${output}assets`,
  ...(worker.compatibilityFlags ?? []).flatMap(flag => [
    '--compatibility-flags',
    flag,
  ]),
  ...process.argv.slice(2),
];

const result = spawnSync('vp', args, {stdio: 'inherit'});
process.exit(result.status ?? 1);
