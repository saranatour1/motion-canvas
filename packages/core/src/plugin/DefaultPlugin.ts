import { ImageExporter } from '../app/ImageExporter.js';
import { makePlugin } from './makePlugin.js';

/**
 * The default plugin included in every Motion Canvas project.
 *
 * @internal
 */
export default makePlugin({
  name: '@motion-canvas/core/default',
  exporters() {
    return [ImageExporter];
  },
});
