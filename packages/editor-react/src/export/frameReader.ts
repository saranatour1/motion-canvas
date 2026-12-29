import type { ReadVideoFrame, VideoFrameReader } from '@saranatour1/core';
import {
  ALL_FORMATS,
  Input,
  UrlSource,
  VideoSample,
  VideoSampleSink,
} from 'mediabunny';

const EPSILON = 1e-4;
const MAX_SKIP = 2;
const AHEAD = 3;

const plain = (sample: VideoSample) =>
  sample.rotation === 0 &&
  !sample.flip &&
  sample.pixelAspectRatio.num === sample.pixelAspectRatio.den;

class FrameStream {
  public failed = false;

  private readonly input: Input;
  private readonly sink: Promise<VideoSampleSink | null>;
  private readonly canvas = document.createElement('canvas');
  private image: CanvasImageSource | null = null;
  private width = 0;
  private height = 0;
  private samples: AsyncGenerator<VideoSample, void> | null = null;
  private ahead: VideoSample[] = [];
  private ended = false;
  private shown = -Infinity;
  private queue: Promise<void> = Promise.resolve();
  private requested = NaN;
  private pending: Promise<void> | null = null;

  public constructor(src: string) {
    this.input = new Input({
      source: new UrlSource(src),
      formats: ALL_FORMATS,
    });
    this.sink = this.input
      .getPrimaryVideoTrack()
      .then(async track =>
        track && (await track.canDecode()) ? new VideoSampleSink(track) : null,
      )
      .catch(() => null);
  }

  public frame(time: number): ReadVideoFrame | null {
    if (this.failed) return null;
    if (time !== this.requested) {
      this.requested = time;
      if (!this.pending && this.covers(time)) {
        this.showUpTo(time);
        this.run(() => this.fill());
      } else {
        const pending = this.run(() => this.seek(time));
        this.pending = pending;
        void pending.then(() => {
          if (this.pending === pending) this.pending = null;
        });
      }
    }
    return this.image
      ? {
          image: this.image,
          width: this.width,
          height: this.height,
          ready: this.pending,
        }
      : { image: this.canvas, width: 0, height: 0, ready: this.pending };
  }

  public dispose() {
    void this.queue.finally(() => {
      this.release();
      for (const sample of this.ahead) sample.close();
      this.ahead = [];
      void this.samples?.return();
      this.input.dispose();
    });
  }

  private run(task: () => Promise<void>) {
    this.queue = this.queue.then(async () => {
      try {
        await task();
      } catch {
        this.failed = true;
      }
    });
    return this.queue;
  }

  private covers(time: number) {
    if (!this.samples || time < this.shown - EPSILON) return false;
    const last = this.ahead.at(-1);
    return last ? last.timestamp > time + EPSILON : this.ended;
  }

  private async seek(time: number) {
    const sink = await this.sink;
    if (!sink) {
      this.failed = true;
      return;
    }
    const reach = this.ahead.at(-1)?.timestamp ?? this.shown;
    if (
      !this.samples ||
      time < this.shown - EPSILON ||
      time > reach + MAX_SKIP
    ) {
      await this.restart(sink, time);
    }
    while (!this.covers(time)) {
      this.showUpTo(time);
      if (!(await this.pull())) break;
    }
    this.showUpTo(time);
    await this.fill();
  }

  private async fill() {
    while (this.ahead.length < AHEAD && (await this.pull()));
  }

  private async pull() {
    if (!this.samples || this.ended) return false;
    const sample = (await this.samples.next()).value;
    if (!sample) {
      this.ended = true;
      return false;
    }
    this.ahead.push(sample);
    return true;
  }

  private async restart(sink: VideoSampleSink, time: number) {
    for (const sample of this.ahead) sample.close();
    this.ahead = [];
    await this.samples?.return();
    this.samples = sink.samples(time);
    this.ended = false;
    this.shown = -Infinity;
  }

  private showUpTo(time: number) {
    let latest: VideoSample | null = null;
    while (this.ahead.length > 0 && this.ahead[0].timestamp <= time + EPSILON) {
      latest?.close();
      latest = this.ahead.shift()!;
    }
    if (latest) this.show(latest);
  }

  private show(sample: VideoSample) {
    this.release();
    this.width = sample.displayWidth;
    this.height = sample.displayHeight;
    if (plain(sample)) {
      this.image = sample.toVideoFrame();
    } else {
      if (
        this.canvas.width !== this.width ||
        this.canvas.height !== this.height
      ) {
        this.canvas.width = this.width;
        this.canvas.height = this.height;
      }
      sample.draw(this.canvas.getContext('2d')!, 0, 0, this.width, this.height);
      this.image = this.canvas;
    }
    this.shown = sample.timestamp;
    sample.close();
  }

  private release() {
    if (this.image instanceof VideoFrame) this.image.close();
    this.image = null;
  }
}

export function createFrameReader(): VideoFrameReader & { dispose(): void } {
  const streams = new Map<string, FrameStream>();
  return {
    frame(key, src, time) {
      const id = `${key}/${src}`;
      let stream = streams.get(id);
      if (!stream) {
        stream = new FrameStream(src);
        streams.set(id, stream);
      }
      return stream.frame(time);
    },
    dispose() {
      for (const stream of streams.values()) stream.dispose();
      streams.clear();
    },
  };
}
