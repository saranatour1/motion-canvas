import type {
  Exporter,
  Project,
  RendererSettings,
  Scene,
} from '@saranatour1/core';
import {
  Renderer,
  RendererResult,
  setVideoFrameReader,
} from '@saranatour1/core';
import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny';
import { valuesAt } from '../items/keyframes';
import { canRenderVideo } from './support';
import { createFrameReader } from './frameReader';
import { type SoundRange, decodeSoundRange } from './soundRange';
import { fileTime, playsSound, soundGain, speedOf } from '../items/sound';
import { stretch } from '../sound/stretch';
import { codeErrorOf } from '../items/itemCode';
import { SceneItems } from '../items/sceneItems';
import type { EditorItem, ItemType, NodeLibrary } from '../items/types';

/** The sample rate of the exported sound. */
const SAMPLE_RATE = 48_000;
const CHANNELS = 2;

/** How many times a second an item's loudness is worked out for the export. */
const GAIN_RATE = 100;

export interface RenderVideoOptions {
  project: Project;
  items: EditorItem[];
  itemTypes: ItemType[];
  library: NodeLibrary;
  /**
   * Pixels of the video per pixel of the scene. Defaults to the project's
   * rendering resolution scale.
   */
  scale?: number;
  name?: string;
  /** Called as frames are rendered, with how much is done, from 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
}

export interface RenderedVideo {
  blob: Blob;
  /** A file name for it, such as `project.mp4`. */
  name: string;
  width: number;
  height: number;
  /** Its length in seconds. */
  duration: number;
}

/**
 * Renders the project to an MP4 file in the browser: every frame of every
 * scene with the editor's items, the project's audio and the sound of its
 * videos.
 *
 * @remarks
 * The frames come from a renderer with its own copies of the scenes, so the
 * editor's preview stays where it is while the video renders. The pictures
 * are encoded with WebCodecs (H.264 where the browser has it) and the sound
 * is mixed with an offline audio context, then both are written to one file.
 */
export async function renderVideo({
  project,
  items,
  itemTypes,
  library,
  scale,
  name,
  onProgress,
  signal,
}: RenderVideoOptions): Promise<RenderedVideo> {
  if (!canRenderVideo()) {
    throw new Error('This browser can’t encode video. Try Chrome or Edge.');
  }
  const base = project.meta.getFullRenderingSettings();
  const settings: RendererSettings & { audioOffset: number } = {
    ...base,
    // Items count their clips and keyframes in the frames the editor plays
    // at, so the video has the same frame rate.
    fps: project.meta.getFullPreviewSettings().fps,
    name: name ?? project.name,
    resolutionScale: scale ?? base.resolutionScale,
  };
  const types = new Map(itemTypes.map(type => [type.type, type]));
  const renderer = new Renderer(project);
  const sceneItems = new SceneItems(
    {
      playback: renderer.playback,
      status: renderer.status,
      requestRender: () => {},
    },
    library,
    types,
  );
  const exporter = new Mp4Exporter(
    project,
    settings,
    renderer,
    items,
    types,
    onProgress,
  );
  const abort = () => renderer.abort();
  signal?.addEventListener('abort', abort);
  const frames = createFrameReader();
  setVideoFrameReader(frames);
  try {
    sceneItems.setItems(items, types);
    await sceneItems.preload();
    if (signal?.aborted) throw abortError();

    let result = RendererResult.Error as RendererResult;
    const unsubscribe = renderer.onFinished.subscribe(value => {
      result = value;
    });
    await renderer.render(settings, exporter);
    unsubscribe();

    if (signal?.aborted) throw abortError();
    if (exporter.failure) throw exporter.failure;
    if (result === RendererResult.Aborted) throw abortError();
    if (result !== RendererResult.Success || !exporter.video) {
      throw new Error(
        'The video couldn’t be rendered. The browser console has the details.',
      );
    }
    return exporter.video;
  } finally {
    signal?.removeEventListener('abort', abort);
    setVideoFrameReader(null);
    frames.dispose();
    sceneItems.dispose();
  }
}

