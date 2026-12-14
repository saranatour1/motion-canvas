import type { HighlighterCore, LanguageInput, ThemeInput } from 'shiki/core';
import type { CodeLoaders } from './codeHighlight';

/**
 * Where Shiki and the code block's languages and themes are loaded from. Only
 * the editor imports this, so that the server doesn't bundle Shiki.
 */

type Loader<T> = () => Promise<{ default: T }>;

// Each import is spelled out so that the bundler makes a chunk for each one
// listed here, and none for Shiki's other languages and themes.
const languageLoaders: Record<string, Loader<LanguageInput>> = {
  typescript: () => import('shiki/langs/typescript.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  shellscript: () => import('shiki/langs/shellscript.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
};

const themeLoaders: Record<string, Loader<ThemeInput>> = {
  'github-dark': () => import('shiki/themes/github-dark.mjs'),
  'github-light': () => import('shiki/themes/github-light.mjs'),
  'one-dark-pro': () => import('shiki/themes/one-dark-pro.mjs'),
  dracula: () => import('shiki/themes/dracula.mjs'),
  nord: () => import('shiki/themes/nord.mjs'),
  monokai: () => import('shiki/themes/monokai.mjs'),
  'tokyo-night': () => import('shiki/themes/tokyo-night.mjs'),
  'catppuccin-mocha': () => import('shiki/themes/catppuccin-mocha.mjs'),
  'vitesse-dark': () => import('shiki/themes/vitesse-dark.mjs'),
  'vitesse-light': () => import('shiki/themes/vitesse-light.mjs'),
};

let core: Promise<HighlighterCore> | null = null;

/** One Shiki highlighter for every code block, with the JavaScript engine. */
function loadCore(): Promise<HighlighterCore> {
  core ??= Promise.all([
    import('shiki/core'),
    import('shiki/engine/javascript'),
  ]).then(([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
    createHighlighterCore({ engine: createJavaScriptRegexEngine() }),
  );
  return core;
}

/** The loaders for {@link setCodeLoaders}. */
export const codeLoaders: CodeLoaders = {
  core: loadCore,
  language: name => languageLoaders[name]().then(module => module.default),
  theme: name => themeLoaders[name]().then(module => module.default),
};
