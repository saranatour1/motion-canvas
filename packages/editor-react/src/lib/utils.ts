/**
 * Joins class names, skipping empty values.
 *
 * @remarks
 * coss ui uses `clsx` and `tailwind-merge` here. This version only joins, so a
 * class passed in `className` does not replace a conflicting default class:
 * add a variant instead of overriding one. Anything that isn't a non-empty
 * string is skipped, including Base UI's function class names, as `clsx`
 * does.
 */
export function cn(...inputs: unknown[]): string {
  return inputs
    .filter((input): input is string => typeof input === 'string' && !!input)
    .join(' ');
}

type VariantConfig = Record<string, Record<string, string>>;

export type VariantProps<T> = T extends (
  props: infer P extends Record<string, unknown>,
) => string
  ? Omit<P, 'className'>
  : never;

/**
 * Builds a class name from a base and named variants, like
 * `class-variance-authority`'s `cva` without compound variants.
 */
export function cva<V extends VariantConfig>(
  base: string,
  config: { variants: V; defaultVariants: { [K in keyof V]: keyof V[K] } },
) {
  return (
    props: { [K in keyof V]?: keyof V[K] | null } & { className?: unknown },
  ): string => {
    const classes = [base];
    for (const name of Object.keys(config.variants) as (keyof V)[]) {
      const value = props[name] ?? config.defaultVariants[name];
      classes.push(config.variants[name][value as string]);
    }
    return cn(...classes, props.className);
  };
}

/** A time in seconds as m:ss.cc, such as 0:04.25. */
export function timecode(seconds: number) {
  const hundredths = Math.round(seconds * 100);
  const minutes = Math.floor(hundredths / 6000);
  const rest = (hundredths % 6000) / 100;
  return `${minutes}:${rest.toFixed(2).padStart(5, '0')}`;
}

const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;
export const MOD_KEY = /Mac|iPhone|iPad/.test(userAgent) ? 'Cmd' : 'Ctrl';

export const TEXT_FIELDS = 'input, textarea, select, [contenteditable="true"]';

export function isTyping(target: EventTarget | null) {
  return target instanceof Element && target.closest(TEXT_FIELDS) !== null;
}
