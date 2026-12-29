const READER = Symbol.for('@saranatour1/core/videoFrames');

export interface ReadVideoFrame {
  image: CanvasImageSource;
  width: number;
  height: number;
  ready: Promise<void> | null;
}

export interface VideoFrameReader {
  frame(key: string, src: string, time: number): ReadVideoFrame | null;
}

export function setVideoFrameReader(reader: VideoFrameReader | null) {
  (globalThis as any)[READER] = reader;
}

export function videoFrameReader(): VideoFrameReader | null {
  return (globalThis as any)[READER] ?? null;
}
