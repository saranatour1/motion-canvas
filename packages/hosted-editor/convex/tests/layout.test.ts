import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vite-plus/test';

// Checks the rules in convex/README.md.

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path: string) => readFileSync(join(root, path), 'utf8');

function files(folder: string): string[] {
  return readdirSync(join(root, folder), {
    recursive: true,
    withFileTypes: true,
  })
    .filter(entry => entry.isFile() && entry.name.endsWith('.ts'))
    .map(entry => relative(root, join(entry.parentPath, entry.name)))
    .sort();
}

describe('convex layout', () => {
  test('api/ files only re-export the …Api object of their model/ file', () => {
    for (const file of files('api')) {
      const feature = file.slice('api/'.length, -'.ts'.length);
      const name = feature.split('/').pop();
      const source = read(file).trim();
      expect(source, file).toMatch(
        new RegExp(
          `^(?:'use node';\n\n)?import \\{ ${name}Api \\} from '(\\.\\./)+model/${feature}';\\n\\nexport const \\{[\\w,\\s]+\\} =\\s+${name}Api;$`,
        ),
      );
      expect(files('model'), file).toContain(`model/${feature}.ts`);
    }
  });

  test('lib/ has no Convex functions', () => {
    for (const file of files('lib')) {
      expect(read(file), file).not.toMatch(
        /(?<![.\w])(query|mutation|action|internalQuery|internalMutation|internalAction)\(\{/,
      );
    }
  });

  test('model/ exports public functions only inside its …Api object', () => {
    for (const file of files('model')) {
      const source = read(file);
      const exported = [
        ...source.matchAll(/export const (\w+) = (query|mutation|action)\(/g),
      ];
      expect(exported, file).toEqual([]);
    }
  });

  test('the README maps every file', () => {
    const readme = read('README.md');
    for (const file of [...files('api'), ...files('model'), ...files('lib')]) {
      expect(readme, `README.md misses ${file}`).toContain(`\`${file}\``);
    }
  });
});
