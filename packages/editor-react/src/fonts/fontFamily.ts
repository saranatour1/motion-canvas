/** CSS generic families, which are written without quotes. */
const GENERIC = new Set([
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
  'math',
  'emoji',
  'fangsong',
]);

/** Fonts that most computers have, offered before any font is added. */
export const COMMON_FONTS = [
  'system-ui, sans-serif',
  'sans-serif',
  'serif',
  'monospace',
  'Arial',
  'Helvetica',
  'Georgia',
  'Times New Roman',
  'Courier New',
  'Verdana',
  'Trebuchet MS',
];

/**
 * Turns a family name into a CSS font family, quoting it when it isn't a
 * generic family. A value that is already a list, like `Inter, sans-serif`,
 * or already quoted, is left as it is.
 */
export function toFontFamily(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '' || trimmed.includes(',')) return trimmed;
  if (/^["']/.test(trimmed) || GENERIC.has(trimmed.toLowerCase())) {
    return trimmed;
  }
  const quoted = trimmed.replace(/["\\]/g, '');
  return `"${quoted}"`;
}

/** A family name from a file name: `Inter-Bold.woff2` gives `Inter-Bold`. */
export function familyFromFileName(fileName: string): string {
  return fileName
    .replace(/\.[^.]+$/, '')
    .replace(/_+/g, ' ')
    .trim();
}
