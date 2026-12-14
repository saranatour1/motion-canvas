import type {
  RendererResult,
  RendererSettings,
  Sound,
} from '@saranatour1/core';
import type { PluginConfig } from '@saranatour1/vite-plugin';
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import { ffmpegPath, ffprobePath } from 'ffmpeg-ffprobe-static';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import { ImageStream } from './ImageStream.js';

export interface FFmpegExporterSettings extends RendererSettings {
  audio?: string;
  audioOffset?: number;

  sounds: Sound[];
  duration: number;

  fastStart: boolean;
  includeAudio: boolean;
  audioSampleRate: number;
}

interface AudioFilter {
  filter: string;
  options: string | string[] | Record<string, string | number | undefined>;
}

function formatFilters(filters: AudioFilter[]): string {
  return filters
    .map(f => {
      let options: string[];
      if (typeof f.options === 'string') {
        options = [f.options];
      } else if (Array.isArray(f.options)) {
        options = f.options;
      } else {
        options = Object.entries(f.options)
          .filter(([, v]) => v !== undefined)
          .map(([k, v]) => `${k}=${v}`);
      }
      return `${f.filter}=${options.join(':')}`;
    })
    .join(',');
}

/**
 * Builds the arguments that ffmpeg runs with.
 *
 * @remarks
 * The frames come in on stdin as raw RGBA images, each sound is an input of
 * its own, and the sounds are mixed into one audio stream.
 *
 * @param settings - The exporter's settings.
 * @param output - The path of the video file.
 */
export function buildArguments(
  settings: FFmpegExporterSettings,
  output: string,
): string[] {
  const size = {
    x: Math.round(settings.size.x * settings.resolutionScale),
    y: Math.round(settings.size.y * settings.resolutionScale),
  };

  // Input image sequence
  const args = [
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s:v',
    `${size.x}x${size.y}`,
    '-r',
    `${settings.fps}`,
    '-i',
    'pipe:0',
  ];

  // Input audio
  const sounds = [...settings.sounds];
  if (settings.audio && settings.includeAudio) {
    sounds.push({
      audio: settings.audio,
      realPlaybackRate: 1,
      offset: settings.audioOffset ?? 0,
    });
  }

  const filterGraph: string[] = [];
  const streams: string[] = [];

  for (let i = 0; i < sounds.length; i++) {
    const sound = sounds[i];

    let trimmed = sound.start ?? 0;
    if (sound.offset < 0) {
      trimmed -= sound.offset * sound.realPlaybackRate;
    }

    if (trimmed !== 0) {
      args.push('-ss', `${trimmed}`);
    }
    args.push('-i', sound.audio.slice(1));

    const filters: AudioFilter[] = [];
    if (sound.end !== undefined) {
      filters.push({
        filter: 'atrim',
        options: { end: sound.end - trimmed },
      });
    }

    filters.push({
      filter: 'aresample',
      options: settings.audioSampleRate.toString(),
    });

    if (sound.gain) {
      filters.push({
        filter: 'volume',
        options: { volume: `${sound.gain}dB` },
      });
    }

    if (sound.realPlaybackRate !== 1) {
      const rate = Math.round(
        settings.audioSampleRate * sound.realPlaybackRate,
      );
      filters.push({
        filter: 'asetrate',
        options: { r: rate },
      });
      filters.push({
        filter: 'aresample',
        options: settings.audioSampleRate.toString(),
      });
    }

    if (sound.offset > 0) {
      const delay = Math.round(sound.offset * 1000);
      filters.push({
        filter: 'adelay',
        options: { delays: delay, all: 1 },
      });
    }

    if (filters.length > 0) {
      filterGraph.push(`[${i + 1}:a]${formatFilters(filters)}[a${i + 1}]`);
      streams.push(`[a${i + 1}]`);
    } else {
      streams.push(`[${i + 1}:a]`);
    }
  }

  args.push('-y');

  if (sounds.length > 0) {
    filterGraph.push(
      `${streams.join('')}amix=inputs=${sounds.length}:dropout_transition=0:normalize=0[a]`,
    );
    args.push('-filter_complex', filterGraph.join(';'));
  }

  // Output settings. ffmpeg needs an even width and height for yuv420p.
  const width = Math.round(size.x / 2) * 2;
  const height = Math.round(size.y / 2) * 2;
  args.push(
    '-r',
    `${settings.fps}`,
    '-filter:v',
    `scale=w=${width}:h=${height}`,
  );
  if (sounds.length > 0) {
    args.push('-map', '0:v', '-map', '[a]');
  }
  args.push('-pix_fmt', 'yuv420p', '-t', `${settings.duration / settings.fps}`);
  if (settings.fastStart) {
    args.push('-movflags', '+faststart');
  }
  args.push(output);

  return args;
}

