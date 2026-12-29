import { EventDispatcher } from '../events/EventDispatcher.js';
import { ValueDispatcher } from '../events/ValueDispatcher.js';
import type { Scene } from '../scenes/Scene.js';
import type { Sound } from '../scenes/Sounds.js';
import { ReadOnlyTimeEvents } from '../scenes/timeEvents/ReadOnlyTimeEvents.js';
import { clampRemap } from '../tweening/interpolationFunctions.js';
import { Vector2 } from '../types/Vector.js';
import { Semaphore } from '../utils/Semaphore.js';
import { useEditorTransport } from './EditorTransport.js';
import type { Exporter } from './Exporter.js';
import { PlaybackManager, PlaybackState } from './PlaybackManager.js';
import { PlaybackStatus } from './PlaybackStatus.js';
import type { Project } from './Project.js';
import { SharedWebGLContext } from './SharedWebGLContext.js';
import { Stage, StageSettings } from './Stage.js';
import { TimeEstimator } from './TimeEstimator.js';

function yieldToPage() {
  return new Promise<void>(resolve => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

export interface RendererSettings extends StageSettings {
  name: string;
  range: [number, number];
  fps: number;
  exporter: {
    name: string;
    options: unknown;
  };
}

export enum RendererState {
  Initial,
  Working,
  Aborting,
}

export enum RendererResult {
  Success,
  Error,
  Aborted,
}

/**
 * The rendering logic used by the editor to export animations.
 *
 * @remarks
 * This class uses the `PlaybackManager` to render animations. In contrast to a
 * player, a renderer does not use an update loop. It plays through the
 * animation as fast as it can, occasionally pausing to keep the UI responsive.
 *
 * The actual exporting is outsourced to an {@link Exporter}.
 */
export class Renderer {
  public get onStateChanged() {
    return this.state.subscribable;
  }
  private readonly state = new ValueDispatcher(RendererState.Initial);

  public get onFinished() {
    return this.finished.subscribable;
  }
  private readonly finished = new EventDispatcher<RendererResult>();

  public get onFrameChanged() {
    return this.frame.subscribable;
  }
  private readonly frame = new ValueDispatcher(0);

  public readonly stage = new Stage();
  public readonly estimator = new TimeEstimator();

  private readonly lock = new Semaphore();
  /** The playback the renderer drives, with its own copies of the scenes. */
  public readonly playback: PlaybackManager;
  public readonly status: PlaybackStatus;
  private readonly sharedWebGLContext: SharedWebGLContext;
  private exporter: Exporter | null = null;
  private abortController: AbortController | null = null;

  public constructor(private project: Project) {
    this.playback = new PlaybackManager();
    this.status = new PlaybackStatus(this.playback);
    this.sharedWebGLContext = new SharedWebGLContext(this.project.logger);
    const scenes: Scene[] = [];
    for (const description of project.scenes) {
      const scene = new description.klass({
        ...description,
        meta: description.meta.clone(),
        logger: this.project.logger,
        playback: this.status,
        size: new Vector2(1920, 1080),
        resolutionScale: 1,
        timeEventsClass: ReadOnlyTimeEvents,
        sharedWebGLContext: this.sharedWebGLContext,
        experimentalFeatures: project.experimentalFeatures,
      });
      scenes.push(scene);
    }
    this.playback.setup(scenes);
  }

  /**
   * Render the animation using the provided settings.
   *
   * @param settings - The rendering settings.
   * @param exporter - An exporter to use instead of the one the settings name,
   *                   such as one the editor made itself.
   */
  public async render(settings: RendererSettings, exporter?: Exporter) {
    if (this.state.current !== RendererState.Initial) return;
    await this.lock.acquire();
    this.estimator.reset();
    this.state.current = RendererState.Working;
    let result: RendererResult;
    try {
      this.abortController = new AbortController();
      result = await this.run(settings, this.abortController.signal, exporter);
    } catch (e: any) {
      this.project.logger.error(e);
      result = RendererResult.Error;
      if (this.exporter) {
        try {
          await this.exporter.stop?.(result);
        } catch {
          // do nothing
        }
        this.exporter = null;
      }
    }

    this.estimator.update(1);
    this.state.current = RendererState.Initial;
    this.finished.dispatch(result);
    this.sharedWebGLContext.dispose();
    this.lock.release();
  }

  /**
   * Abort the ongoing render process.
   */
  public abort() {
    if (this.state.current !== RendererState.Working) return;
    this.abortController?.abort();
    this.state.current = RendererState.Aborting;
  }

  /**
   * Export an individual frame.
   *
   * @remarks
   * This method always uses the default `ImageExporter`.
   *
   * @param settings - The rendering settings.
   * @param time - The timestamp to export.
   */
  public async renderFrame(settings: RendererSettings, time: number) {
    await this.lock.acquire();

    try {
      const frame = this.status.secondsToFrames(time);
      this.stage.configure(settings);
      this.playback.fps = settings.fps;
      this.playback.state = PlaybackState.Rendering;

      await this.reloadScenes(settings);
      await this.playback.reset();
      await this.playback.seek(frame);
      await this.stage.render(
        this.playback.currentScene!,
        this.playback.previousScene,
      );

      const transport = useEditorTransport();
      if (transport.available) {
        transport
          .exportFile({
            frame,
            name: frame.toString().padStart(6, '0'),
            data: this.stage.finalBuffer.toDataURL('image/png'),
            mimeType: 'image/png',
            subDirectories: ['still', this.project.name],
          })
          .catch(e => this.project.logger.error(e));
      }
    } catch (e: any) {
      this.project.logger.error(e);
    }

    this.lock.release();
  }

  /**
   * Draw one frame and return the canvas it is on.
   *
   * @remarks
   * The canvas is the renderer's own, so read it, for instance with
   * `toBlob`, before rendering anything else.
   *
   * @param settings - The rendering settings.
   * @param scene - The name of the scene, or the first scene when omitted.
   * @param frame - The frame, counted from the first frame of the scene.
   */
  public async renderStill(
    settings: RendererSettings,
    scene: string | undefined,
    frame: number,
  ): Promise<HTMLCanvasElement> {
    await this.lock.acquire();
    try {
      this.stage.configure(settings);
      this.playback.fps = settings.fps;
      this.playback.state = PlaybackState.Rendering;
      await this.reloadScenes(settings);
      await this.playback.recalculate();
      const scenes = this.playback.onScenesRecalculated.current;
      const found =
        scene === undefined
          ? scenes[0]
          : scenes.find(other => other.name === scene);
      if (!found) {
        throw new Error(`There is no scene named "${scene}".`);
      }
      const last = Math.max(found.firstFrame, found.lastFrame - 1);
      const target = Math.min(
        Math.max(found.firstFrame + Math.round(frame), found.firstFrame),
        last,
      );
      await this.playback.reset();
      await this.playback.seek(target);
      await this.stage.render(
        this.playback.currentScene!,
        this.playback.previousScene,
      );
      return this.stage.finalBuffer;
    } finally {
      this.sharedWebGLContext.dispose();
      this.lock.release();
    }
  }

  private async run(
    settings: RendererSettings,
    signal: AbortSignal,
    given?: Exporter,
  ): Promise<RendererResult> {
    if (given) {
      this.exporter = given;
    } else {
      const exporterClass = this.project.meta.rendering.exporter.exporters.find(
        exporter => exporter.id === settings.exporter.name,
      );
      if (!exporterClass) {
        this.project.logger.error(
          `Could not find the "${settings.exporter.name}" exporter.`,
        );
        return RendererResult.Error;
      }
      this.exporter = await exporterClass.create(this.project, settings);
    }
    if (this.exporter.configuration) {
      settings = {
        ...settings,
        ...((await this.exporter.configuration()) ?? {}),
      };
    }
    this.stage.configure(settings);
    this.playback.fps = settings.fps;
    this.playback.state = PlaybackState.Rendering;
    const from = this.status.secondsToFrames(settings.range[0]);
    this.frame.current = from;

    await this.reloadScenes(settings);
    await this.playback.recalculate();
    if (signal.aborted) return RendererResult.Aborted;

    const sounds = this.collectSounds();
    await this.playback.reset();
    if (signal.aborted) return RendererResult.Aborted;

    const to = Math.min(
      this.playback.duration,
      this.status.secondsToFrames(settings.range[1]),
    );
    await this.playback.seek(from);
    if (signal.aborted) return RendererResult.Aborted;

    await this.exporter.start?.(sounds, to - from);
    let lastRefresh = performance.now();
    let result = RendererResult.Success;
    try {
      this.estimator.reset(1 / (to - from));
      await this.exportFrame(signal);
      this.estimator.update(clampRemap(from, to, 0, 1, this.playback.frame));

      if (signal.aborted) {
        result = RendererResult.Aborted;
      } else {
        let finished = false;
        while (!finished) {
          await this.playback.progress();
          await this.exportFrame(signal);
          this.estimator.update(
            clampRemap(from, to, 0, 1, this.playback.frame),
          );
          if (performance.now() - lastRefresh > 1000 / 30) {
            lastRefresh = performance.now();
            await yieldToPage();
          }
          if (this.playback.finished || this.playback.frame >= to) {
            finished = true;
          }
          if (signal.aborted) {
            result = RendererResult.Aborted;
            finished = true;
          }
        }
      }
    } catch (e: any) {
      this.project.logger.error(e);
      result = RendererResult.Error;
    }

    await this.exporter.stop?.(result);
    this.exporter = null;
    return result;
  }

  private async reloadScenes(settings: RendererSettings) {
    for (let i = 0; i < this.project.scenes.length; i++) {
      const description = this.project.scenes[i];
      const scene = this.playback.onScenesRecalculated.current[i];
      scene.reload({
        config: description.onReplaced.current.config,
        size: settings.size,
        resolutionScale: settings.resolutionScale,
      });
      scene.meta.set(description.meta.get());
      scene.variables.updateSignals(this.project.variables ?? {});
    }
  }

  private collectSounds() {
    const sounds: Sound[] = [];
    for (const scene of this.playback.onScenesRecalculated.current) {
      sounds.push(...scene.sounds.getSounds());
    }
    return sounds;
  }

  private async exportFrame(signal: AbortSignal) {
    this.frame.current = this.playback.frame;
    await this.stage.render(
      this.playback.currentScene!,
      this.playback.previousScene,
    );

    const sceneFrame =
      this.playback.frame - this.playback.currentScene.firstFrame;
    await this.exporter!.handleFrame(
      this.stage.finalBuffer,
      this.playback.frame,
      sceneFrame,
      this.playback.currentScene.name,
      signal,
      this.stage.context,
    );
  }
}
