import type { CodeSceneSpot, CodeTransition } from './sceneRunner';

const DIRECTIONS = ['Left', 'Right', 'Top', 'Bottom'] as const;

export const TRANSITION_SECONDS = 0.6;

export const transitionOptions = [
  { value: '', label: 'Cut' },
  { value: 'fade', label: 'Fade' },
  ...DIRECTIONS.map(direction => ({
    value: `slide:${direction}`,
    label: `Slide from ${direction.toLowerCase()}`,
  })),
];

export function transitionChoice(transition: CodeTransition | null) {
  if (!transition) return '';
  if (transition.name === 'fadeTransition') return 'fade';
  if (transition.name === 'slideTransition') {
    return `slide:${transition.direction ?? 'Top'}`;
  }
  return 'code';
}

export function transitionSeconds(transition: CodeTransition | null) {
  return transition ? (transition.seconds ?? TRANSITION_SECONDS) : 0;
}

function withImports(source: string, names: string[]) {
  const found = source.match(
    /import\s*\{([^}]*)\}\s*from\s*(['"])@(motion-canvas|saranatour1)\/core\2;?/,
  );
  if (!found || found.index === undefined) {
    return `import { ${names.join(', ')} } from '@motion-canvas/core';\n${source}`;
  }
  const imported = found[1]
    .split(',')
    .map(name => name.trim())
    .filter(Boolean);
  const missing = names.filter(name => !imported.includes(name));
  if (missing.length === 0) return source;
  const [whole, , quote, scope] = found;
  const line = `import { ${[...imported, ...missing].join(', ')} } from ${quote}@${scope}/core${quote};`;
  return (
    source.slice(0, found.index) +
    line +
    source.slice(found.index + whole.length)
  );
}

export function withTransition(
  source: string,
  scene: CodeSceneSpot,
  choice: string,
  seconds: number,
) {
  const [kind, direction] = choice.split(':');
  const time = Math.round(seconds * 100) / 100;
  const text =
    kind === 'fade'
      ? `yield* fadeTransition(${time});`
      : kind === 'slide'
        ? `yield* slideTransition(Direction.${direction}, ${time});`
        : '';
  const { transition, transitionAt } = scene;
  let next = source;
  if (transition) {
    if (text) {
      next =
        source.slice(0, transition.start) + text + source.slice(transition.end);
    } else {
      const lineStart = source.lastIndexOf('\n', transition.start - 1);
      next = source.slice(0, lineStart) + source.slice(transition.end);
    }
  } else if (text && transitionAt !== null) {
    const lineStart = source.lastIndexOf('\n', transitionAt - 1) + 1;
    const before = source.slice(lineStart, transitionAt);
    const indent = /^[ \t]*$/.test(before) ? before : '';
    const closing = source[transitionAt] === '}';
    next = `${source.slice(0, lineStart)}${indent}${closing ? '  ' : ''}${text}\n${source.slice(lineStart)}`;
  }
  if (!text) return next;
  return withImports(
    next,
    kind === 'fade' ? ['fadeTransition'] : ['slideTransition', 'Direction'],
  );
}