function abortError() {
  return new DOMException('The export was cancelled.', 'AbortError');
}

/** The nearest even number at or above a size, which H.264 needs. */
const even = (size: number) => Math.max(2, Math.ceil(size / 2) * 2);

/** Writes the frames a renderer draws, and the project's sound, to an MP4. */
class Mp4Exporter implements Exporter {
  public failure: unknown = null;
  public video: RenderedVideo | null = null;

  private output: Output<Mp4OutputFormat, BufferTarget> | null = null;
  private source: CanvasSource | null = null;
  private audio: AudioBufferSource | null = null;
  private sound: Promise<AudioBuffer | null> = Promise.resolve(null);
  private audible = false;
  private frames = 0;
  private written = 0;
  private from = 0;
  private width = 0;
  private height = 0;

  public constructor(
    private readonly project: Project,
    private readonly settings: RendererSettings & { audioOffset: number },
    private readonly renderer: Renderer,
    private readonly items: EditorItem[],
    private readonly types: Map<string, ItemType>,
    private readonly onProgress?: (done: number) => void,
  ) {}

  public async start(_sounds: unknown, duration: number) {
    this.frames = Math.max(1, duration);
    this.from = this.renderer.playback.frame;
    const scenes = this.renderer.playback.onScenesRecalculated.current;
    this.audible =
      Boolean(this.project.audio) ||
      soundItems(scenes, this.items, this.types).length > 0;
    if (!this.audible) return;
    this.sound = mixSound(
      this.project,
      this.settings,
      scenes,
      this.items,
      this.types,
      this.from,
      this.frames,
    ).catch(error => {
      console.warn('Could not mix the sound for the export.', error);
      return null;
    });
  }

  public async handleFrame(canvas: HTMLCanvasElement, frame: number) {
    try {
      if (!this.output) await this.open(canvas);
      const fps = this.settings.fps;
      await this.source!.add((frame - this.from) / fps, 1 / fps);
      this.written++;
      this.onProgress?.(Math.min(1, this.written / this.frames));
    } catch (error) {
      this.failure ??= error;
      this.renderer.abort();
    }
  }

  public async stop(result: RendererResult) {
    if (!this.output) return;
    if (result !== RendererResult.Success || this.failure) {
      await this.output.cancel().catch(() => {});
      return;
    }
    try {
      this.source!.close();
      if (this.audio) {
        await this.audio.add(
          (await this.sound) ??
            new AudioBuffer({
              numberOfChannels: CHANNELS,
              length: Math.max(
                1,
                Math.ceil((this.written / this.settings.fps) * SAMPLE_RATE),
              ),
              sampleRate: SAMPLE_RATE,
            }),
        );
        this.audio.close();
      }
      await this.output.finalize();
      const buffer = this.output.target.buffer;
      if (!buffer) throw new Error('The video file came out empty.');
      this.video = {
        blob: new Blob([buffer], { type: this.output.format.mimeType }),
        name: `${fileName(this.settings.name)}.mp4`,
        width: even(this.width),
        height: even(this.height),
        duration: this.written / this.settings.fps,
      };
    } catch (error) {
      this.failure ??= error;
    }
  }

  private async open(canvas: HTMLCanvasElement) {
    this.width = canvas.width;
    this.height = canvas.height;
    const width = even(canvas.width);
    const height = even(canvas.height);
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });
    const codec = await getFirstEncodableVideoCodec(
      output.format.getSupportedVideoCodecs(),
      { width, height },
    );
    if (!codec) {
      throw new Error(
        `This browser can’t encode a ${width}×${height} video. Try a smaller size.`,
      );
    }
    this.source = new CanvasSource(canvas, {
      codec,
      quality: QUALITY_HIGH,
      ...(width !== canvas.width || height !== canvas.height
        ? { transform: { width, height, fit: 'fill' as const } }
        : {}),
    });
    output.addVideoTrack(this.source, { frameRate: this.settings.fps });

    if (this.audible) {
      const audioCodec = await getFirstEncodableAudioCodec(
        output.format.getSupportedAudioCodecs(),
        { numberOfChannels: CHANNELS, sampleRate: SAMPLE_RATE },
      );
      if (audioCodec) {
        this.audio = new AudioBufferSource({
          codec: audioCodec,
          quality: QUALITY_HIGH,
        });
        output.addAudioTrack(this.audio);
      } else {
        console.warn(
          'This browser can’t encode sound, so the video is silent.',
        );
      }
    }

    await output.start();
    this.output = output;
  }
}

