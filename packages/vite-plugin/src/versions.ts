import fs from 'fs';
import {createRequire} from 'module';
import path from 'path';

export function getVersions() {
  return {
    core: loadVersion('@saranatour1/core'),
    two: loadVersion('@saranatour1/2d'),
    ui: loadVersion('@saranatour1/ui'),
    vitePlugin: loadVersion('..'),
  };
}

function loadVersion(module: string): string | null {
  try {
    const modulePath = path.dirname(
      createRequire(import.meta.url).resolve(`${module}/package.json`),
    );
    const packageJsonPath = path.resolve(modulePath, 'package.json');
    const packageJson = JSON.parse(fs.readFileSync(packageJsonPath).toString());
    return packageJson.version ?? null;
  } catch (_) {
    return null;
  }
}
