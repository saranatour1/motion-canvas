export type SceneRunnerRequest =
  | ({ type: 'frame'; seq: number; id: string } & SceneCodeRequest)
  | { type: 'keep'; ids: string[] };

export type CodeValue = number | string | number[];

export interface CodeAttribute {
  name: string;
  start: number;
  end: number;
  value: CodeValue | null;
}

export interface CodeTween {
  name: string;
  line: number;
  value: CodeAttribute;
  seconds: CodeAttribute | null;
}

export interface CodeElement {
  tag: string;
  line: number;
  start: number;
  at: number;
  attributes: CodeAttribute[];
  tweens: CodeTween[];
}

export interface CodeTransition {
  name: string;
  direction: string | null;
  seconds: number | null;
  start: number;
  end: number;
}

export interface CodeSceneSpot {
  name: string;
  line: number;
  at: number;
  transitionAt: number | null;
  transition: CodeTransition | null;
}

export interface CodeScene extends CodeSceneSpot {
  start: number;
  end: number;
}

export interface CodeShape {
  element: number;
  box: { x: number; y: number; width: number; height: number };
  matrix: number[];
  toParent: number[];
}

export interface SceneRunnerReply {
  seq: number;
  picture?: ImageBitmap;
  shapes?: CodeShape[];
  elements?: CodeElement[];
  scenes?: CodeScene[];
  error?: string;
}

export interface SceneCodeRequest {
  source: string;
  width: number;
  height: number;
  scale: number;
  fps: number;
  frame: number;
}

export interface CodeFrame {
  source: string;
  picture: ImageBitmap;
  shapes: CodeShape[];
  elements: CodeElement[];
  scenes: CodeScene[];
}

interface Sent {
  id: string;
  key: string;
  source: string;
  frame: number;
  done: () => void;
}

interface State {
  key: string;
  source: string;
  changed: number;
  frames: Map<number, CodeFrame>;
  waiting: Map<number, Promise<void>>;
  shown: CodeFrame | null;
  stalled: string | null;
  failed: string | null;
}

const SETTLE = 150;
const STALL = 2000;
const STARTUP = 60_000;
const AHEAD = 2;
const STALLED =
  'The scene code stopped answering for 2 seconds, so it was stopped. Change the code to run it again.';
const MISSING = 'The scene code runner did not load.';

function keyOf(request: SceneCodeRequest) {
  return JSON.stringify([
    request.source,
    request.width,
    request.height,
    request.scale,
    request.fps,
  ]);
}

export class SceneRunner {
  private frame: HTMLIFrameElement | null = null;
  private port: Promise<MessagePort> | null = null;
  private seq = 0;
  private readonly sent = new Map<number, Sent>();
  private readonly states = new Map<string, State>();
  private readonly retired: ImageBitmap[] = [];
  private readonly hurried = new Set<string>();
  private progress = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private settling: ReturnType<typeof setTimeout> | null = null;

  public constructor(
    private readonly url: string,
    private readonly onPicture: () => void,
    private readonly onError: (id: string, message: string | null) => void,
  ) {}

  public picture(
    id: string,
    request: SceneCodeRequest,
  ): { picture: ImageBitmap | null; pending: Promise<void> | null } {
    const state = this.stateOf(id, request.source);
    const key = keyOf(request);
    if (key !== state.key) {
      const wait = state.changed + SETTLE - performance.now();
      if (wait > 0) {
        this.settleIn(wait);
        return { picture: state.shown?.picture ?? null, pending: null };
      }
      this.switchTo(state, key);
    }
    const ready = state.frames.get(request.frame);
    if (ready) {
      this.show(state, ready, request.frame);
      if (state.failed !== null && state.failed !== key) {
        state.failed = null;
        this.onError(id, null);
      }
      this.prefetch(id, state, request);
      return { picture: ready.picture, pending: null };
    }
    if (state.stalled === key) {
      return { picture: state.shown?.picture ?? null, pending: null };
    }
    const pending =
      state.waiting.get(request.frame) ?? this.send(id, state, request);
    this.prefetch(id, state, request);
    return { picture: state.shown?.picture ?? null, pending };
  }

  public shown(id: string): CodeFrame | null {
    return this.states.get(id)?.shown ?? null;
  }

  public hurry(id: string) {
    this.hurried.add(id);
  }

  public keep(ids: Set<string>) {
    let dropped = false;
    for (const [id, state] of this.states) {
      if (ids.has(id)) continue;
      this.switchTo(state, '');
      if (state.shown) this.retire(state.shown.picture);
      this.states.delete(id);
      dropped = true;
    }
    if (dropped && this.port) {
      void this.port.then(
        port => port.postMessage({ type: 'keep', ids: [...ids] }),
        () => undefined,
      );
    }
  }

  public dispose() {
    this.stop();
    if (this.settling !== null) clearTimeout(this.settling);
    const pictures = new Set(this.retired.splice(0));
    for (const state of this.states.values()) {
      for (const frame of state.frames.values()) pictures.add(frame.picture);
      if (state.shown) pictures.add(state.shown.picture);
    }
    for (const picture of pictures) picture.close();
    this.states.clear();
  }