/** A project name as a safe file name. */
function fileName(name: string) {
  return name.replace(/[\\/:*?"<>|]+/g, '-').trim() || 'video';
}

function soundItems(
  scenes: Scene[],
  items: EditorItem[],
  types: Map<string, ItemType>,
) {
  return items.flatMap(item => {
    const type = types.get(item.type);
    if (item.hidden || !type || !playsSound(type)) return [];
    const scene = scenes.find(other => other.name === item.scene);
    if (!scene) return [];
    const sceneLength = scene.lastFrame - scene.firstFrame;
    const clip = item.clip ?? { start: 0, end: sceneLength };
    const values = valuesAt(item, type, clip.start);
    const src = typeof values.src === 'string' ? values.src : '';
    return src ? [{ item, type, scene, sceneLength, clip, values, src }] : [];
  });
}

/**
 * Mixes the project's audio and the sound of its video items into one
 * buffer, as long as the rendered frames, or `null` when nothing makes a
 * sound.
 */
async function mixSound(
  project: Project,
  settings: RendererSettings & { audioOffset: number },
  scenes: Scene[],
  items: EditorItem[],
  types: Map<string, ItemType>,
  fromFrame: number,
  frames: number,
): Promise<AudioBuffer | null> {
  const fps = settings.fps;
  const from = fromFrame / fps;
  const length = frames / fps;
  const context = new OfflineAudioContext(
    CHANNELS,
    Math.max(1, Math.ceil(length * SAMPLE_RATE)),
    SAMPLE_RATE,
  );
  const decoded = new Map<string, Promise<SoundRange | null>>();
  const decode = (src: string, start = 0, end?: number) => {
    const key = `${src}\n${start}\n${end}`;
    let sound = decoded.get(key);
    if (!sound) {
      sound = decodeSoundRange(context, src, start, end);
      decoded.set(key, sound);
    }
    return sound;
  };

  let sounds = 0;
  /**
   * Plays a buffer from `at` seconds of the export, `offset` seconds in.
   * `gainAt`, when given, is how loud it is a number of seconds into the part
   * that plays.
   */
  const play = (
    buffer: AudioBuffer,
    at: number,
    offset: number,
    duration?: number,
    loop = false,
    gainAt?: (time: number) => number,
    speed = 1,
  ) => {
    // A part that starts before the export plays from where the export does.
    const skipped = Math.max(0, -at);
    const playFor =
      duration === undefined ? undefined : Math.max(0, duration - skipped);
    if (playFor === 0 || at >= length) return;
    const source = context.createBufferSource();
    let start = offset + skipped * speed;
    let rate = speed;
    if (loop) {
      source.loop = true;
      start %= buffer.duration;
    } else if (start >= buffer.duration) {
      return;
    }
    if (!loop && speed !== 1 && playFor !== undefined) {
      source.buffer = stretch(context, buffer, start, playFor, speed);
      start = 0;
      rate = 1;
    } else {
      source.buffer = buffer;
    }
    if (gainAt && duration !== undefined) {
      // The loudness as a curve, sampled often enough for smooth fades and
      // for keyframed volume.
      const gain = context.createGain();
      const steps = Math.max(2, Math.ceil(duration * GAIN_RATE) + 1);
      const curve = new Float32Array(steps);
      for (let index = 0; index < steps; index++) {
        curve[index] = gainAt((index / (steps - 1)) * duration);
      }
      // Times before the export starts are cut off the front of the curve.
      const from = Math.floor((skipped / duration) * (steps - 1));
      const shown = curve.subarray(Math.min(from, steps - 2));
      gain.gain.setValueCurveAtTime(
        shown,
        Math.max(0, at),
        Math.max(duration - skipped, 1 / GAIN_RATE),
      );
      source.connect(gain).connect(context.destination);
    } else {
      source.connect(context.destination);
    }
    source.playbackRate.value = rate;
    source.start(Math.max(0, at), start);
    // Stopped at a time of the export, which a faster or looping sound
    // would not give as a length of the file.
    if (playFor !== undefined) source.stop(Math.max(0, at) + playFor);
    sounds++;
  };

  const jobs: Promise<void>[] = [];
  if (project.audio) {
    const offset = settings.audioOffset;
    jobs.push(
      decode(project.audio).then(sound => {
        if (sound) {
          play(sound.buffer, offset - from, Math.max(0, -offset) - sound.from);
        }
      }),
    );
  }
  for (const {
    item,
    type,
    scene,
    sceneLength,
    clip,
    values,
    src,
  } of soundItems(scenes, items, types)) {
    const at = (scene.firstFrame + clip.start) / fps - from;
    const duration = (Math.min(clip.end, sceneLength) - clip.start) / fps;
    const start = Number(values.start ?? 0);
    const speed = speedOf(values);
    if (speed <= 0) continue;
    const loop = Boolean(values.loop);
    const sound = loop
      ? decode(src)
      : decode(src, start, fileTime(values, duration) + 1);
    jobs.push(
      sound.then(range => {
        if (range) {
          play(
            range.buffer,
            at,
            start - range.from,
            duration,
            loop,
            time =>
              soundGain(
                valuesAt(item, type, clip.start + Math.round(time * fps)),
                time,
                duration,
              ),
            speed,
          );
        }
      }),
    );
  }
  await Promise.all(jobs);
  if (sounds === 0) return null;
  return context.startRendering();
}

export interface RenderStillOptions {
  project: Project;
  items: EditorItem[];
  itemTypes: ItemType[];
  library: NodeLibrary;
  /** The scene to draw, or the first one when omitted. */
  scene?: string;
  /** The frame, counted from the first frame of the scene. */
  frame: number;
  /** How wide the picture is, in pixels. Defaults to the video's width. */
  width?: number;
  /** `image/jpeg` (the default) or `image/png`. */
  type?: 'image/jpeg' | 'image/png';
}

export function canvasBlob(
  canvas: HTMLCanvasElement,
  type: 'image/jpeg' | 'image/png',
): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      blob =>
        blob ? resolve(blob) : reject(new Error('The frame came out empty.')),
      type,
      0.85,
    ),
  );
}

