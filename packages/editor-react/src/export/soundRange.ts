import { ALL_FORMATS, AudioSampleSink, Input, UrlSource } from 'mediabunny';

export interface SoundRange {
  buffer: AudioBuffer;
  from: number;
}

export async function decodeSoundRange(
  context: BaseAudioContext,
  src: string,
  from: number,
  to?: number,
): Promise<SoundRange | null> {
  const input = new Input({ source: new UrlSource(src), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const parts: AudioBuffer[] = [];
    let start: number | null = null;
    for await (const sample of new AudioSampleSink(track).samples(from, to)) {
      start ??= sample.timestamp;
      parts.push(sample.toAudioBuffer());
      sample.close();
    }
    if (start === null) return null;
    const { numberOfChannels, sampleRate } = parts[0];
    const length = parts.reduce((total, part) => total + part.length, 0);
    const buffer = context.createBuffer(numberOfChannels, length, sampleRate);
    let at = 0;
    for (const part of parts) {
      for (let channel = 0; channel < numberOfChannels; channel++) {
        buffer.copyToChannel(
          part.getChannelData(Math.min(channel, part.numberOfChannels - 1)),
          channel,
          at,
        );
      }
      at += part.length;
    }
    return { buffer, from: start };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}
