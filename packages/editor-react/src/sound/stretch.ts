const FRAME = 2048;
const HOP = FRAME / 2;
const SEEK = 512;
const MATCH = 256;
const STEP = 4;

const HANN = Float32Array.from(
  { length: FRAME },
  (_, index) => 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (FRAME - 1)),
);

export function stretch(
  context: BaseAudioContext,
  buffer: AudioBuffer,
  from: number,
  seconds: number,
  speed: number,
): AudioBuffer {
  const rate = buffer.sampleRate;
  const first = Math.max(0, Math.round(from * rate));
  const outLength = Math.max(1, Math.round(seconds * rate));
  const inputs = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel).subarray(first),
  );
  const guide = inputs[0];
  const last = Math.max(0, guide.length - FRAME);
  const out = context.createBuffer(inputs.length, outLength, rate);
  const outputs = inputs.map((_, channel) => out.getChannelData(channel));
  const weight = new Float32Array(outLength);

  let previous = 0;
  for (let at = 0, index = 0; at < outLength; at += HOP, index++) {
    let position = Math.min(Math.round(index * HOP * speed), last);
    if (index > 0) {
      const natural = previous + HOP;
      let best = -Infinity;
      const low = Math.max(0, position - SEEK);
      const high = Math.min(last, position + SEEK);
      for (let candidate = low; candidate <= high; candidate += STEP) {
        let score = 0;
        for (let offset = 0; offset < MATCH; offset++) {
          score += guide[candidate + offset] * (guide[natural + offset] ?? 0);
        }
        if (score > best) {
          best = score;
          position = candidate;
        }
      }
    }
    for (let offset = 0; offset < FRAME && at + offset < outLength; offset++) {
      const gain = HANN[offset];
      weight[at + offset] += gain;
      for (let channel = 0; channel < inputs.length; channel++) {
        outputs[channel][at + offset] +=
          (inputs[channel][position + offset] ?? 0) * gain;
      }
    }
    previous = position;
  }
  for (const output of outputs) {
    for (let index = 0; index < outLength; index++) {
      if (weight[index] > 1e-3) output[index] /= weight[index];
    }
  }
  return out;
}
