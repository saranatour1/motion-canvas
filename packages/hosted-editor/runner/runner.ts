import type {
  CodeElement,
  CodeShape,
  SceneRunnerReply,
  SceneRunnerRequest,
} from '@motion-canvas/editor-react';
import * as twoD from '@saranatour1/2d';
import * as jsxRuntime from '@saranatour1/2d/lib/jsx-runtime';
import * as core from '@saranatour1/core';
import { ReadOnlyTimeEvents } from '@saranatour1/core/lib/scenes/timeEvents';
import { CodeError, compile, ELEMENT, elementsOf, evaluate } from './compile';

type FrameRequest = Extract<SceneRunnerRequest, { type: 'frame' }>;
type Scene2D = InstanceType<typeof twoD.Scene2D>;
type Jsx = typeof jsxRuntime.jsx;
type Node = InstanceType<typeof twoD.Node>;
type Description = core.FullSceneDescription<
  core.ThreadGeneratorFactory<twoD.View2D>
>;

interface Run {
  key: string;
  scene: Scene2D;
  manager: core.PlaybackManager;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  scale: number;
  elements: CodeElement[];
  frame: number;
  failed: { frame: number; message: string } | null;
}

const tags = new WeakMap<object, number>();

const tagged: Jsx = (type, config, key) => {
  const { [ELEMENT]: element, ...rest } = config as Parameters<Jsx>[1] &
    Record<typeof ELEMENT, unknown>;
  const made = jsxRuntime.jsx(type, rest, key);
  if (typeof element === 'number' && made instanceof twoD.Node) {
    tags.set(made, element);
  }
  return made;
};

const runtime = { ...jsxRuntime, jsx: tagged, jsxs: tagged };

const MODULES: Record<string, unknown> = {
  '@saranatour1/core': core,
  '@motion-canvas/core': core,
  '@saranatour1/2d': twoD,
  '@motion-canvas/2d': twoD,
  '@saranatour1/2d/lib/jsx-runtime': runtime,
  '@motion-canvas/2d/lib/jsx-runtime': runtime,
};

const LOOP_LIMIT = 1000;
let awake = performance.now();
setInterval(() => {
  awake = performance.now();
}, 100);

function guard(line: number) {
  if (performance.now() - awake > LOOP_LIMIT) {
    throw new CodeError(
      'This loop ran for more than a second without stopping, so it was stopped.',
      line,
    );
  }
}

function messageOf(error: unknown) {
  if (error instanceof CodeError) return error.message;
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return String(error);
}

function sceneOf(exported: unknown) {
  if (typeof exported === 'function') {
    return twoD.makeScene2D(exported as Parameters<typeof twoD.makeScene2D>[0]);
  }
  const description = exported as Partial<
    ReturnType<typeof twoD.makeScene2D>
  > | null;
  if (typeof description?.klass === 'function') {
    return description as ReturnType<typeof twoD.makeScene2D>;
  }
  throw new CodeError(
    'Export the scene as default: export default makeScene2D(function* (view) { ... });',
  );
}

