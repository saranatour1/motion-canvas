import { describe, expect, test } from 'vite-plus/test';
import {
  buildArguments,
  type FFmpegExporterSettings,
} from './FFmpegExporterServer.js';

// The settings arrive from the browser as JSON, so the size is a plain object.
type Overrides = Partial<Omit<FFmpegExporterSettings, 'size'>> & {
  size?: { x: number; y: number };
};

function settings(overrides: Overrides): FFmpegExporterSettings {
  return {
    name: 'project',
    range: [0, Infinity],
    fps: 30,
    size: { x: 64, y: 48 },
    resolutionScale: 1,
    colorSpace: 'srgb',
    background: null,
    exporter: { name: '@motion-canvas/ffmpeg', options: {} },
    sounds: [],
    duration: 60,
    fastStart: false,
    includeAudio: true,
    audioSampleRate: 48000,
    ...overrides,
  } as FFmpegExporterSettings;
}

const input = [
  '-f',
  'rawvideo',
  '-pix_fmt',
  'rgba',
  '-s:v',
  '64x48',
  '-r',
  '30',
  '-i',
  'pipe:0',
];

describe('buildArguments', () => {
  test('Exports the frames alone when there is no audio', () => {
    const args = buildArguments(
      settings({ fastStart: true }),
      'output/project.mp4',
    );

    expect(args).toEqual([
      ...input,
      '-y',
      '-r',
      '30',
      '-filter:v',
      'scale=w=64:h=48',
      '-pix_fmt',
      'yuv420p',
      '-t',
      '2',
      '-movflags',
      '+faststart',
      'output/project.mp4',
    ]);
  });

  test('Delays the project audio by its offset', () => {
    const args = buildArguments(
      settings({ audio: '/audio/voice.wav', audioOffset: 1.5 }),
      'output/project.mp4',
    );

    expect(args).toEqual([
      ...input,
      '-i',
      'audio/voice.wav',
      '-y',
      '-filter_complex',
      '[1:a]aresample=48000,adelay=delays=1500:all=1[a1];' +
        '[a1]amix=inputs=1:dropout_transition=0:normalize=0[a]',
      '-r',
      '30',
      '-filter:v',
      'scale=w=64:h=48',
      '-map',
      '0:v',
      '-map',
      '[a]',
      '-pix_fmt',
      'yuv420p',
      '-t',
      '2',
      'output/project.mp4',
    ]);
  });

  test('Leaves out the project audio when includeAudio is false', () => {
    const args = buildArguments(
      settings({
        audio: '/audio/voice.wav',
        audioOffset: 1.5,
        includeAudio: false,
      }),
      'output/project.mp4',
    );

    expect(args).toEqual([
      ...input,
      '-y',
      '-r',
      '30',
      '-filter:v',
      'scale=w=64:h=48',
      '-pix_fmt',
      'yuv420p',
      '-t',
      '2',
      'output/project.mp4',
    ]);
  });

  test('Trims, adjusts and mixes several sounds', () => {
    const args = buildArguments(
      settings({
        // 101x75 at half resolution is 51x38, which the output rounds to an
        // even 52x38.
        size: { x: 101, y: 75 },
        resolutionScale: 0.5,
        fps: 24,
        duration: 36,
        audioSampleRate: 44100,
        sounds: [
          {
            audio: '/audio/a.wav',
            start: 1,
            end: 3,
            gain: -6,
            offset: 0.5,
            realPlaybackRate: 2,
          },
          {
            audio: '/audio/b.wav',
            gain: 3,
            offset: -0.25,
            realPlaybackRate: 1.5,
          },
        ],
      }),
      'output/project.mp4',
    );

    expect(args).toEqual([
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s:v',
      '51x38',
      '-r',
      '24',
      '-i',
      'pipe:0',
      '-ss',
      '1',
      '-i',
      'audio/a.wav',
      '-ss',
      '0.375',
      '-i',
      'audio/b.wav',
      '-y',
      '-filter_complex',
      '[1:a]atrim=end=2,aresample=44100,volume=volume=-6dB,' +
        'asetrate=r=88200,aresample=44100,adelay=delays=500:all=1[a1];' +
        '[2:a]aresample=44100,volume=volume=3dB,' +
        'asetrate=r=66150,aresample=44100[a2];' +
        '[a1][a2]amix=inputs=2:dropout_transition=0:normalize=0[a]',
      '-r',
      '24',
      '-filter:v',
      'scale=w=52:h=38',
      '-map',
      '0:v',
      '-map',
      '[a]',
      '-pix_fmt',
      'yuv420p',
      '-t',
      '1.5',
      'output/project.mp4',
    ]);
  });
});
