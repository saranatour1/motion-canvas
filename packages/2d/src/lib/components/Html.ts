import {
  BBox,
  DependencyContext,
  SignalValue,
  SimpleSignal,
} from '@saranatour1/core';
import { computed } from '../decorators/computed.js';
import { nodeName } from '../decorators/nodeName.js';
import { initial, signal } from '../decorators/signal.js';
import { drawImage } from '../utils/CanvasUtils.js';
import { Rect, RectProps } from './Rect.js';

export interface HtmlProps extends RectProps {
  /**
   * {@inheritDoc Html.html}
   */
  html?: SignalValue<string>;
  /**
   * {@inheritDoc Html.css}
   */
  css?: SignalValue<string>;
  /**
   * {@inheritDoc Html.resolution}
   */
  resolution?: SignalValue<number>;
  /**
   * {@inheritDoc Html.time}
   */
  time?: SignalValue<number>;
  /**
   * {@inheritDoc Html.animate}
   */
  animate?: HtmlAnimate | null;
}

/**
 * Seeks an animation of the HTML to a time, in seconds from the start of the
 * node's timeline.
 */
export type HtmlSeek = (time: number) => void;

/**
 * Builds animations for the HTML, once each time the HTML changes.
 *
 * @remarks
 * It is given the box the HTML is laid out in. Make the animations paused,
 * because the node, not the clock, moves them: return a function that seeks
 * them to a time in seconds, and the node calls it before every frame it
 * draws. A GSAP timeline is seeked with `seek`, and Motion's animation
 * controls with `time`.
 *
 * Only animations that seek to a time are frame accurate: a frame shows
 * whatever the HTML looks like once `seek` returns.
 */
export type HtmlAnimate = (box: HTMLElement) => HtmlSeek | void;

/** How long a frame waits for the browser to paint the HTML, at most. */
const PAINT_TIMEOUT = 2000;

const BOX_CLASS = 'mc-html-box';
const BOX_CSS = `.${BOX_CLASS}{display:block;box-sizing:border-box;width:100%;height:100%;overflow:hidden;}`;

/** Holds every animation at its start, for HTML drawn as an image. */
const FROZEN_CSS = `.${BOX_CLASS},.${BOX_CLASS} *{animation-play-state:paused!important;transition:none!important;}`;

/**
 * The CSS with `:host` standing for the box the HTML goes in, so that the
 * page's CSS, which wins over `:host` rules, can't change it.
 */
const scopeCss = (css: string) => css.replace(/:host\b/g, `.${BOX_CLASS}`);

/** The parts of the HTML-in-Canvas API this node uses. */
interface DrawableCanvas extends HTMLCanvasElement {
  requestPaint(): void;
  onpaint: ((event: Event) => void) | null;
}
interface DrawableContext extends CanvasRenderingContext2D {
  drawElementImage(
    element: Element,
    dx: number,
    dy: number,
    dwidth: number,
    dheight: number,
  ): void;
}
interface SafeHtmlTarget {
  setHTML(html: string, options?: { sanitizer?: object }): void;
}

/**
 * Whether this browser can draw HTML with the HTML-in-Canvas API
 * (`drawElementImage`) and set it without running its scripts (`setHTML`).
 */
export function supportsHtmlInCanvas(): boolean {
  return (
    typeof CanvasRenderingContext2D !== 'undefined' &&
    'drawElementImage' in CanvasRenderingContext2D.prototype &&
    typeof ShadowRoot !== 'undefined' &&
    'setHTML' in ShadowRoot.prototype
  );
}

/** The hidden canvas a node's HTML is laid out and painted in. */
interface Stage {
  canvas: DrawableCanvas;
  context: DrawableContext;
  host: HTMLDivElement;
  /** The box the HTML goes in, which `:host` in the CSS stands for. */
  box: HTMLDivElement;
  sheet: CSSStyleSheet;
  /** The HTML and CSS the box has now, so that they are only set on change. */
  html: string | null;
  css: string | null;
  painted: string | null;
  /** Seeks the animations that `animate` built for this HTML. */
  seek: HtmlSeek | null;
  animate: HtmlAnimate | null;
}

/**
 * Pauses every CSS animation, transition and Web Animation of the box and
 * what is in it, and moves them to a time in seconds.
 */
function seekAnimations(animations: Animation[], time: number) {
  for (const animation of animations) {
    animation.pause();
    animation.currentTime = time * 1000;
  }
}

