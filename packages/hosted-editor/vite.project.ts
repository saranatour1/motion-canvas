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
export default defineConfig({
  root: path('../template'),
  publicDir: false,
  build: {
    outDir: path('./public/project'),
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        entryFileNames: 'project.js',
      },
    },
  },
  plugins: [motionCanvas()],
});
