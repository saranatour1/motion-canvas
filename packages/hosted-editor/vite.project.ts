import motionCanvas from '@saranatour1/vite-plugin';
import {fileURLToPath} from 'url';
import {defineConfig} from 'vite-plus';

const path = (relative: string) =>
  fileURLToPath(new URL(relative, import.meta.url));

// Builds the template project into public/project, where the app loads it at
// runtime. The project is compiled with the Motion Canvas JSX runtime, so it
// has its own build instead of going through the app's React build.
//
// The root is the template package, because the plugin names each project
// after its path from the root.
//
// The node library is a second entry, so that it shares the project's copy of
// the 2D library: the editor adds items to scenes with its classes.
export default defineConfig({
  root: path('../template'),
  publicDir: false,
  build: {
    outDir: path('./public/project'),
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        library: path('./project/library.ts'),
      },
      output: {
        entryFileNames: chunk =>
          chunk.name === 'library' ? 'library.js' : 'project.js',
      },
    },
  },
  plugins: [motionCanvas()],
});
