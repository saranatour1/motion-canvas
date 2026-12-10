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
import {readFileSync, writeFileSync} from 'node:fs';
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

// Wrangler takes bindings from a config file only, so the R2 buckets set in
// `vite.config.ts` are written to one next to the build.
const buckets = [];
for (const [binding, options] of Object.entries(worker.env ?? {})) {
  if (options?.type !== 'r2') {
    console.error(`deploy.mjs doesn't pass on the ${binding} binding yet.`);
    process.exit(1);
  }
  buckets.push({binding, bucket_name: options.name});
}
const config = `${output}wrangler.deploy.json`;
writeFileSync(config, JSON.stringify({r2_buckets: buckets}, null, 2));

const args = [
  'exec',
  'wrangler',
  'deploy',
  '--config',
  config,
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
