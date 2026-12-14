import fs from 'fs';
import { createRequire } from 'module';
import path from 'path';
import type { Plugin as EsbuildPlugin } from 'esbuild';
import type { Plugin, Rolldown } from 'vite';

/**
 * Sets up the MathJax packages that the Latex node in `@saranatour1/2d` uses.
 *
 * @remarks
 * MathJax's SVG output imports its default font as a fallback, but the Latex
 * node renders with the TeX font. Pointing the fallback at the TeX font leaves
 * the default font's data out of the project. A project that sets up MathJax
 * itself, without choosing a font, gets the TeX font too.
 *
 * The TeX font imports `@mathjax/src` without declaring it as a dependency.
 * Package managers that only let a package import what it declares, such as
 * Yarn Plug'n'Play, fail on those imports, so the plugin resolves them from
 * 2d, which depends on `@mathjax/src`.
 */
export function mathjaxPlugin(): Plugin {
  let mathjax: MathJaxPaths | null = null;
  const fontImports = fontImportsPlugin(() => mathjax);

  return {
    name: 'motion-canvas:mathjax',

    config(config) {
      mathjax = resolveMathJax(path.resolve(config.root ?? ''));
      if (!mathjax) {
        return;
      }

      return {
        resolve: {
          alias: [
            {
              find: /^#default-font\/svg\/default\.js$/,
              replacement: mathjax.fontEntry,
            },
          ],
        },
        // The dependency optimizer doesn't run the project's plugins. Vite 8
        // pre-bundles dependencies with Rolldown, earlier versions with esbuild.
        optimizeDeps: this?.meta?.rolldownVersion
          ? { rolldownOptions: { plugins: [fontImports] } }
          : { esbuildOptions: { plugins: [esbuildFontImports(mathjax)] } },
      };
    },

    resolveId: fontImports.resolveId,
  };
}

interface MathJaxPaths {
  /**
   * The `package.json` of `@saranatour1/2d`.
   */
  twoD: string;
  /**
   * The directory of the TeX font that 2d depends on.
   */
  font: string;
  /**
   * The font's SVG entry.
   */
  fontEntry: string;
}

/**
 * Resolves the TeX font's imports of `@mathjax/src` as if 2d made them.
 *
 * @remarks
 * The hook runs before Vite's own resolver. That resolver finds a copy of
 * `@mathjax/src` for the font when the project depends on one itself, and
 * that copy can be a different version from the one 2d uses. The dependency
 * optimizer already runs this plugin first, so the build and the dev server
 * give the font the same copy.
 *
 * @param paths - Returns the MathJax paths, or `null` when there are none.
 */
function fontImportsPlugin(
  paths: () => MathJaxPaths | null,
): Rolldown.Plugin & Pick<Plugin, 'resolveId'> {
  return {
    name: 'motion-canvas:mathjax-font-imports',
    resolveId: {
      order: 'pre',
      filter: { id: /^@mathjax\/src\// },
      async handler(
        this: Rolldown.PluginContext,
        source: string,
        importer: string | undefined,
        options: {
          kind?: Rolldown.ImportKind;
          custom?: Rolldown.CustomPluginOptions;
          isEntry: boolean;
        },
      ) {
        const mathjax = paths();
        if (
          !mathjax ||
          !importer ||
          !source.startsWith('@mathjax/src/') ||
          !isInside(mathjax.font, importer)
        ) {
          return null;
        }

        return this.resolve(source, mathjax.twoD, {
          kind: options.kind,
          custom: options.custom,
          isEntry: options.isEntry,
          skipSelf: true,
        });
      },
    },
  };
}

/**
 * Does what the plugin does for MathJax in the esbuild dependency optimizer of
 * Vite 7 and earlier.
 *
 * @remarks
 * That optimizer leaves imports that start with `#` to esbuild, which doesn't
 * apply the project's aliases, so this points the default font at the TeX
 * font too.
 *
 * @param mathjax - The MathJax paths.
 */
function esbuildFontImports(mathjax: MathJaxPaths): EsbuildPlugin {
  return {
    name: 'motion-canvas:mathjax-font-imports',
    setup(build) {
      build.onResolve({ filter: /^#default-font\/svg\/default\.js$/ }, () => ({
        path: mathjax.fontEntry,
      }));
      build.onResolve({ filter: /^@mathjax\/src\// }, args => {
        if (!isInside(mathjax.font, args.importer)) {
          return undefined;
        }

        return build.resolve(args.path, {
          kind: args.kind,
          importer: mathjax.twoD,
          resolveDir: path.dirname(mathjax.twoD),
        });
      });
    },
  };
}

/**
 * Finds the MathJax packages that `@saranatour1/2d` depends on.
 *
 * @remarks
 * The font is a dependency of 2d rather than of the project, so it's resolved
 * from 2d. Returns `null` when the project doesn't have 2d or the font isn't
 * where this expects it.
 *
 * @param root - The project's root directory.
 */
function resolveMathJax(root: string): MathJaxPaths | null {
  try {
    const project = createRequire(path.join(root, 'package.json'));
    const twoD = project.resolve('@saranatour1/2d/package.json');
    const font = path.dirname(
      createRequire(twoD).resolve('@mathjax/mathjax-tex-font/package.json'),
    );
    // The path that the package's `./js/*` export gives ES module imports.
    const fontEntry = path.join(font, 'mjs/svg/default.js');
    return fs.existsSync(fontEntry) ? { twoD, font, fontEntry } : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether a module ID points to a file inside a directory.
 *
 * @param directory - The absolute path of the directory.
 * @param id - The module ID, which may end with a query.
 */
function isInside(directory: string, id: string): boolean {
  const relative = path.relative(directory, path.resolve(id.split('?')[0]));
  return (
    relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative)
  );
}
