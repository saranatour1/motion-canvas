import { afterEach, describe, expect, it } from 'vite-plus/test';
import { SceneRunner, type SceneCodeRequest } from './sceneRunner';

const PAGE = `<script>
addEventListener('message', event => {
  const [port] = event.ports;
  port.onmessage = async ({ data }) => {
    if (data.type !== 'frame' || data.source === 'hang') return;
    if (data.source === 'broken') {
      port.postMessage({ seq: data.seq, error: 'Line 1: broken' });
      return;
    }
    const picture = await createImageBitmap(new ImageData(2, 2));
    port.postMessage({ seq: data.seq, picture }, [picture]);
  };
});
</script>`;

const url = URL.createObjectURL(new Blob([PAGE], { type: 'text/html' }));
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function request(source: string, frame: number): SceneCodeRequest {
  return { source, width: 2, height: 2, scale: 1, fps: 30, frame };
}

function runner() {
  const errors: (string | null)[] = [];
  const made = new SceneRunner(
    url,
    () => undefined,
    (_, message) => errors.push(message),
  );
  runners.push(made);
  return { runner: made, errors };
}

const runners: SceneRunner[] = [];

afterEach(() => {
  for (const made of runners.splice(0)) made.dispose();
});

describe('SceneRunner', () => {
  it('waits for a frame, then has the next one ready', async () => {
    const { runner: made } = runner();
    const first = made.picture('a', request('ok', 0));
    expect(first.picture).toBeNull();
    expect(first.pending).not.toBeNull();
    await first.pending;
    const drawn = made.picture('a', request('ok', 0));
    expect(drawn.picture).not.toBeNull();
    expect(drawn.pending).toBeNull();
    await wait(100);
    const next = made.picture('a', request('ok', 1));
    expect(next.picture).not.toBeNull();
    expect(next.pending).toBeNull();
  });

  it('reports an error and clears it once the code works', async () => {
    const { runner: made, errors } = runner();
    await made.picture('a', request('broken', 0)).pending;
    expect(errors.at(-1)).toBe('Line 1: broken');
    made.picture('a', request('ok', 0));
    await wait(200);
    await made.picture('a', request('ok', 0)).pending;
    expect(errors.at(-1)).toBeNull();
  });

  it('stops code that never answers and keeps it stopped', async () => {
    const { runner: made, errors } = runner();
    const started = performance.now();
    await made.picture('a', request('hang', 0)).pending;
    expect(performance.now() - started).toBeGreaterThanOrEqual(2000);
    expect(errors.at(-1)).toMatch(/stopped answering/);
    expect(made.picture('a', request('hang', 0)).pending).toBeNull();
  });
});
