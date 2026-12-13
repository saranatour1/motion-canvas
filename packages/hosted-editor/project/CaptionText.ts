import { Txt, type TxtProps } from '@saranatour1/2d';

/** A word or a few words of a caption, and whether they are being spoken. */
interface CaptionPart {
  text: string;
  on?: boolean;
}

export interface CaptionTextProps extends TxtProps {
  /** The words showing, as JSON: a list of `{text, on}`. */
  words?: string;
  /** The color of the words being spoken. */
  highlightFill?: string;
}

/**
 * The text of a captions item: the words showing, with the word being spoken
 * in its own color. The other words take the node's fill, outline and font.
 *
 * @remarks
 * The editor sets props by calling a method of the same name, so the words
 * and the highlight color are methods here, as on `DiagramShape`.
 */
export class CaptionText extends Txt {
  private shown = '';
  private accent = '#facc15';

  public constructor({ words, highlightFill, ...props }: CaptionTextProps) {
    super(props);
    if (highlightFill) this.accent = highlightFill;
    if (words) this.words(words);
  }

  public words(value?: string) {
    if (value === undefined) return this.shown;
    if (value !== this.shown) {
      this.shown = value;
      this.build();
    }
    return this;
  }

  public highlightFill(value?: string) {
    if (value === undefined) return this.accent;
    if (value !== this.accent) {
      this.accent = value;
      this.build();
    }
    return this;
  }

  private build() {
    let parts: CaptionPart[] = [];
    try {
      const parsed: unknown = JSON.parse(this.shown || '[]');
      if (Array.isArray(parsed)) {
        parts = parsed.filter(
          (part): part is CaptionPart =>
            !!part && typeof (part as CaptionPart).text === 'string',
        );
      }
    } catch {
      // Words that can't be read show nothing.
    }
    this.removeChildren();
    this.add(
      parts.map(
        (part, index) =>
          new Txt({
            text: index < parts.length - 1 ? `${part.text} ` : part.text,
            fill: part.on ? this.accent : () => this.fill(),
            fontFamily: () => this.fontFamily(),
            fontSize: () => this.fontSize(),
            fontWeight: () => this.fontWeight(),
            stroke: () => this.stroke(),
            lineWidth: () => this.lineWidth(),
            strokeFirst: () => this.strokeFirst(),
          }),
      ),
    );
  }
}
