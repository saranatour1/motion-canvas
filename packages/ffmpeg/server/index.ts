import { Plugin, PLUGIN_OPTIONS, PluginConfig } from '@saranatour1/vite-plugin';
import { FFmpegBridge } from './FFmpegBridge.js';

export default (): Plugin => {
  let config: PluginConfig;
  return {
    name: 'motion-canvas/ffmpeg',
    [PLUGIN_OPTIONS]: {
      entryPoint: '@saranatour1/ffmpeg/lib/client',
      async config(value) {
        config = value;
      },
    },
    configureServer(server) {
      new FFmpegBridge(server, config);
    },
  };
};
