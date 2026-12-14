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

class FrameStream {
  public readonly canvas = document.createElement('canvas');
  public failed = false;

  private readonly input: Input;
  private sink: Promise<VideoSampleSink | null>;
  private samples: AsyncGenerator<VideoSample, void> | null = null;
  private next: VideoSample | null = null;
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
      const pending = (this.queue = this.queue.then(() => this.seek(time)));
      this.pending = pending;
      void pending.then(() => {
        if (this.pending === pending) this.pending = null;
      });
    }
    return { canvas: this.canvas, ready: this.pending };
  }

  public dispose() {
    void this.queue.finally(() => {
      this.next?.close();
      void this.samples?.return();
      this.input.dispose();
    });
  }

  private async seek(time: number) {
    try {
      const sink = await this.sink;
      if (!sink) {
        this.failed = true;
        return;
      }
      const ahead = this.next?.timestamp ?? this.shown;
      if (
        !this.samples ||
        time < this.shown - EPSILON ||
        time > ahead + MAX_SKIP
      ) {
        await this.restart(sink, time);
      }
      let latest: VideoSample | null = null;
      while (this.next && this.next.timestamp <= time + EPSILON) {
        latest?.close();
        latest = this.next;
        this.next = (await this.samples!.next()).value ?? null;
      }
      if (latest) this.show(latest);
    } catch {
      this.failed = true;
    }
  }

  private async restart(sink: VideoSampleSink, time: number) {
    this.next?.close();
    await this.samples?.return();
    this.samples = sink.samples(time);
    this.next = (await this.samples.next()).value ?? null;
    this.shown = -Infinity;
  }

  private show(sample: VideoSample) {
    if (
      this.canvas.width !== sample.displayWidth ||
      this.canvas.height !== sample.displayHeight
    ) {
      this.canvas.width = sample.displayWidth;
      this.canvas.height = sample.displayHeight;
    }
    sample.draw(
      this.canvas.getContext('2d')!,
      0,
      0,
      this.canvas.width,
      this.canvas.height,
    );
    this.shown = sample.timestamp;
    sample.close();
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
