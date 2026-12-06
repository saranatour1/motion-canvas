import path from 'path';
import type {Plugin, ResolvedConfig} from 'vite' with {
  'resolution-mode': 'import',
};
import {PluginOptions, ProjectData} from '../plugins';
import {createMeta} from '../utils';
import {getVersions} from '../versions';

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
      const {name, dir} = path.posix.parse(base);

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
      }} from '@motion-canvas/core';
import {MetaFile} from '@motion-canvas/core';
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
      const jsxImportSource = '@motion-canvas/2d/lib';

      return {
        build: {
          // Spelled out because Vite 7 dropped the 'modules' alias for this list.
          target: buildForEditor
            ? 'esnext'
            : ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
          assetsDir: './',
          ...(usesRolldown
            ? {rolldownOptions: bundlerOptions}
            : {rollupOptions: bundlerOptions}),
        },
        server: {
          port: config?.server?.port ?? 9000,
        },
        ...(usesRolldown
          ? {oxc: {jsx: {runtime: 'automatic', importSource: jsxImportSource}}}
          : {esbuild: {jsx: 'automatic', jsxImportSource}}),
        optimizeDeps: {
          entries: projects.map(project => project.filePath),
          exclude: ['preact', 'preact/*', '@preact/signals'],
        },
      };
    },
  };
}
