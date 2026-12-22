import { describe, expect, test } from 'vite-plus/test';
import { withTransition } from './codeTransitions';
import type { CodeSceneSpot } from './sceneRunner';

const SOURCE = `import { makeScene2D } from '@motion-canvas/2d';
import { waitFor } from '@motion-canvas/core';

export const intro = makeScene2D(function* (view) {
  view.add(<Circle />);
  yield* waitFor(1);
});
`;

const scene: CodeSceneSpot = {
  name: 'intro',
  line: 4,
  at: SOURCE.indexOf('export const'),
  transitionAt: SOURCE.indexOf('yield* waitFor'),
  transition: null,
};

describe('scene code transitions', () => {
  test('adds a transition and what it imports', () => {
    expect(withTransition(SOURCE, scene, 'slide:Left', 0.8)).toBe(
      `import { makeScene2D } from '@motion-canvas/2d';
import { waitFor, slideTransition, Direction } from '@motion-canvas/core';

export const intro = makeScene2D(function* (view) {
  view.add(<Circle />);
  yield* slideTransition(Direction.Left, 0.8);
  yield* waitFor(1);
});
`,
    );
  });

  test('changes a transition, or takes it out', () => {
    const added = withTransition(SOURCE, scene, 'fade', 0.6);
    const text = 'yield* fadeTransition(0.6);';
    const start = added.indexOf(text);
    const written = {
      ...scene,
      transitionAt: start,
      transition: {
        name: 'fadeTransition',
        direction: null,
        seconds: 0.6,
        start,
        end: start + text.length,
      },
    };
    expect(withTransition(added, written, 'fade', 1.25)).toContain(
      'yield* fadeTransition(1.25);\n  yield* waitFor(1);',
    );
    expect(withTransition(added, written, '', 0)).toBe(
      SOURCE.replace('{ waitFor }', '{ waitFor, fadeTransition }'),
    );
  });

  test('goes at the end of a scene without animations', () => {
    const still = SOURCE.replace('  yield* waitFor(1);\n', '');
    const closing = still.lastIndexOf('}');
    expect(
      withTransition(still, { ...scene, transitionAt: closing }, 'fade', 1),
    ).toContain('view.add(<Circle />);\n  yield* fadeTransition(1);\n});');
  });

  test('imports from core when nothing does yet', () => {
    const bare = SOURCE.replace(
      "import { waitFor } from '@motion-canvas/core';\n",
      '',
    );
    const shifted = {
      ...scene,
      transitionAt: bare.indexOf('yield* waitFor'),
    };
    expect(withTransition(bare, shifted, 'fade', 0.5)).toMatch(
      /^import \{ fadeTransition \} from '@motion-canvas\/core';\n/,
    );
  });
});