function create(request: FrameRequest, key: string): Run {
  const description = sceneOf(
    evaluate(compile(request.source), MODULES, guard),
  );
  const manager = new core.PlaybackManager();
  manager.fps = request.fps;
  const logger = new core.Logger();
  const full: Omit<Description, 'variables' | 'onReplaced'> = {
    ...description,
    name: 'scene-code',
    size: new core.Vector2(request.width, request.height),
    resolutionScale: request.scale,
    playback: new core.PlaybackStatus(manager),
    logger,
    timeEventsClass: ReadOnlyTimeEvents,
    sharedWebGLContext: new core.SharedWebGLContext(logger),
    experimentalFeatures: true,
  };
  const scene = new description.klass(full as Description) as Scene2D;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(request.width * request.scale);
  canvas.height = Math.round(request.height * request.scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The runner could not get a 2D canvas.');
  return {
    key,
    scene,
    manager,
    canvas,
    context,
    scale: request.scale,
    elements: elementsOf(request.source),
    frame: -1,
    failed: null,
  };
}

const runs = new Map<string, Run>();
const broken = new Map<string, { key: string; message: string }>();

async function restart(run: Run) {
  run.manager.frame = 0;
  run.frame = 0;
  run.failed = null;
  await run.scene.reset();
}

async function seek(run: Run, frame: number) {
  if (run.frame < 0 || frame < run.frame) await restart(run);
  while (run.frame < frame) {
    run.frame++;
    if (run.scene.isFinished()) continue;
    run.manager.frame = run.frame;
    await run.scene.next();
  }
}

const matrixOf = ({ a, b, c, d, e, f }: DOMMatrix) => [a, b, c, d, e, f];

function boxOf(node: Node) {
  return node instanceof twoD.Layout && !(node instanceof twoD.Curve)
    ? core.BBox.fromSizeCentered(node.size())
    : node.cacheBBox();
}

function shapesOf(run: Run): CodeShape[] {
  const toCode = new DOMMatrix().scale(1 / run.scale);
  const execute = (
    run.scene as unknown as { execute<T>(callback: () => T): T }
  ).execute.bind(run.scene);
  return execute(() =>
    run.scene
      .getView()
      .findAll((node): node is Node => tags.has(node))
      .flatMap(node => {
        const box = boxOf(node);
        if (node.absoluteOpacity() <= 0 || (!box.width && !box.height)) {
          return [];
        }
        return [
          {
            element: tags.get(node) ?? -1,
            box: { x: box.x, y: box.y, width: box.width, height: box.height },
            matrix: matrixOf(toCode.multiply(node.localToWorld())),
            toParent: matrixOf(node.localToParent()),
          },
        ];
      }),
  );
}

function keyOf(request: FrameRequest) {
  return JSON.stringify([
    request.source,
    request.width,
    request.height,
    request.scale,
    request.fps,
  ]);
}

async function render(
  request: FrameRequest,
): Promise<{ picture: ImageBitmap; run: Run }> {
  const key = keyOf(request);
  const failure = broken.get(request.id);
  if (failure?.key === key) throw new CodeError(failure.message);
  let run = runs.get(request.id);
  if (run?.key !== key) {
    runs.delete(request.id);
    broken.delete(request.id);
    try {
      run = create(request, key);
    } catch (error) {
      broken.set(request.id, { key, message: messageOf(error) });
      throw error;
    }
    runs.set(request.id, run);
  }
  if (run.failed && request.frame >= run.failed.frame) {
    throw new CodeError(run.failed.message);
  }
  try {
    await seek(run, request.frame);
    await run.scene.render(run.context);
  } catch (error) {
    run.failed = { frame: run.frame, message: messageOf(error) };
    throw error;
  }
  return { picture: await createImageBitmap(run.canvas), run };
}

const latest = new Map<string, string>();

async function answer(
  request: SceneRunnerRequest,
): Promise<[SceneRunnerReply, Transferable[]] | null> {
  if (request.type === 'keep') {
    for (const id of [...runs.keys(), ...broken.keys()]) {
      if (request.ids.includes(id)) continue;
      runs.delete(id);
      broken.delete(id);
      latest.delete(id);
    }
    return null;
  }
  if (latest.get(request.id) !== keyOf(request)) {
    return [{ seq: request.seq }, []];
  }
  try {
    const { picture, run } = await render(request);
    return [
      {
        seq: request.seq,
        picture,
        shapes: shapesOf(run),
        elements: run.elements,
      },
      [picture],
    ];
  } catch (error) {
    return [{ seq: request.seq, error: messageOf(error) }, []];
  }
}

function listen(port: MessagePort) {
  let queue: Promise<void> = document.fonts
    .load('48px Roboto')
    .then(() => undefined);
  port.onmessage = ({ data }: MessageEvent<SceneRunnerRequest>) => {
    if (data.type === 'frame') latest.set(data.id, keyOf(data));
    queue = queue.then(async () => {
      const reply = await answer(data);
      if (reply) port.postMessage(...reply);
    });
  };
}

addEventListener('message', event => {
  const [port] = event.ports;
  if (event.source === parent && event.data === 'connect' && port) {
    listen(port);
  }
});
