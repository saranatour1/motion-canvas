import type { HighlighterCore, LanguageInput, ThemeInput } from 'shiki/core';

/**
 * Syntax highlighting and highlighted lines for the code block item.
 *
 * @remarks
 * Shiki colors the code. Its languages and themes are loaded on first use, in
 * their own chunks, so the editor doesn't download all of them up front, and
 * the server, which only reads the item types, never bundles Shiki: the loaders
 * are in `codeLoaders.ts`, which the editor gives with {@link setCodeLoaders}.
 *
 * The Code node asks a highlighter for a color at each position. A
 * {@link CodeHighlighter} here gives the colors Shiki found, and has nothing to
 * give until its language and theme have loaded: `pending()` returns the load
 * so that the editor can draw the code plain meanwhile, and again once the
 * load is done.
 */

/** The languages a code block can be colored as, by Shiki's name for each. */
export const codeLanguages: { value: string; label: string }[] = [
  { value: 'text', label: 'Plain text' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'tsx', label: 'TSX' },
  { value: 'javascript', label: 'JavaScript' },
  { value: 'jsx', label: 'JSX' },
  { value: 'python', label: 'Python' },
  { value: 'rust', label: 'Rust' },
  { value: 'go', label: 'Go' },
  { value: 'java', label: 'Java' },
  { value: 'kotlin', label: 'Kotlin' },
  { value: 'swift', label: 'Swift' },
  { value: 'c', label: 'C' },
  { value: 'cpp', label: 'C++' },
  { value: 'csharp', label: 'C#' },
  { value: 'php', label: 'PHP' },
  { value: 'ruby', label: 'Ruby' },
  { value: 'html', label: 'HTML' },
  { value: 'css', label: 'CSS' },
  { value: 'json', label: 'JSON' },
  { value: 'yaml', label: 'YAML' },
  { value: 'sql', label: 'SQL' },
  { value: 'shellscript', label: 'Shell' },
  { value: 'markdown', label: 'Markdown' },
];

/** The color themes a code block can use, by Shiki's name for each. */
export const codeThemes: { value: string; label: string }[] = [
  { value: 'github-dark', label: 'GitHub Dark' },
  { value: 'github-light', label: 'GitHub Light' },
  { value: 'one-dark-pro', label: 'One Dark Pro' },
  { value: 'dracula', label: 'Dracula' },
  { value: 'nord', label: 'Nord' },
  { value: 'monokai', label: 'Monokai' },
  { value: 'tokyo-night', label: 'Tokyo Night' },
  { value: 'catppuccin-mocha', label: 'Catppuccin Mocha' },
  { value: 'vitesse-dark', label: 'Vitesse Dark' },
  { value: 'vitesse-light', label: 'Vitesse Light' },
];

/** How Shiki and its languages and themes are loaded. */
export interface CodeLoaders {
  core(): Promise<HighlighterCore>;
  language(name: string): Promise<LanguageInput>;
  theme(name: string): Promise<ThemeInput>;
}

let loaders: CodeLoaders | null = null;

/**
 * Gives the loaders, which the editor does when it starts drawing items. They
 * live apart from the item types, so that the server, which reads the item
 * types, doesn't bundle Shiki.
 */
export function setCodeLoaders(value: CodeLoaders) {
  loaders = value;
}

/** Whether a code block in this language gets colors from Shiki. */
export function isHighlighted(language: unknown): boolean {
  return (
    language !== 'text' &&
    codeLanguages.some(option => option.value === language)
  );
}

/** One colored run of the code, by its offsets in the code. */
interface Run {
  start: number;
  end: number;
  color: string | null;
}

/** What the Code node keeps for one version of the code. */
type Runs = Run[];

/**
 * A highlighter the Code node can use, for one language and theme.
 *
 * @remarks
 * It has the shape of the 2D library's `CodeHighlighter`, which the editor
 * can't import: nodes come from the project's own copy of that library.
 */
