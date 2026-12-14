import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const config = fileURLToPath(
  new URL('../../../wrangler.jsonc', import.meta.url),
);

const result = spawnSync(
  'vp',
  ['exec', 'wrangler', 'deploy', '--config', config, ...process.argv.slice(2)],
  { stdio: 'inherit' },
);
process.exit(result.status ?? 1);
