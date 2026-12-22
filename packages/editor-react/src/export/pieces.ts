import {
  ALL_FORMATS,
  type AudioCodec,
  BufferTarget,
  EncodedAudioPacketSource,
  type EncodedPacket,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  FlacOutputFormat,
  Input,
  Mp3OutputFormat,
  Mp4OutputFormat,
  OggOutputFormat,
  Output,
  type OutputFormat,
  UrlSource,
  WavOutputFormat,
  WebMOutputFormat,
} from 'mediabunny';

export interface SoundPart {
  keepFrom: number;
  keepTo: number;
}

export interface SoundPiece {
  bytes: Uint8Array;
  format: string;
  start: number;
}

export interface FrameCut {
  bytes: Uint8Array;
  frames: { time: number; at: number }[];
}

const OVERLAP = 2;
const MIN_PART = 30;
const MAX_PART = 20 * 60;
const CACHE = 8 * 1024 * 1024;
const REORDER = 0.5;
const GAP = 1;
const LEAD = 0.01;

const CONTAINERS: [() => OutputFormat, string][] = [
  [() => new Mp4OutputFormat({ fastStart: 'in-memory' }), 'mp4'],
  [() => new WebMOutputFormat(), 'webm'],
  [() => new OggOutputFormat(), 'ogg'],
  [() => new Mp3OutputFormat(), 'mp3'],
  [() => new FlacOutputFormat(), 'flac'],
  [() => new WavOutputFormat(), 'wav'],
];

const containerFor = (codec: AudioCodec) =>
  CONTAINERS.find(([make]) => make().getSupportedAudioCodecs().includes(codec));

const open = (url: string) =>
  new Input({
    source: new UrlSource(url, { maxCacheSize: CACHE }),
    formats: ALL_FORMATS,
  });

async function withInput<T>(url: string, read: (input: Input) => Promise<T>) {
  const input = open(url);
  try {
    return await read(input);
  } finally {
    input.dispose();
  }
}

export function soundParts(
  url: string,
  from: number,
  to: number | undefined,
  maxBytes: number,
): Promise<SoundPart[] | null> {
  return withInput(url, async input => {
    const track = await input.getPrimaryAudioTrack().catch(() => null);
    if (!track?.codec || !containerFor(track.codec)) return null;
    const end = Math.min(to ?? Infinity, await track.computeDuration());
    const { averageBitrate } = await track.computePacketStats(200);
    const fits = (maxBytes * 8 * 0.9) / Math.max(averageBitrate, 1);
    const length = Math.min(
      MAX_PART,
      Math.max(MIN_PART, Math.floor(fits) - 2 * OVERLAP),
    );
    const parts: SoundPart[] = [];
    for (let start = from; start < end; start += length) {
      parts.push({ keepFrom: start, keepTo: Math.min(start + length, end) });
    }
    return parts;
  });
}

export function soundPiece(
  url: string,
  { keepFrom, keepTo }: SoundPart,
): Promise<SoundPiece | null> {
  return withInput(url, async input => {
    const track = await input.getPrimaryAudioTrack();
    const container = track?.codec && containerFor(track.codec);
    if (!track?.codec || !container) return null;
    const [make, format] = container;
    const sink = new EncodedPacketSink(track);
    const output = new Output({ format: make(), target: new BufferTarget() });
    const source = new EncodedAudioPacketSource(track.codec);
    output.addAudioTrack(source);
    await output.start();
    const decoderConfig = (await track.getDecoderConfig()) ?? undefined;
    let packet =
      (await sink.getPacket(Math.max(0, keepFrom - OVERLAP))) ??
      (await sink.getFirstPacket());
    const start = packet?.timestamp ?? keepFrom;
    let first = true;
    while (packet && packet.timestamp < keepTo + OVERLAP) {
      await source.add(
        packet.clone({ timestamp: packet.timestamp - start }),
        first ? { decoderConfig } : undefined,
      );
      first = false;
      packet = await sink.getNextPacket(packet);
    }
    await output.finalize();
    const buffer = output.target.buffer;
    return buffer ? { bytes: new Uint8Array(buffer), format, start } : null;
  });
}

export function frameCut(
  url: string,
  times: readonly number[],
  exact: boolean,
): Promise<FrameCut | null> {
  return withInput(url, async input => {
    const track = await input.getPrimaryVideoTrack();
    if (!track?.codec) return null;
    const sink = new EncodedPacketSink(track);
    const output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      target: new BufferTarget(),
    });
    const source = new EncodedVideoPacketSource(track.codec);
    output.addVideoTrack(source);
    await output.start();
    const decoderConfig = (await track.getDecoderConfig()) ?? undefined;
    const frames: FrameCut['frames'] = [];
    const used = new Set<number>();
    let end = 0;
    for (const time of times) {
      const key =
        (await sink.getKeyPacket(time)) ?? (await sink.getFirstPacket());
      if (!key || (!exact && used.has(key.timestamp))) continue;
      used.add(key.timestamp);
      const packets: EncodedPacket[] = [key];
      if (exact) {
        let next = await sink.getNextPacket(key);
        while (
          next &&
          next.type !== 'key' &&
          next.timestamp <= time + REORDER
        ) {
          if (next.timestamp >= key.timestamp) packets.push(next);
          next = await sink.getNextPacket(next);
        }
      }
      const shown = packets.reduce(
        (most, packet) =>
          packet.timestamp <= time ? Math.max(most, packet.timestamp) : most,
        key.timestamp,
      );
      const at = Math.ceil(end + GAP + shown - key.timestamp);
      const offset = at + LEAD - shown + key.timestamp;
      if (frames.length === 0) {
        await source.add(key.clone({ timestamp: 0, duration: offset }), {
          decoderConfig,
        });
      }
      for (const packet of packets) {
        const timestamp = packet.timestamp - key.timestamp + offset;
        const duration = packet.duration || LEAD;
        await source.add(packet.clone({ timestamp, duration }));
        end = Math.max(end, timestamp + duration);
      }
      frames.push({ time: shown, at });
    }
    if (frames.length === 0) return null;
    await output.finalize();
    const buffer = output.target.buffer;
    return buffer ? { bytes: new Uint8Array(buffer), frames } : null;
  });
}

export const videoDuration = (url: string) =>
  withInput(url, async input => {
    const track = await input.getPrimaryVideoTrack();
    return track ? track.computeDuration() : null;
  });