/**
 * Draws one frame of a scene with the editor's items, as an image, without
 * moving the editor's preview. Agents use it to see what they made.
 */
export async function renderStill({
  project,
  items,
  itemTypes,
  library,
  scene,
  frame,
  width,
  type = 'image/jpeg',
}: RenderStillOptions): Promise<{ image: Blob; note?: string }> {
  const base = project.meta.getFullRenderingSettings();
  const scale = width && base.size.x > 0 ? width / base.size.x : 1;
  const settings: RendererSettings = {
    ...base,
    fps: project.meta.getFullPreviewSettings().fps,
    name: project.name,
    resolutionScale: scale,
  };
  const types = new Map(itemTypes.map(itemType => [itemType.type, itemType]));
  const renderer = new Renderer(project);
  const sceneItems = new SceneItems(
    {
      playback: renderer.playback,
      status: renderer.status,
      requestRender: () => {},
    },
    library,
    types,
  );
  try {
    sceneItems.setItems(items, types);
    await sceneItems.preload();
    const canvas = await renderer.renderStill(settings, scene, frame);
    const image = await canvasBlob(canvas, type);
    const problems = items.flatMap(item => {
      const error = codeErrorOf(item.id);
      return error ? [`${item.name || item.id}: ${error}`] : [];
    });
    return problems.length > 0
      ? { image, note: `Code errors:\n${problems.join('\n')}` }
      : { image };
  } finally {
    sceneItems.dispose();
  }
}