  private stateOf(id: string, source: string) {
    let state = this.states.get(id);
    if (!state) {
      state = {
        key: '',
        source,
        changed: -Infinity,
        frames: new Map(),
        waiting: new Map(),
        shown: null,
        stalled: null,
        failed: null,
      };
      this.states.set(id, state);
    } else if (state.source !== source) {
      state.source = source;
      state.changed = this.hurried.delete(id) ? -Infinity : performance.now();
    }
    return state;
  }

  private switchTo(state: State, key: string) {
    for (const frame of state.frames.values()) {
      if (frame !== state.shown) this.retire(frame.picture);
    }
    state.frames.clear();
    state.waiting.clear();
    state.key = key;
  }

  private show(state: State, shown: CodeFrame, frame: number) {
    if (state.shown && state.shown !== shown) this.retire(state.shown.picture);
    state.shown = shown;
    for (const [other, kept] of state.frames) {
      if (other >= frame && other <= frame + AHEAD) continue;
      state.frames.delete(other);
      if (kept !== shown) this.retire(kept.picture);
    }
  }

  private prefetch(id: string, state: State, request: SceneCodeRequest) {
    if (state.stalled === state.key) return;
    for (
      let frame = request.frame + 1;
      frame <= request.frame + AHEAD;
      frame++
    ) {
      if (state.frames.has(frame) || state.waiting.has(frame)) continue;
      this.send(id, state, { ...request, frame });
      return;
    }
  }

  private settleIn(wait: number) {
    if (this.settling !== null) return;
    this.settling = setTimeout(() => {
      this.settling = null;
      this.onPicture();
    }, wait);
  }

  private send(id: string, state: State, request: SceneCodeRequest) {
    const seq = ++this.seq;
    const { key } = state;
    const { source } = request;
    const promise = new Promise<void>(done => {
      this.sent.set(seq, { id, key, source, frame: request.frame, done });
      void this.connect().then(
        port => {
          if (!this.sent.has(seq)) return;
          if (this.sent.size === 1) this.progress = performance.now();
          port.postMessage({ type: 'frame', seq, id, ...request });
        },
        () => undefined,
      );
    });
    state.waiting.set(request.frame, promise);
    return promise;
  }

  private connect() {
    this.port ??= new Promise<MessagePort>((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.sandbox.add('allow-scripts');
      frame.src = this.url;
      frame.title = 'Scene code';
      frame.ariaHidden = 'true';
      frame.tabIndex = -1;
      frame.style.cssText =
        'position:fixed;width:1px;height:1px;left:-10px;top:-10px;border:0;opacity:0;pointer-events:none';
      const missing = setTimeout(() => {
        reject(new Error(MISSING));
        this.fail(MISSING);
      }, STARTUP);
      frame.addEventListener('load', () => {
        clearTimeout(missing);
        const channel = new MessageChannel();
        channel.port1.onmessage = ({ data }: MessageEvent<SceneRunnerReply>) =>
          this.receive(data);
        frame.contentWindow?.postMessage('connect', '*', [channel.port2]);
        this.progress = performance.now();
        this.watchdog = setInterval(() => this.check(), STALL / 4);
        resolve(channel.port1);
      });
      document.body.append(frame);
      this.frame = frame;
    });
    return this.port;
  }

  private receive(reply: SceneRunnerReply) {
    const sent = this.sent.get(reply.seq);
    if (!sent) {
      reply.picture?.close();
      return;
    }
    this.sent.delete(reply.seq);
    this.progress = performance.now();
    const state = this.states.get(sent.id);
    if (state?.key === sent.key) {
      state.waiting.delete(sent.frame);
      if (reply.picture) {
        state.frames.set(sent.frame, {
          source: sent.source,
          picture: reply.picture,
          shapes: reply.shapes ?? [],
          elements: reply.elements ?? [],
          scenes: reply.scenes ?? [],
        });
      }
      if (reply.error || state.failed !== null) {
        state.failed = reply.error ? sent.key : null;
        this.onError(sent.id, reply.error ?? null);
      }
    } else {
      reply.picture?.close();
    }
    sent.done();
    this.onPicture();
  }

  private retire(picture: ImageBitmap) {
    this.retired.push(picture);
    while (this.retired.length > 4) this.retired.shift()?.close();
  }

  private check() {
    if (this.sent.size === 0) return;
    if (performance.now() - this.progress > STALL) this.fail(STALLED);
  }

  private fail(message: string) {
    const sent = [...this.sent.values()];
    this.sent.clear();
    this.stop();
    for (const { id, done } of sent) {
      this.states.get(id)?.waiting.clear();
      done();
    }
    const [stuck] = sent;
    if (stuck) {
      const state = this.states.get(stuck.id);
      if (state) {
        state.stalled = stuck.key;
        state.failed = stuck.key;
      }
      this.onError(stuck.id, message);
    }
    this.onPicture();
  }

  private stop() {
    if (this.watchdog !== null) clearInterval(this.watchdog);
    this.watchdog = null;
    this.frame?.remove();
    this.frame = null;
    void this.port?.then(
      port => port.close(),
      () => undefined,
    );
    this.port = null;
  }
}
