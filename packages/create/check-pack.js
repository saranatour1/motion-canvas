// Fails when the create package would be published without its templates.
// npm pack reads the "files" globs in package.json the way pnpm publish
// does, and some patterns silently leave the template directories out.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

const templates = fs
  .readdirSync(root, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && entry.name.startsWith('template-'))
  .map(entry => entry.name);

const expected = templates.flatMap(template =>
  fs
    .readdirSync(path.join(root, template), {
      recursive: true,
      withFileTypes: true,
    })
    .filter(entry => entry.isFile())
    .map(entry =>
      path
        .relative(root, path.join(entry.parentPath, entry.name))
        .split(path.sep)
        .join('/'),
    ),
);

const [pack] = JSON.parse(
  execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: root,
    encoding: 'utf8',
  }),
);
const packed = new Set(pack.files.map(file => file.path));
const missing = expected.filter(file => !packed.has(file));

if (templates.length === 0) {
  console.error(`${pack.name}: no template-* directories found in ${root}.`);
  process.exit(1);
}

if (missing.length > 0) {
  console.error(
    `${pack.name}@${pack.version} would be published without ${missing.length} template files:`,
  );
  for (const file of missing) {
    console.error(`  ${file}`);
  }
  console.error('Check the "files" field in packages/create/package.json.');
  process.exit(1);
}

console.log(
  `${pack.name}@${pack.version} packs all ${expected.length} template files (${templates.join(', ')}).`,
);
