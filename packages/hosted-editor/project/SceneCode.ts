import { Rect, type RectProps } from '@saranatour1/2d';
import { BBox, DependencyContext } from '@saranatour1/core';

export class SceneCode extends Rect {
  private shown: ImageBitmap | null = null;

  public constructor(props: RectProps) {
    super(props);
    this.size(() => this.view().size());
  }

  public picture(value?: ImageBitmap | null) {
    if (value === undefined) return this.shown;
    this.shown = value;
    return this;
  }

  public hold(promise: Promise<unknown>) {
    DependencyContext.collectPromise(promise);
    return this;
  }

  protected override draw(context: CanvasRenderingContext2D) {
    if (this.shown) {
      const box = BBox.fromSizeCentered(this.size());
      context.drawImage(this.shown, box.x, box.y, box.width, box.height);
    }
    this.drawChildren(context);
  }
}
