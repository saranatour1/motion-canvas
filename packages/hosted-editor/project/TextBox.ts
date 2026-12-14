import { BBox } from '@saranatour1/core';
import { Txt, type TxtProps } from '@saranatour1/2d';

export interface TextBoxProps extends TxtProps {
  /** The color of the box behind the text, or an empty string for none. */
  background?: string;
  /** The space between the text and the edge of its box. */
  boxPadding?: number;
  /** How round the corners of the box are. */
  boxRadius?: number;
}

/**
 * A text with an optional box behind it, like a highlighter or a label.
 *
 * @remarks
 * The editor sets props by calling a method of the same name, so the box's
 * color, padding and corners are methods here, as on `DiagramShape`. A
 * change to them is drawn on the next frame, as the editor redraws after
 * every change.
 */
export class TextBox extends Txt {
  private boxColor = '';
  private space = 16;
  private corner = 8;

  public constructor({
    background,
    boxPadding,
    boxRadius,
    ...props
  }: TextBoxProps) {
    super(props);
    this.boxColor = background ?? '';
    this.space = boxPadding ?? 16;
    this.corner = boxRadius ?? 8;
  }

  public background(value?: string) {
    if (value === undefined) return this.boxColor;
    this.boxColor = value;
    return this;
  }

  public boxPadding(value?: number) {
    if (value === undefined) return this.space;
    this.space = Math.max(0, value);
    return this;
  }

  public boxRadius(value?: number) {
    if (value === undefined) return this.corner;
    this.corner = Math.max(0, value);
    return this;
  }

  /** The box behind the text, in the node's own space. */
  private box() {
    return BBox.fromSizeCentered(this.computedSize()).expand(this.space);
  }

  protected override draw(context: CanvasRenderingContext2D) {
    if (this.boxColor) {
      const box = this.box();
      context.save();
      context.fillStyle = this.boxColor;
      context.beginPath();
      context.roundRect(
        box.x,
        box.y,
        box.width,
        box.height,
        Math.min(this.corner, box.width / 2, box.height / 2),
      );
      context.fill();
      context.restore();
    }
    super.draw(context);
  }

  protected override getCacheBBox(): BBox {
    const own = super.getCacheBBox();
    return this.boxColor ? own.union(this.box()) : own;
  }
}