class CodeHighlighter {
  private shiki: HighlighterCore | null = null;
  private loading: Promise<void> | null = null;
  private failed = false;

  public constructor(
    public readonly language: string,
    public readonly theme: string,
  ) {}

  /** The load still running, or `null` once there's nothing to wait for. */
  public pending(): Promise<void> | null {
    if (this.shiki || this.failed) return null;
    this.loading ??= this.load();
    return this.loading;
  }

  private async load() {
    try {
      if (!loaders) throw new Error('The code loaders were not given.');
      const shiki = await loaders.core();
      const [language, theme] = await Promise.all([
        loaders.language(this.language),
        loaders.theme(this.theme),
      ]);
      await shiki.loadLanguage(language);
      await shiki.loadTheme(theme);
      this.shiki = shiki;
    } catch (error) {
      this.failed = true;
      console.warn(
        `Could not load the ${this.language} code colors or the ${this.theme} theme.`,
        error,
      );
    }
  }

  /** The theme's own text color, for the parts Shiki leaves uncolored. */
  public foreground(): string | null {
    if (!this.shiki) return null;
    return this.shiki.getTheme(this.theme).fg ?? null;
  }

  // The applied props are compared as JSON, and a highlighter that has
  // loaded since draws differently.
  public toJSON() {
    return `${this.language}:${this.theme}:${this.shiki ? 'ready' : 'loading'}`;
  }

  public initialize(): boolean {
    return this.shiki !== null;
  }

  public prepare(code: string): Runs {
    if (!this.shiki) return [];
    const lines = this.shiki.codeToTokensBase(code, {
      lang: this.language,
      theme: this.theme,
    });
    const runs: Runs = [];
    for (const line of lines) {
      for (const token of line) {
        runs.push({
          start: token.offset,
          end: token.offset + token.content.length,
          color: token.color ?? null,
        });
      }
    }
    return runs;
  }

  public highlight(index: number, runs: Runs) {
    // The runs are in order, so the one at the index is found by halves.
    let low = 0;
    let high = runs.length - 1;
    while (low <= high) {
      const middle = (low + high) >> 1;
      const run = runs[middle];
      if (index < run.start) high = middle - 1;
      else if (index >= run.end) low = middle + 1;
      else return { color: run.color, skipAhead: run.end - index };
    }
    // Between runs, such as at a line break: up to the next run is plain.
    const next = runs[low];
    return { color: null, skipAhead: next ? next.start - index : 0 };
  }

  public tokenize(code: string): string[] {
    return code.match(/\w+|\s+|[^\w\s]/g) ?? [];
  }
}

const highlighters = new Map<string, CodeHighlighter>();

/** The highlighter for a language and theme, the same one each time. */
export function codeHighlighter(
  language: string,
  theme: string,
): CodeHighlighter {
  const known = codeThemes.some(option => option.value === theme)
    ? theme
    : codeThemes[0].value;
  const key = `${language}:${known}`;
  let highlighter = highlighters.get(key);
  if (!highlighter) {
    highlighter = new CodeHighlighter(language, known);
    highlighters.set(key, highlighter);
  }
  return highlighter;
}

/**
 * The lines to highlight, from a list like `2-4, 7` that counts from 1, as
 * the Code node's ranges, which count from 0. An empty list selects it all.
 */
export function highlightedLines(
  list: unknown,
): [[number, number], [number, number]][] {
  const ranges: [[number, number], [number, number]][] = [];
  for (const part of String(list ?? '').split(',')) {
    const match = part.trim().match(/^(\d+)\s*(?:-\s*(\d+))?$/);
    if (!match) continue;
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    const first = Math.max(1, Math.min(from, to));
    const last = Math.max(from, to);
    if (last < 1) continue;
    ranges.push([
      [first - 1, 0],
      [last - 1, Infinity],
    ]);
  }
  if (ranges.length === 0) {
    ranges.push([
      [0, 0],
      [Infinity, Infinity],
    ]);
  }
  return ranges;
}