/**
 * A node that shows HTML and CSS.
 *
 * @remarks
 * Where the browser has the HTML-in-Canvas API, the HTML is laid out by the
 * browser in a hidden canvas and drawn with `drawElementImage`, so it looks
 * the same as on a web page: any CSS, web fonts, SVG and same-origin images.
 * Elsewhere it is drawn as an SVG `foreignObject` image, which leaves out
 * images and fonts the document doesn't have.
 *
 * Scripts and event handlers in the HTML never run. The CSS applies only to
 * this node's HTML. Give the node a `width` and a `height`: the HTML is laid
 * out in a box of that size.
 *
 * CSS animations in the HTML follow `time`, not the clock,
 * so they can be scrubbed and rendered frame by frame. Animations made in
 * code, such as with GSAP or Motion, go in `animate`. Both need the
 * HTML-in-Canvas API; elsewhere the HTML is drawn as it is at the start.
 *
 * @example
 * ```tsx
 * view.add(
 *   <Html
 *     width={600}
 *     height={200}
 *     html={'<h1>Hello <em>world</em></h1>'}
 *     css={'h1 { color: white; font: 700 64px system-ui; }'}
 *   />,
 * );
 * ```
 *
 * An animation from GSAP, made paused and moved by the node:
 * ```tsx
 * <Html
 *   width={600}
 *   height={200}
 *   html={'<h1>Hello</h1>'}
 *   time={() => clock()}
 *   animate={box => {
 *     const timeline = gsap.timeline({paused: true});
 *     timeline.from(box.querySelector('h1'), {y: 40, opacity: 0, duration: 1});
 *     return time => timeline.seek(time);
 *   }}
 * />
 * ```
 */
@nodeName('Html')
export class Html extends Rect {
  /**
   * The HTML to show. Scripts and event handlers are removed.
   */
  @initial('')
  @signal()
  declare public readonly html: SimpleSignal<string, this>;

  /**
   * CSS for the HTML. It applies only inside this node; `:host` is the box
   * the HTML is laid out in.
   */
  @initial('')
  @signal()
  declare public readonly css: SimpleSignal<string, this>;

  /**
   * How many pixels the HTML is painted with for each unit of its size. Raise
   * it to keep the HTML sharp when the node is scaled up.
   */
  @initial(2)
  @signal()
  declare public readonly resolution: SimpleSignal<number, this>;

  /**
   * The time, in seconds, that the HTML's animations show. CSS animations
   * and Web Animations are paused and moved to it, and so are the ones from
   * `animate`.
   */
  @initial(0)
  @signal()
  declare public readonly time: SimpleSignal<number, this>;

  /**
   * Builds animations for the HTML that follow `time`, such as a paused
   * GSAP timeline or Motion animation. See {@link HtmlAnimate}.
   *
   * @remarks
   * Setting it builds them again.
   */
  public get animate(): HtmlAnimate | null {
    return this.animateFunction();
  }
  public set animate(value: HtmlAnimate | null) {
    this.animateFunction(() => value);
  }

  @initial(null)
  @signal()
  declare private readonly animateFunction: SimpleSignal<
    HtmlAnimate | null,
    this
  >;

  private stage: Stage | null = null;
  private image: { svg: string; image: HTMLImageElement } | null = null;

  public constructor(props: HtmlProps) {
    const { animate, ...rest } = props;
    super(rest);
    if (animate) this.animate = animate;
  }

  public override dispose() {
    this.release();
    super.dispose();
  }

  private release() {
    if (this.stage) {
      this.stage.canvas.onpaint = null;
      this.stage.canvas.width = 0;
      this.stage.canvas.height = 0;
      this.stage.canvas.remove();
    }
    this.stage = null;
    this.image = null;
  }

  /** The painted HTML, or `null` while there is nothing to draw. */
  @computed()
  protected snapshot(): CanvasImageSource | null {
    const size = this.computedSize();
    const html = this.html();
    const css = this.css();
    const resolution = Math.max(0.1, this.resolution());
    const width = Math.ceil(size.x);
    const height = Math.ceil(size.y);
    if (width <= 0 || height <= 0 || typeof document === 'undefined') {
      return null;
    }
    if (this.absoluteOpacity() <= 0) {
      this.release();
      return null;
    }

    return supportsHtmlInCanvas()
      ? this.paintInCanvas(html, css, width, height, resolution)
      : this.paintAsImage(html, css, width, height, resolution);
  }

  private getStage(): Stage {
    if (this.stage) {
      return this.stage;
    }

    const canvas = document.createElement('canvas') as DrawableCanvas;
    // The browser only paints what is on the screen, so the canvas stays in
    // the corner, unseen and out of the way.
    canvas.setAttribute('content', 'drawable');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText =
      'position:fixed;left:0;top:0;opacity:0;pointer-events:none;z-index:-1;';
    const host = document.createElement('div');
    host.setAttribute('drawable', '');
    const root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    root.adoptedStyleSheets = [sheet];
    // The page's own CSS can reach the host element, but not inside it.
    const box = document.createElement('div');
    box.className = BOX_CLASS;
    root.append(box);
    canvas.append(host);
    document.body.append(canvas);

    this.stage = {
      canvas,
      context: canvas.getContext('2d') as DrawableContext,
      host,
      box,
      sheet,
      html: null,
      css: null,
      painted: null,
      seek: null,
      animate: null,
    };
    return this.stage;
  }

