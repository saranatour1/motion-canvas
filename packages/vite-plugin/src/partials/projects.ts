import path from 'path';
import type { Plugin, ResolvedConfig } from 'vite';
import { PluginOptions, ProjectData } from '../plugins.js';
import { createMeta } from '../utils.js';
import { getVersions } from '../versions.js';

const PROJECT_QUERY_REGEX = /[?&]project\b/;

interface ProjectPluginConfig {
  buildForEditor?: boolean;
  plugins: PluginOptions[];
  projects: ProjectData[];
}

export function projectsPlugin({
  buildForEditor,
  plugins,
  projects,
}: ProjectPluginConfig): Plugin {
  const versions = JSON.stringify(getVersions());
  let config: ResolvedConfig;
  return {
    name: 'motion-canvas:project',

    configResolved(resolvedConfig) {
      config = resolvedConfig;
    },

    async load(id) {
      if (!PROJECT_QUERY_REGEX.test(id)) {
        return;
      }

      const [base] = id.split('?');
      const { name, dir } = path.posix.parse(base);

      const runsInEditor = buildForEditor || config.command === 'serve';
      const metaFile = `${name}.meta`;
      await createMeta(path.join(dir, metaFile));

      const imports: string[] = [];
      const pluginNames: string[] = [];
      let index = 0;
      for (const plugin of plugins) {
        if (plugin.entryPoint) {
          const pluginName = `plugin${index}`;
          let options = (await plugin.runtimeConfig?.()) ?? '';
          if (typeof options !== 'string') {
            options = JSON.stringify(options);
          }

          imports.push(`import ${pluginName} from '${plugin.entryPoint}'`);
          pluginNames.push(`${pluginName}(${options})`);
          index++;
        }
      }

      /* language=typescript */
      return `\
${imports.join('\n')}
import {${
        runsInEditor ? 'editorBootstrap' : 'bootstrap'
      }} from '@saranatour1/core';
import {MetaFile} from '@saranatour1/core';
        import metaFile from './${metaFile}';
        import config from './${name}';
        import settings from 'virtual:settings.meta';
        export default ${runsInEditor ? 'await editorBootstrap' : 'bootstrap'}(
          '${name}',
          ${versions},
          [${pluginNames.join(', ')}],
          config,
          metaFile,
          settings,
        );`;
    },

    config(config) {
      // Vite 8 bundles with Rolldown and transforms with Oxc: it renamed
      // `rollupOptions` to `rolldownOptions` and warns when a plugin sets
      // `esbuild`. `rolldownVersion` is only set when Vite runs on Rolldown, and
      // `this` is undefined in this hook before Vite 7.
      const usesRolldown = !!this?.meta?.rolldownVersion;
      const bundlerOptions = {
        preserveEntrySignatures: 'strict' as const,
        input: Object.fromEntries(
          projects.map(project => [
            project.name,
            project.filePath + '?project',
          ]),
        ),
      };
      const jsxImportSource = '@saranatour1/2d/lib';

      return {
        build: {
          // The browsers Motion Canvas supports: Vite 8's default target, written
          // out so projects on Vite 4-6 build for the same ones. Keep in sync
          // with @motion-canvas/internal/vite/browser-targets.
          target: buildForEditor
            ? 'esnext'
            : ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'],
          assetsDir: './',
          ...(usesRolldown
            ? { rolldownOptions: bundlerOptions }
            : { rollupOptions: bundlerOptions }),
        },
        server: {
          port: config?.server?.port ?? 9000,
        },
        ...(usesRolldown
          ? {
              oxc: {
                jsx: { runtime: 'automatic', importSource: jsxImportSource },
              },
            }
          : { esbuild: { jsx: 'automatic', jsxImportSource } }),
        optimizeDeps: {
          entries: projects.map(project => project.filePath),
          exclude: ['preact', 'preact/*', '@preact/signals'],
        },
      };
    },
  };
}
