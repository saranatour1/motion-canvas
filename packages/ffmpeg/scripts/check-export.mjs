// Renders two short videos with the exporter, one without audio and one with,
// and checks them with ffprobe. CI runs it on Linux, macOS and Windows.
//
// It uses the built exporter, so build the package and its dependencies first:
// `vp run --filter "@saranatour1/ffmpeg..." build`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { ffmpegPath, ffprobePath } from 'ffmpeg-ffprobe-static';
import { FFmpegExporterServer } from '../lib/server/FFmpegExporterServer.js';

const width = 64;
const height = 48;
const fps = 30;
const frames = 30;
const sampleRate = 48000;
// RendererResult.Success in @saranatour1/core.
const success = 0;

function run(file, args) {
  const result = spawnSync(file, args, { encoding: 'utf8' });
  assert.equal(result.status, 0, `${file} failed:\n${result.stderr}`);
  return result.stdout;
}

async function render(name, settings) {
  const exporter = new FFmpegExporterServer(
    {
      name,
      range: [0, frames],
      fps,
      size: { x: width, y: height },
      resolutionScale: 1,
      colorSpace: 'srgb',
      background: null,
      exporter: { name: '@motion-canvas/ffmpeg', options: {} },
      sounds: [],
      duration: frames,
      fastStart: true,
      includeAudio: true,
      audioSampleRate: sampleRate,
      ...settings,
    },
    { output: 'output' },
  );
  await exporter.start();
  for (let i = 0; i < frames; i++) {
    const color = Buffer.from([i * 8, 255 - i * 8, 128, 255]);
    await exporter.handleFrame(
      Readable.from([Buffer.alloc(width * height * 4, color)]),
    );
  }
  await exporter.end(success);

  const file = path.join('output', `${name}.mp4`);
  return JSON.parse(
    run(ffprobePath, [
      '-v',
      'error',
      '-count_frames',
      '-show_streams',
      '-show_format',
      '-of',
      'json',
      file,
    ]),
  );
}

function check(name, probe, hasAudio) {
  const video = probe.streams.filter(s => s.codec_type === 'video');
  const audio = probe.streams.filter(s => s.codec_type === 'audio');
  const duration = Number(probe.format.duration);

  assert.equal(video.length, 1, `${name}: video streams`);
  assert.equal(video[0].width, width, `${name}: width`);
  assert.equal(video[0].height, height, `${name}: height`);
  assert.equal(video[0].r_frame_rate, `${fps}/1`, `${name}: frame rate`);
  assert.equal(Number(video[0].nb_read_frames), frames, `${name}: frames`);
  assert.ok(Math.abs(duration - frames / fps) < 0.1, `${name}: duration`);
  assert.equal(audio.length, hasAudio ? 1 : 0, `${name}: audio streams`);
  if (hasAudio) {
    assert.equal(
      Number(audio[0].sample_rate),
      sampleRate,
      `${name}: sample rate`,
    );
    const audioDuration = Number(audio[0].duration);
    assert.ok(
      Math.abs(audioDuration - frames / fps) < 0.1,
      `${name}: audio duration`,
    );
  }

  console.log(
    `${name}: ${video[0].width}x${video[0].height}, ` +
      `${video[0].r_frame_rate} fps, ${video[0].nb_read_frames} frames, ` +
      `${duration} s, ` +
      (hasAudio ? `audio at ${audio[0].sample_rate} Hz` : 'no audio'),
  );
}

const cwd = process.cwd();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'motion-canvas-ffmpeg-'));
// The exporter reads sounds from the working directory, like the project root
// of the dev server.
process.chdir(dir);
try {
  // Two seconds of a 440 Hz tone.
  run(ffmpegPath, [
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=440:duration=2',
    'tone.wav',
  ]);

  check('no-audio', await render('no-audio', {}), false);
  check(
    'with-audio',
    await render('with-audio', {
      audio: '/tone.wav',
      audioOffset: 0.25,
      sounds: [
        {
          audio: '/tone.wav',
          start: 0.5,
          gain: -6,
          offset: 0,
          realPlaybackRate: 2,
        },
      ],
    }),
    true,
  );
} finally {
  process.chdir(cwd);
  fs.rmSync(dir, { recursive: true, force: true });
}
