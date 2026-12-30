import convexPlugin from '@convex-dev/eslint-plugin';
import tsParser from '@typescript-eslint/parser';

export default [
  { ignores: ['convex/_generated', 'convex/components/*/_generated'] },
  {
    files: ['convex/**/*.ts'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  ...convexPlugin.configs.recommended,
  {
    files: ['convex/**/*.ts'],
    ignores: ['convex/tests/**'],
    rules: { '@convex-dev/no-collect-in-query': 'error' },
  },
];
