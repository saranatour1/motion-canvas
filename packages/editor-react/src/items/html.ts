import { toFontFamily } from '../fonts/fontFamily';
import type { ItemValues } from './types';

/**
 * The variables of an HTML item, one `name: value` per line. A line without a
 * colon, or with an empty name, is left out.
 */
export function parseVariables(text: string): [string, string][] {
  const variables: [string, string][] = [];
  for (const line of text.split('\n')) {
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).trim();
    if (!/^[\w-]+$/.test(name)) continue;
    variables.push([name, line.slice(colon + 1).trim()]);
  }
  return variables;
}

const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    char =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  );

/** Puts each variable's value, as text, where the HTML says `{{name}}`. */
export function fillVariables(
  html: string,
  variables: [string, string][],
): string {
  const values = new Map(variables);
  return html.replace(/\{\{\s*([\w-]+)\s*\}\}/g, (match, name: string) =>
    values.has(name) ? escapeHtml(values.get(name)!) : match,
  );
}

/** Keeps a value from closing the rule it is written in. */
const cssValue = (value: unknown) => String(value ?? '').replace(/[;{}]/g, '');

/**
 * The CSS for an HTML item: its fields style the box (`:host`), every
 * variable is also a CSS custom property, and the item's own CSS comes last
 * so it can change anything.
 */
export function htmlItemCss(
  values: ItemValues,
  variables: [string, string][],
): string {
  const declarations = [
    ...variables.map(([name, value]) => `--${name}: ${cssValue(value)}`),
    `padding: ${Number(values.padding ?? 0)}px`,
    `background: ${cssValue(values.background) || 'transparent'}`,
    `border-radius: ${Number(values.radius ?? 0)}px`,
    `border: ${Number(values.borderWidth ?? 0)}px solid ${cssValue(values.borderColor) || 'transparent'}`,
    `color: ${cssValue(values.color)}`,
    `font-family: ${cssValue(toFontFamily(String(values.fontFamily ?? 'system-ui')))}`,
    `font-size: ${Number(values.fontSize ?? 16)}px`,
    `font-weight: ${cssValue(values.fontWeight)}`,
    `line-height: ${Number(values.lineHeight ?? 1.3)}`,
    `text-align: ${cssValue(values.textAlign)}`,
  ];
  return `:host { ${declarations.join('; ')}; }\n${String(values.css ?? '')}`;
}
