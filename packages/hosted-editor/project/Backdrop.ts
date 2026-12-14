import { BBox, Vector2 } from '@saranatour1/core';
import { blur, Img, Rect, type RectProps } from '@saranatour1/2d';

/** How a backdrop is filled. */
export type BackdropLook = 'color' | 'gradient' | 'image';

export interface BackdropProps extends RectProps {
  look?: BackdropLook;
  /** The color, or the first color of the gradient. */
  color?: string;
  /** The second color of the gradient. */
  color2?: string;
  /** Which way the gradient runs, in degrees: 0 is left to right. */
  angle?: number;
  /** The picture, for the image look. */
  src?: string;
  /** How much the picture is blurred, in pixels. */
  blur?: number;
}

/**
 * A background that covers the whole scene, with a color, a gradient or a
 * picture: the wallpaper a screen recording sits on in a product demo.
 *
 * @remarks
 * Like `DiagramShape`, its own props are methods rather than signals, as the
 * editor sets props by calling a method of the same name and redraws after
 * every change. The picture is an `Img` child, so it loads like any image
 * before a frame is drawn.
 */
export class Backdrop extends Rect {
  private kind: BackdropLook;
  private first: string;
  private second: string;
  private degrees: number;
  private blurred: number;
  private picture: Img | null = null;

  public constructor({
    look,
    color,
    color2,
    angle,
    src,
    blur: blurAmount,
    ...props
  }: BackdropProps) {
    super({ clip: true, ...props });
    // Always as big as the scene, wherever it is moved.
    this.size(() => this.view().size());
    this.kind = look ?? 'gradient';
    this.first = color ?? '#c7d2fe';
    this.second = color2 ?? '#fbcfe8';
    this.degrees = angle ?? 135;
    this.blurred = blurAmount ?? 0;
    if (src) this.src(src);
  }

  public look(value?: BackdropLook) {
    if (value === undefined) return this.kind;
    this.kind = value;
    if (this.picture) this.picture.opacity(value === 'image' ? 1 : 0);
    return this;
  }

  public color(value?: string) {
    if (value === undefined) return this.first;
    this.first = value;
    return this;
  }

  public color2(value?: string) {
    if (value === undefined) return this.second;
    this.second = value;
    return this;
  }

  public angle(value?: number) {
    if (value === undefined) return this.degrees;
    this.degrees = value;
    return this;
  }

  public blur(value?: number) {
    if (value === undefined) return this.blurred;
    this.blurred = Math.max(0, value);
    this.picture?.filters(this.blurred > 0 ? [blur(this.blurred)] : []);
    return this;
  }

  public src(value?: string) {
    if (value === undefined) return this.picture?.src() ?? '';
    if (!value) {
      this.picture?.remove();
      this.picture?.dispose();
      this.picture = null;
      return this;
    }
    if (!this.picture) {
      const picture = new Img({ src: value });
      // Covers the backdrop like a CSS `background-size: cover`, a little
      // bigger when blurred so the soft edges stay outside.
      picture.size(() => {
        const natural = picture.naturalSize();
        const size = this.size();
        if (!natural.x || !natural.y) return size;
        const grow =
          1 + (this.blurred * 4) / Math.max(1, Math.min(size.x, size.y));
        const scale = Math.max(size.x / natural.x, size.y / natural.y) * grow;
        return new Vector2(natural.x * scale, natural.y * scale);
      });
      picture.filters(this.blurred > 0 ? [blur(this.blurred)] : []);
      picture.opacity(this.kind === 'image' ? 1 : 0);
      this.picture = picture;
      this.add(picture);
    } else {
      this.picture.src(value);
    }
    return this;
  }

  protected override draw(context: CanvasRenderingContext2D) {
    const box = BBox.fromSizeCentered(this.size());
    if (this.kind === 'gradient') {
      const radians = (this.degrees * Math.PI) / 180;
      const dx = Math.cos(radians);
      const dy = Math.sin(radians);
      // Long enough that the gradient reaches the corners at any angle.
      const half =
        Math.abs((box.width / 2) * dx) + Math.abs((box.height / 2) * dy);
      const gradient = context.createLinearGradient(
        -dx * half,
        -dy * half,
        dx * half,
        dy * half,
      );
      gradient.addColorStop(0, this.first);
      gradient.addColorStop(1, this.second);
      context.fillStyle = gradient;
    } else {
      context.fillStyle = this.first;
    }
    context.fill(this.getPath());

    if (this.clip()) context.clip(this.getPath());
    this.drawChildren(context);
  }
}
