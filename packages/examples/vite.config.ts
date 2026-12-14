import motionCanvas from '@saranatour1/vite-plugin';
import { defineConfig, lazyPlugins } from 'vite-plus';

export default defineConfig({
  plugins: lazyPlugins(() => [
    motionCanvas({
      project: [
        './src/quickstart.ts',
        './src/tex.ts',
        './src/tweening-linear.ts',
        './src/tweening-cubic.ts',
        './src/tweening-color.ts',
        './src/tweening-vector.ts',
        './src/tweening-visualiser.ts',
        './src/node-signal.ts',
        './src/code-block.ts',
        './src/code.ts',
        './src/random.ts',
        './src/layout.ts',
        './src/layout-group.ts',
        './src/positioning.ts',
        './src/media-image.ts',
        './src/media-video.ts',
        './src/components.ts',
        './src/logging.ts',
        './src/transitions.ts',
        './src/tweening-spring.ts',
        './src/tweening-save-restore.ts',
        './src/presentation.ts',
      ],
    }),
  ]),
  build: {
    rolldownOptions: {
      output: {
        dir: '../docs/static/examples',
        // The vite-plugin names each project entry after its path without the
        // extension, e.g. `src/quickstart`. The docs load the projects from
        // `/examples/<file name>.js`, so drop the folders from the name.
        entryFileNames: ({ name }) =>
          `${name.slice(name.lastIndexOf('/') + 1)}.js`,
      },
    },
  },
});
