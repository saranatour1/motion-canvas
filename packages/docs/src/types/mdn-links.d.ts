// mdn-links ships no types. typedoc.js uses this function.
declare module 'mdn-links' {
  /**
   * Returns the URL of the MDN page about a global, or an empty string if
   * there's none.
   */
  export function getLink(global: string, property?: string): string;
}
