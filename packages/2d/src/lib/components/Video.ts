import {
  BBox,
  DependencyContext,
  PlaybackState,
  SerializedVector2,
  SignalValue,
  SimpleSignal,
  clamp,
  findVideoElement,
  hasThread,
  isReactive,
  useLogger,
  useThread,
  videoElement,
  videoFrameReader,
} from '@saranatour1/core';
import { computed } from '../decorators/computed.js';
import { nodeName } from '../decorators/nodeName.js';
import { initial, signal } from '../decorators/signal.js';
import { DesiredLength } from '../partials/types.js';
import { drawImage } from '../utils/CanvasUtils.js';
import { cropBox } from '../utils/crop.js';
import { Rect, RectProps } from './Rect.js';
import reactivePlaybackRate from './__logs__/reactive-playback-rate.md';

export interface VideoProps extends RectProps {
  /**
   * {@inheritDoc Video.src}
   */
  src?: SignalValue<string>;
  /**
   * {@inheritDoc Video.alpha}
   */
  alpha?: SignalValue<number>;
  /**
   * {@inheritDoc Video.smoothing}
   */
  smoothing?: SignalValue<boolean>;
  /**
   * How much of the top to cut off, as a share of the height from 0 to 1.
   */
  cropTop?: SignalValue<number>;
  /**
   * How much of the right side to cut off, as a share of the width.
   */
  cropRight?: SignalValue<number>;
  /**
   * How much of the bottom to cut off, as a share of the height.
   */
  cropBottom?: SignalValue<number>;
  /**
   * How much of the left side to cut off, as a share of the width.
   */
  cropLeft?: SignalValue<number>;
  /**
   * {@inheritDoc Video.loop}
   */
  loop?: SignalValue<boolean>;
  /**
   * {@inheritDoc Video.playbackRate}
   */
  playbackRate?: number;
  /**
   * The starting time for this video in seconds.
   */
  time?: SignalValue<number>;
  play?: boolean;
  /**
   * {@inheritDoc Video.muted}
   */
  muted?: SignalValue<boolean>;
  media?: SignalValue<string | null>;
}

/** The events after which a waiting video can play on. */
const WAIT_EVENTS = ['canplay', 'playing', 'error', 'emptied'] as const;

/** The longest the picture waits for a video's file, in milliseconds. */
const MAX_WAIT = 4000;

/** How far, in seconds, a playing video may be behind before it is seeked. */
const MAX_BEHIND = 0.2;

/** How far, in seconds, a playing video may be ahead before it is seeked. */
const MAX_AHEAD = 0.5;

@nodeName('Video')
export class Video extends Rect {
  /**
   * The source of this video.
   *
   * @example
   * Using a local video:
   * ```tsx
   * import video from './example.mp4';
   * // ...
   * view.add(<Video src={video} />)
   * ```
   * Loading an image from the internet:
   * ```tsx
   * view.add(<Video src="https://example.com/video.mp4" />)
   * ```
   */
  @signal()
  declare public readonly src: SimpleSignal<string, this>;

  /**
   * The alpha value of this video.
   *
   * @remarks
   * Unlike opacity, the alpha value affects only the video itself, leaving the
   * fill, stroke, and children intact.
   */
  @initial(1)
  @signal()
  declare public readonly alpha: SimpleSignal<number, this>;

  /**
   * Whether the video should be smoothed.
   *
   * @remarks
   * When disabled, the video will be scaled using the nearest neighbor
   * interpolation with no smoothing. The resulting video will appear pixelated.
   *
   * @defaultValue true
   */
  @initial(true)
  @signal()
  declare public readonly smoothing: SimpleSignal<boolean, this>;

  /**
   * How much of the top of the source to cut off, as a share of its height
   * from 0 to 1. The node keeps the shape of what is left.
   */
  @initial(0)
  @signal()
  declare public readonly cropTop: SimpleSignal<number, this>;

  /** How much of the right side of the source to cut off, from 0 to 1. */
  @initial(0)
  @signal()
  declare public readonly cropRight: SimpleSignal<number, this>;

  /** How much of the bottom of the source to cut off, from 0 to 1. */
  @initial(0)
  @signal()
  declare public readonly cropBottom: SimpleSignal<number, this>;

  /** How much of the left side of the source to cut off, from 0 to 1. */
  @initial(0)
  @signal()
  declare public readonly cropLeft: SimpleSignal<number, this>;

  /** The part of the source left after the crop, in its pixels. */
  protected croppedSource(width: number, height: number) {
    return cropBox(width, height, {
      top: this.cropTop(),
      right: this.cropRight(),
      bottom: this.cropBottom(),
      left: this.cropLeft(),
    });
  }

