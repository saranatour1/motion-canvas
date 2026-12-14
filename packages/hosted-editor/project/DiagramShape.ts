import { BBox } from '@saranatour1/core';
import { Rect, type RectProps, Txt } from '@saranatour1/2d';

/** The outlines a diagram shape can have. */
export type Figure = 'rectangle' | 'ellipse' | 'diamond';

export interface DiagramShapeProps extends RectProps {
  /** The text in the middle of the shape. */
  label?: string;
  /** The color of the text. */
  labelFill?: string;
  figure?: Figure;
}

/**
 * A box, an ellipse or a diamond with text in its middle: the block a
 * diagram is made of. Its font size, font and weight are set on the shape
 * and passed on to its text.
 *
 * @remarks
 * The editor sets props by calling a method of the same name, so the label,
 * its color and the figure are methods here rather than signals: a change to
 * them is drawn on the next frame, as the editor redraws after every change.
 */
export class DiagramShape extends Rect {
  private readonly text: Txt;
  private outline: Figure;

  public constructor({
    label,
    labelFill,
    figure,
    ...props
  }: DiagramShapeProps) {
    const text = new Txt({
      text: label ?? '',
      fill: labelFill ?? '#ffffff',
      textAlign: 'center',
    });
    super({ ...props, children: [text] });
    // The text takes the shape's font, which the editor sets on the shape.
    text.fontFamily(() => this.fontFamily());
    text.fontSize(() => this.fontSize());
    text.fontWeight(() => this.fontWeight());
    this.text = text;
    this.outline = figure ?? 'rectangle';
  }

  public label(value?: string) {
    if (value === undefined) return this.text.text();
    this.text.text(value);
    return this;
  }

  public labelFill(value?: string) {
    if (value === undefined) return this.text.fill();
    this.text.fill(value);
    return this;
  }

  public figure(value?: Figure) {
    if (value === undefined) return this.outline;
    this.outline = value;
    return this;
  }

  protected override getPath(): Path2D {
    if (this.outline === 'rectangle') return super.getPath();
    const box = BBox.fromSizeCentered(this.size());
    const path = new Path2D();
    if (this.outline === 'ellipse') {
      path.ellipse(0, 0, box.width / 2, box.height / 2, 0, 0, Math.PI * 2);
    } else {
      path.moveTo(0, box.top);
      path.lineTo(box.right, 0);
      path.lineTo(0, box.bottom);
      path.lineTo(box.left, 0);
      path.closePath();
    }
    return path;
  }
}
