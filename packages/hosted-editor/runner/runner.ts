import type {
  CodeElement,
  CodeScene,
  CodeShape,
  SceneRunnerReply,
  SceneRunnerRequest,
} from '@motion-canvas/editor-react';
import * as twoD from '@saranatour1/2d';
import * as jsxRuntime from '@saranatour1/2d/lib/jsx-runtime';
import * as core from '@saranatour1/core';
import { ReadOnlyTimeEvents } from '@saranatour1/core/lib/scenes/timeEvents';
import {
  CodeError,
  compile,
  ELEMENT,
  elementsOf,
  evaluate,
  scenesOf,
} from './compile';

type FrameRequest = Extract<SceneRunnerRequest, { type: 'frame' }>;
type Scene2D = InstanceType<typeof twoD.Scene2D>;
type Jsx = typeof jsxRuntime.jsx;
type Node = InstanceType<typeof twoD.Node>;
type Description = core.FullSceneDescription<
  core.ThreadGeneratorFactory<twoD.View2D>
>;

interface Part extends CodeScene {
  scene: Scene2D;
}

interface Run {
  key: string;
  parts: Part[];
  index: number;
  manager: core.PlaybackManager;
  canvas: HTMLCanvasElement;
  context: CanvasRenderingContext2D;
  layers: [CanvasRenderingContext2D, CanvasRenderingContext2D] | null;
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

function descriptionsOf(source: string, exported: Record<string, unknown>) {
  const spots = scenesOf(source);
  if (spots.length === 0) {
    return [{ ...FIRST, description: sceneOf(exported.default) }];
  }
  return spots.map(({ key, index, scene }) => {
    const value = exported[key];
    return {
      ...scene,
      description: sceneOf(
        index === null ? value : (value as unknown[] | null)?.[index],
      ),
    };
  });
}

const FIRST = {
  name: 'scene',
  line: 1,
  at: 0,
  transitionAt: null,
  transition: null,
};

function create(request: FrameRequest, key: string): Run {
  const exported = evaluate(compile(request.source), MODULES, guard);
  const manager = new core.PlaybackManager();
  manager.fps = request.fps;
  const logger = new core.Logger();
  const playback = new core.PlaybackStatus(manager);
  const sharedWebGLContext = new core.SharedWebGLContext(logger);
  const parts = descriptionsOf(request.source, exported).map(
    ({ description, ...spot }, index) => {
      const full: Omit<Description, 'variables' | 'onReplaced'> = {
        ...description,
        name: `scene-code-${index}`,
        size: new core.Vector2(request.width, request.height),
        resolutionScale: request.scale,
        playback,
        logger,
        timeEventsClass: ReadOnlyTimeEvents,
        sharedWebGLContext,
        experimentalFeatures: true,
      };
      return {
        ...spot,
        scene: new description.klass(full as Description) as Scene2D,
        start: 0,
        end: Infinity,
      };
    },
  );
  const contextOf = () => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(request.width * request.scale);
    canvas.height = Math.round(request.height * request.scale);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The runner could not get a 2D canvas.');
    return context;
  };
  const context = contextOf();
  return {
    key,
    parts,
    index: 0,
    manager,
    canvas: context.canvas,
    context,
    layers: parts.length > 1 ? [contextOf(), contextOf()] : null,
    scale: request.scale,
    elements: elementsOf(request.source),
    frame: -1,
    failed: null,
  };
}

const runs = new Map<string, Run>();
const broken = new Map<string, { key: string; message: string }>();

const LONGEST = 600;
const BREATHE = 120;

const breathe = () => new Promise(resolve => setTimeout(resolve, 0));

async function measure(run: Run) {
  const limit = run.manager.fps * LONGEST;
  let start = 0;
  for (const part of run.parts) {
    let frames = 0;
    try {
      run.manager.frame = start;
      await part.scene.reset();
      while (!part.scene.isFinished() && start + frames < limit) {
        frames++;
        run.manager.frame = start + frames;
        await part.scene.next();
        if (frames % BREATHE === 0) await breathe();
      }
    } catch {
      frames = Math.max(frames, 1);
    }
    part.start = start;
    part.end = start + Math.max(frames, 1);
    start = part.end;
  }
  run.frame = -1;
}

function partAt(run: Run, frame: number) {
  const index = run.parts.findIndex(part => frame < part.end);
  return index < 0 ? run.parts.length - 1 : index;
}

async function step(run: Run, part: Part, local: number) {
  while (run.frame < local) {
    run.frame++;
    if (part.scene.isFinished()) continue;
    run.manager.frame = part.start + run.frame;
    await part.scene.next();
  }
}

async function finish(run: Run, index: number) {
  const part = run.parts[index];
  if (run.index !== index || run.frame < 0) {
    run.index = index;
    run.manager.frame = part.start;
    run.frame = 0;
    await part.scene.reset();
  }
  await step(run, part, part.end - part.start);
  return part.scene;
}

async function seek(run: Run, frame: number) {
  const index = partAt(run, frame);
  const part = run.parts[index];
  const local = frame - part.start;
  if (run.index !== index || run.frame < 0 || local < run.frame) {
    const previous = index > 0 ? await finish(run, index - 1) : undefined;
    run.index = index;
    run.manager.frame = part.start;
    run.frame = 0;
    run.failed = null;
    await part.scene.reset(previous);
  }
  await step(run, part, local);
}

async function draw(run: Run) {
  const scene = sceneOfRun(run);
  const previous = scene.previous;
  if (!run.layers || !previous || scene.isAfterTransitionIn()) {
    await scene.render(run.context);
    return;
  }
  const [under, over] = run.layers;
  await previous.render(under);
  await scene.render(over);
  const { width, height } = run.canvas;
  run.context.clearRect(0, 0, width, height);
  const onTop = core.unwrap(scene.previousOnTop);
  run.context.drawImage((onTop ? over : under).canvas, 0, 0);
  run.context.drawImage((onTop ? under : over).canvas, 0, 0);
}

function sceneOfRun(run: Run) {
  return run.parts[run.index].scene;
}

function scenesOfRun(run: Run): CodeScene[] | undefined {
  if (run.parts.length < 2) return undefined;
  return run.parts.map(
    ({ name, line, at, transitionAt, transition, start, end }) => ({
      name,
      line,
      at,
      transitionAt,
      transition,
      start,
      end,
    }),
  );
}

const matrixOf = ({ a, b, c, d, e, f }: DOMMatrix) => [a, b, c, d, e, f];

function boxOf(node: Node) {
  return node instanceof twoD.Layout && !(node instanceof twoD.Curve)
    ? core.BBox.fromSizeCentered(node.size())
    : node.cacheBBox();
}

function shapesOf(run: Run): CodeShape[] {
  const toCode = new DOMMatrix().scale(1 / run.scale);
  const scene = sceneOfRun(run);
  const execute = (
    scene as unknown as { execute<T>(callback: () => T): T }
  ).execute.bind(scene);
  return execute(() =>
    scene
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
    if (run.parts.length > 1) await measure(run);
  }
  if (run.failed && request.frame >= run.failed.frame) {
    throw new CodeError(run.failed.message);
  }
  try {
    await seek(run, request.frame);
    await draw(run);
  } catch (error) {
    run.failed = {
      frame: run.parts[run.index].start + run.frame,
      message: messageOf(error),
    };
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
        scenes: scenesOfRun(run),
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