/**
 * Checks that the ffmpeg and ffprobe binaries exist.
 *
 * @remarks
 * The install script of ffmpeg-ffprobe-static downloads them. pnpm 10 and
 * npm 12 skip install scripts that aren't allowed, which leaves them out.
 */
function checkBinaries() {
  const binaries = { ffmpeg: ffmpegPath, ffprobe: ffprobePath };
  for (const [name, file] of Object.entries(binaries)) {
    if (!file) {
      throw new Error(
        `ffmpeg-ffprobe-static has no ${name} binary for ${process.platform} ${process.arch}.`,
      );
    }
    if (!fs.existsSync(file)) {
      throw new Error(
        `The ${name} binary of ffmpeg-ffprobe-static is missing: ${file}. ` +
          'Its install script downloads the binaries. Allow that script and ' +
          'reinstall. With pnpm, add "ffmpeg-ffprobe-static: true" under ' +
          'allowBuilds in pnpm-workspace.yaml. With npm, add ' +
          '"ffmpeg-ffprobe-static": true under allowScripts in package.json.',
      );
    }
  }
}

/**
 * The server-side implementation of the FFmpeg video exporter.
 */
export class FFmpegExporterServer {
  private readonly stream: ImageStream;
  private readonly args: string[];
  private readonly promise: Promise<void>;
  private process: ChildProcessWithoutNullStreams | null = null;
  private resolve: () => void = () => {};
  private reject: (error: Error) => void = () => {};

  public constructor(
    settings: FFmpegExporterSettings,
    private readonly config: PluginConfig,
  ) {
    this.stream = new ImageStream({
      x: Math.round(settings.size.x * settings.resolutionScale),
      y: Math.round(settings.size.y * settings.resolutionScale),
    });
    this.args = buildArguments(
      settings,
      path.join(this.config.output, `${settings.name}.mp4`),
    );
    this.promise = new Promise<void>((resolve, reject) => {
      this.resolve = resolve;
      this.reject = reject;
    });
    // `end` awaits the promise. Until then, an ffmpeg error must not become
    // an unhandled rejection, which would stop the dev server.
    this.promise.catch(() => {});
  }

  public async start() {
    checkBinaries();
    if (!fs.existsSync(this.config.output)) {
      await fs.promises.mkdir(this.config.output, { recursive: true });
    }

    const child = spawn(ffmpegPath!, this.args, { windowsHide: true });
    this.process = child;
    child.on('error', this.reject);

    // ffmpeg logs its progress to stderr, ending lines with \r or \n.
    const lines: string[] = [];
    let pending = '';
    const log = (line: string) => {
      if (line === '') {
        return;
      }
      console.error(line);
      lines.push(line);
      if (lines.length > 20) {
        lines.shift();
      }
    };
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      const parts = (pending + chunk).split(/\r\n|\r|\n/);
      pending = parts.pop() ?? '';
      parts.forEach(log);
    });

    child.on('close', (code, signal) => {
      log(pending);
      if (signal) {
        this.reject(new Error(`ffmpeg was killed with signal ${signal}`));
      } else if (code) {
        this.reject(
          new Error(`ffmpeg exited with code ${code}: ${lines.join('\n')}`),
        );
      } else {
        this.resolve();
      }
    });

    this.stream.on('error', error => {
      this.reject(new Error(`Input stream error: ${error.message}`));
      child.kill();
    });
    // ffmpeg fails on its own when it can't read stdin.
    child.stdin.on('error', () => {});
    this.stream.pipe(child.stdin);

    // Fail the start, and so the render, if ffmpeg can't run, e.g. EACCES.
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
  }

  public async handleFrame(req: Readable) {
    await this.stream.pushImage(req);
  }

  public async end(result: RendererResult) {
    this.stream.pushImage(null);
    if (result === 1) {
      try {
        this.process?.kill('SIGKILL');
        await this.promise;
      } catch {
        // do nothing
      }
    } else {
      await this.promise;
    }
  }
}
