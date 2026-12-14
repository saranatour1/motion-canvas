const HEIGHT = 72;
const STEP = 0.1;

const cache = new Map<string, Promise<ImageBitmap | null>>();

const rounded = (time: number) => Math.max(0, Math.round(time / STEP) * STEP);
const keyOf = (src: string, time: number) => `${src}\n${time.toFixed(1)}`;

export function videoFrames(
  src: string,
  times: readonly number[],
): Promise<(ImageBitmap | null)[]> {
  const missing = [...new Set(times.map(rounded))]
    .filter(time => !cache.has(keyOf(src, time)))
    .sort((a, b) => a - b);
  if (missing.length > 0) {
    const batch = decodeFrames(src, missing);
    for (const [index, time] of missing.entries()) {
      cache.set(
        keyOf(src, time),
        batch.then(frames => frames[index]),
      );
    }
  }
  return Promise.all(times.map(time => cache.get(keyOf(src, rounded(time)))!));
}

async function decodeFrames(
  src: string,
  times: number[],
): Promise<(ImageBitmap | null)[]> {
  const { ALL_FORMATS, CanvasSink, Input, UrlSource } =
    await import('mediabunny');
  const input = new Input({ source: new UrlSource(src), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) return times.map(() => null);
    const frames: (ImageBitmap | null)[] = [];
    const sink = new CanvasSink(track, { height: HEIGHT });
    for await (const frame of sink.canvasesAtTimestamps(times)) {
      frames.push(frame ? await createImageBitmap(frame.canvas) : null);
    }
    return frames;
  } catch {
    return times.map(() => null);
  } finally {
    input.dispose();
  }
}