  /**
   * Whether this video should loop upon reaching the end.
   */
  @initial(false)
  @signal()
  declare public readonly loop: SimpleSignal<boolean, this>;

  /**
   * The rate at which the video plays, as multiples of the normal speed.
   *
   * @defaultValue 1
   */
  @initial(1)
  @signal()
  declare public readonly playbackRate: SimpleSignal<number, this>;

  /**
   * Whether the video plays without sound, for when its sound comes from
   * somewhere else.
   *
   * @defaultValue false
   */
  @initial(false)
  @signal()
  declare public readonly muted: SimpleSignal<boolean, this>;

  @initial(null)
  @signal()
  declare public readonly media: SimpleSignal<string | null, this>;

  @initial(0)
  @signal()
  declare protected readonly time: SimpleSignal<number, this>;

  @initial(false)
  @signal()
  declare protected readonly playing: SimpleSignal<boolean, this>;

  private lastTime = -1;

  public constructor({ play, ...props }: VideoProps) {
    super(props);
    if (play) {
      this.play();
    }
  }

  /**
   * {@inheritDoc Curve.completion}
   */
  public curveCompletion(): number {
    return super.completion();
  }

  public isPlaying(): boolean {
    return this.playing();
  }

  public getCurrentTime(): number {
    return this.clampTime(this.time());
  }

  public getDuration(): number {
    return this.video().duration;
  }

  protected override desiredSize(): SerializedVector2<DesiredLength> {
    const custom = super.desiredSize();
    if (custom.x === null && custom.y === null) {
      const image = this.video();
      const cropped = this.croppedSource(image.videoWidth, image.videoHeight);
      return {
        x: cropped.width,
        y: cropped.height,
      };
    }

    return custom;
  }

  /**
   * The completion of this video in the range from 0 to 1.
   *
   * @remarks
   * To get the percentage of the stroke that's currently visible, use
   * {@link Video.curveCompletion} instead.
   */
  @computed()
  public override completion(): number {
    return this.clampTime(this.time()) / this.video().duration;
  }

  @computed()
  protected video(): HTMLVideoElement {
    const video = videoElement(this.media() ?? this.key, this.src());

    if (video.readyState < 2) {
      DependencyContext.collectPromise(
        new Promise<void>(resolve => {
          const listener = () => {
            resolve();
            video.removeEventListener('canplay', listener);
          };
          video.addEventListener('canplay', listener);
        }),
      );
    }

    return video;
  }

  @computed()
  protected seekedVideo(): HTMLVideoElement {
    const video = this.video();
    const time = this.clampTime(this.time());

    video.playbackRate = this.playbackRate();
    video.muted = this.muted();

    if (!video.paused) {
      video.pause();
    }

    if (this.lastTime === time && video.currentTime === time) {
      return video;
    }

    this.setCurrentTime(time);

    return video;
  }

  @computed()
  protected fastSeekedVideo(): HTMLVideoElement {
    const video = this.video();
    const time = this.clampTime(this.time());

    video.playbackRate = this.playbackRate();

    if (this.lastTime === time) {
      return video;
    }

    const playing =
      this.playing() && time < video.duration && video.playbackRate > 0;
    if (playing) {
      if (video.paused) {
        // Set only before a play, so a video that had to be muted to play
        // stays muted until the next one.
        video.muted = this.muted();
        DependencyContext.collectPromise(this.startPlaying(video));
      }
    } else {
      if (!video.paused) {
        video.pause();
      }
    }

    // A video a little ahead is left to play: it is the player that is late,
    // and seeking the video back would make it wait for its file again.
    const ahead = video.currentTime - time;
    if (ahead < -MAX_BEHIND || ahead > (playing ? MAX_AHEAD : MAX_BEHIND)) {
      this.setCurrentTime(time);
    } else if (!playing) {
      video.currentTime = time;
    }

    // While the video waits for its file, the picture waits with it, instead
    // of moving on and seeking the video again, which would make it wait for
    // the file all over again.
    if (
      playing &&
      !video.paused &&
      !video.seeking &&
      video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
    ) {
      DependencyContext.collectPromise(Video.loaded(video));
    }

    return video;
  }

  /**
   * Plays a video. A browser that refuses to play it with sound, because the
   * page hasn't been clicked yet, plays it muted instead.
   */
  private async startPlaying(video: HTMLVideoElement) {
    try {
      await video.play();
    } catch {
      if (video.muted) return;
      video.muted = true;
      await video.play().catch(() => {});
    }
  }