  private paintInCanvas(
    html: string,
    css: string,
    width: number,
    height: number,
    resolution: number,
  ): CanvasImageSource {
    const stage = this.getStage();
    const { canvas, context, host, box, sheet } = stage;
    const animate = this.animateFunction();
    const pixelWidth = Math.ceil(width * resolution);
    const pixelHeight = Math.ceil(height * resolution);

    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    host.style.cssText = `width:${width}px;height:${height}px;overflow:hidden;`;
    const fullCss = BOX_CSS + scopeCss(css);
    if (stage.css !== fullCss) {
      sheet.replaceSync(fullCss);
      stage.css = fullCss;
    }
    if (stage.html !== html || stage.animate !== animate) {
      // An empty configuration keeps every element and attribute that is
      // safe: scripts, event handlers and `javascript:` links are always
      // removed.
      (box as unknown as SafeHtmlTarget).setHTML(html, { sanitizer: {} });
      stage.html = html;
      stage.animate = animate;
      stage.seek = animate?.(box) || null;
    }

    // Reading the time only when something moves keeps a still HTML from
    // being painted again on every frame.
    const animations = box.getAnimations({ subtree: true });
    const moving = animations.length > 0 || stage.seek !== null;
    const time = moving ? this.time() : 0;
    if (moving) {
      seekAnimations(animations, time);
      stage.seek?.(time);
    }

    const painted = `${pixelWidth}x${pixelHeight}@${time}\n${fullCss}\n${html}`;
    if (stage.painted === painted) return canvas;
    stage.painted = painted;

    // Every paint, including later ones such as when a web font arrives, draws
    // the newest look of the HTML.
    canvas.onpaint = () => {
      context.reset();
      context.drawElementImage(host, 0, 0, canvas.width, canvas.height);
    };

    DependencyContext.collectPromise(
      (async () => {
        // Wait for what the HTML loads, so that a frame shows all of it.
        await Promise.all([
          document.fonts.ready,
          ...Array.from(box.querySelectorAll('img'), image =>
            image.decode().catch(() => undefined),
          ),
        ]);
        if (this.stage !== stage) return;
        await new Promise<void>(resolve => {
          const timeout = setTimeout(resolve, PAINT_TIMEOUT);
          canvas.addEventListener(
            'paint',
            () => {
              clearTimeout(timeout);
              resolve();
            },
            { once: true },
          );
          canvas.requestPaint();
        });
      })(),
    );

    return canvas;
  }

  private paintAsImage(
    html: string,
    css: string,
    width: number,
    height: number,
    resolution: number,
  ): CanvasImageSource {
    // An SVG image never runs scripts or loads anything, so the HTML can go in
    // as it is. It has to be XHTML there.
    const parsed = new DOMParser().parseFromString(html, 'text/html');
    const serializer = new XMLSerializer();
    const body = Array.from(parsed.body.childNodes, node =>
      serializer.serializeToString(node),
    ).join('');
    const style = serializer.serializeToString(
      Object.assign(document.createElement('style'), {
        // An SVG image plays its animations by the clock, so they stay at
        // their start to keep every frame the same.
        textContent: BOX_CSS + FROZEN_CSS + scopeCss(css),
      }),
    );
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width * resolution}"` +
      ` height="${height * resolution}" viewBox="0 0 ${width} ${height}">` +
      `<foreignObject width="${width}" height="${height}">` +
      `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px;">` +
      `<div class="${BOX_CLASS}">` +
      `${style}${body}</div></div></foreignObject></svg>`;

    if (this.image?.svg === svg) return this.image.image;
    const image = new Image();
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    this.image = { svg, image };
    DependencyContext.collectPromise(
      new Promise<void>(resolve => {
        image.addEventListener('load', () => resolve());
        image.addEventListener('error', () => resolve());
      }),
    );
    return image;
  }

  protected override collectAsyncResources() {
    super.collectAsyncResources();
    this.snapshot();
  }

  public override render(context: CanvasRenderingContext2D) {
    if (this.absoluteOpacity() <= 0) this.release();
    super.render(context);
  }

  protected override draw(context: CanvasRenderingContext2D) {
    this.drawShape(context);
    const snapshot = this.snapshot();
    const ready =
      !(snapshot instanceof HTMLImageElement) ||
      (snapshot.complete && snapshot.naturalWidth > 0);
    if (snapshot && ready) {
      context.save();
      context.clip(this.getPath());
      drawImage(context, snapshot, BBox.fromSizeCentered(this.computedSize()));
      context.restore();
    }

    if (this.clip()) {
      context.clip(this.getPath());
    }

    this.drawChildren(context);
  }
}
