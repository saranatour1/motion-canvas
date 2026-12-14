import type { ExporterClass } from '@saranatour1/core';
import { makePlugin } from '@saranatour1/core';
import { FFmpegExporterClient } from './FFmpegExporterClient';

export default makePlugin({
  name: 'ffmpeg-plugin',
  exporters(): ExporterClass[] {
    return [FFmpegExporterClient];
  },
});
