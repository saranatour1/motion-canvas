import fs from 'fs';
import {createRequire} from 'module';
import path from 'path';
import type {Plugin} from 'vite';

/**
 * Keeps MathJax's default font out of projects that use the Latex node.
 *
 * @remarks
 * MathJax's SVG output imports its default font as a fallback, but the Latex
 * node in `@motion-canvas/2d` renders with the TeX font. Pointing the fallback
 * at the TeX font leaves the default font's data out of the project. A project
 * that sets up MathJax itself, without choosing a font, gets the TeX font too.
 */
export function mathjaxPlugin(): Plugin {
  return {
    name: 'motion-canvas:mathjax',

    config(config) {
      const font = resolveTexFont(path.resolve(config.root ?? ''));
      if (!font) {
        return;
      }

      return {
        resolve: {
          alias: [
            {find: /^#default-font\/svg\/default\.js$/, replacement: font},
          ],
        },
      };
    },
  };
}

/**
 * Finds the TeX font's SVG entry that `@motion-canvas/2d` depends on.
 *
 * @remarks
 * The font is a dependency of 2d rather than of the project, so it's resolved
 * from 2d. Returns `null` when the project doesn't have 2d or the font isn't
 * where this expects it.
 *
 * @param root - The project's root directory.
 */
function resolveTexFont(root: string): string | null {
  try {
    const project = createRequire(path.join(root, 'package.json'));
    const twoD = createRequire(
      project.resolve('@motion-canvas/2d/package.json'),
    );
    const font = twoD.resolve('@mathjax/mathjax-tex-font/package.json');
    // The path that the package's `./js/*` export gives ES module imports.
    const entry = path.join(path.dirname(font), 'mjs/svg/default.js');
    return fs.existsSync(entry) ? entry : null;
  } catch {
    return null;
  }
}