  /**
   * Resolves once a video has enough of its file to play on, or after a few
   * seconds, so a stalled download doesn't hold the player forever.
   */
  private static loaded(video: HTMLVideoElement) {
    return new Promise<void>(resolve => {
      const done = () => {
        clearTimeout(timeout);
        for (const event of WAIT_EVENTS) {
          video.removeEventListener(event, done);
        }
        resolve();
      };
      const timeout = setTimeout(done, MAX_WAIT);
      for (const event of WAIT_EVENTS) {
        video.addEventListener(event, done);
      }
    });
  }

  private renderedFrame(): HTMLCanvasElement | null {
    if (this.view().playbackState() !== PlaybackState.Rendering) return null;
    const frame = videoFrameReader()?.frame(
      this.media() ?? this.key,
      this.src(),
      this.clampTime(this.time()),
    );
    if (!frame) return null;
    if (frame.ready) DependencyContext.collectPromise(frame.ready);
    return frame.canvas;
  }

  private picture(): {
    image: CanvasImageSource;
    width: number;
    height: number;
  } {
    const frame = this.renderedFrame();
    if (frame) {
      return { image: frame, width: frame.width, height: frame.height };
    }
    const playbackState = this.view().playbackState();
    const video =
      playbackState === PlaybackState.Playing ||
      playbackState === PlaybackState.Presenting
        ? this.fastSeekedVideo()
        : this.seekedVideo();
    return { image: video, width: video.videoWidth, height: video.videoHeight };
  }

  protected override draw(context: CanvasRenderingContext2D) {
    this.drawShape(context);
    const alpha = this.alpha();
    const picture = alpha > 0 ? this.picture() : null;
    if (picture && picture.width > 0 && picture.height > 0) {
      const box = BBox.fromSizeCentered(this.computedSize());
      context.save();
      context.clip(this.getPath());
      if (alpha < 1) {
        context.globalAlpha *= alpha;
      }
      context.imageSmoothingEnabled = this.smoothing();
      drawImage(
        context,
        picture.image,
        this.croppedSource(picture.width, picture.height),
        box,
      );
      context.restore();
    }

    if (this.clip()) {
      context.clip(this.getPath());
    }

    this.drawChildren(context);
  }

  protected override applyFlex() {
    super.applyFlex();
    const video = this.video();
    const cropped = this.croppedSource(video.videoWidth, video.videoHeight);
    this.element.style.aspectRatio = (
      this.ratio() ?? cropped.width / cropped.height
    ).toString();
  }

  protected setCurrentTime(value: number) {
    const video = this.video();
    if (video.readyState < 2) return;

    video.currentTime = value;
    this.lastTime = value;
    if (video.seeking) {
      DependencyContext.collectPromise(
        new Promise<void>(resolve => {
          const listener = () => {
            resolve();
            video.removeEventListener('seeked', listener);
          };
          video.addEventListener('seeked', listener);
        }),
      );
    }
  }

  protected setPlaybackRate(playbackRate: number) {
    let value: number;
    if (isReactive(playbackRate)) {
      value = playbackRate();
      useLogger().warn({
        message: 'Invalid value set as the playback rate',
        remarks: reactivePlaybackRate,
        inspect: this.key,
        stack: new Error().stack,
      });
    } else {
      value = playbackRate;
    }
    this.playbackRate.context.setter(value);

    if (this.playing() && hasThread()) {
      if (value === 0) {
        this.pause();
      } else {
        const time = useThread().time;
        const start = time();
        const offset = this.time();
        this.time(() => this.clampTime(offset + (time() - start) * value));
      }
    }
  }

  public override dispose() {
    // A playing video would go on playing, and be heard, once its node is
    // gone.
    findVideoElement(this.media() ?? this.key, this.src())?.pause();
    super.dispose();
  }

  public play() {
    const time = useThread().time;
    const start = time();
    const offset = this.time();
    const playbackRate = this.playbackRate();
    this.playing(true);
    this.time(() => this.clampTime(offset + (time() - start) * playbackRate));
  }

  public pause() {
    this.playing(false);
    this.time.save();
    this.video().pause();
  }

  public seek(time: number) {
    const playing = this.playing();
    this.time(this.clampTime(time));
    if (playing) {
      this.play();
    } else {
      this.pause();
    }
  }

  public clampTime(time: number): number {
    const duration = this.video().duration;
    if (this.loop()) {
      time %= duration;
    }
    return clamp(0, duration, time);
  }

  protected override collectAsyncResources() {
    super.collectAsyncResources();
    if (!this.renderedFrame()) this.seekedVideo();
  }
}
