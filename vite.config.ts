import {defineConfig} from 'vite-plus';

export default defineConfig({
  lint: {
    env: {browser: true, es2021: true},
    jsPlugins: [
      {name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin'},
      // Oxlint runs the ESLint plugin as is. It reads the tsdoc.json next to
      // each package.
      {name: 'tsdoc', specifier: 'eslint-plugin-tsdoc'},
    ],
    // The rules ESLint ran with `eslint:recommended`,
    // `plugin:@typescript-eslint/recommended` and the project's own rules.
    // Rules the formatter or the TypeScript parser already cover are left out.
    // `naming-convention` has no Oxlint version and needs the typescript-eslint
    // parser, so it's not checked anymore.
    rules: {
      // Project rules
      'vite-plus/prefer-vite-plus-imports': 'error',
      'require-yield': 'off',
      'grouped-accessor-pairs': ['error', 'getBeforeSet'],
      eqeqeq: ['error', 'always', {null: 'ignore'}],
      curly: ['error', 'multi-line'],
      'typescript/explicit-member-accessibility': 'error',
      'typescript/no-explicit-any': 'off',
      'typescript/ban-ts-comment': 'off',
      'typescript/no-non-null-assertion': 'off',
      'typescript/no-namespace': 'off',
      'tsdoc/syntax': 'error',
      'no-unused-vars': [
        'error',
        {
          ignoreRestSiblings: true,
          // ESLint 8 didn't check caught errors by default.
          caughtErrors: 'none',
        },
      ],

      // typescript-eslint recommended
      'typescript/ban-types': 'error',
      'typescript/no-duplicate-enum-values': 'error',
      'typescript/no-extra-non-null-assertion': 'error',
      'typescript/no-misused-new': 'error',
      'typescript/no-non-null-asserted-optional-chain': 'error',
      'typescript/no-this-alias': 'error',
      'typescript/no-unnecessary-type-constraint': 'error',
      'typescript/no-unsafe-declaration-merging': 'error',
      'typescript/no-var-requires': 'error',
      'typescript/prefer-as-const': 'error',
      'typescript/triple-slash-reference': 'error',
      'no-array-constructor': 'error',
      'no-loss-of-precision': 'error',
      'no-var': 'error',
      'prefer-const': 'error',
      'prefer-rest-params': 'error',
      'prefer-spread': 'error',

      // eslint:recommended
      'for-direction': 'error',
      'no-async-promise-executor': 'error',
      'no-case-declarations': 'error',
      'no-class-assign': 'error',
      'no-compare-neg-zero': 'error',
      'no-cond-assign': 'error',
      'no-constant-condition': 'error',
      'no-control-regex': 'error',
      'no-debugger': 'error',
      'no-delete-var': 'error',
      'no-dupe-else-if': 'error',
      'no-duplicate-case': 'error',
      'no-empty': 'error',
      'no-empty-character-class': 'error',
      'no-empty-pattern': 'error',
      'no-ex-assign': 'error',
      'no-extra-boolean-cast': 'error',
      'no-fallthrough': 'error',
      'no-global-assign': 'error',
      'no-inner-declarations': 'error',
      'no-invalid-regexp': 'error',
      'no-irregular-whitespace': 'error',
      'no-misleading-character-class': 'error',
      'no-nonoctal-decimal-escape': 'error',
      'no-prototype-builtins': 'error',
      'no-regex-spaces': 'error',
      'no-self-assign': 'error',
      'no-shadow-restricted-names': 'error',
      'no-sparse-arrays': 'error',
      'no-unexpected-multiline': 'error',
      'no-unsafe-finally': 'error',
      'no-unsafe-optional-chaining': 'error',
      'no-unused-labels': 'error',
      'no-useless-backreference': 'error',
      'no-useless-catch': 'error',
      'no-useless-escape': 'error',
      'no-with': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
    },
    // Only TypeScript is linted. The project templates are linted as part of
    // the projects they create.
    ignorePatterns: [
      '**/*.js',
      '**/*.d.ts',
      'packages/template',
      'packages/create/template-*',
    ],
    // Type-aware Oxlint uses TypeScript 6+ rules and rejects our tsconfigs
    // (`node10` resolution, `baseUrl`), so it stays off until the TypeScript
    // upgrade.
    options: {typeAware: false, typeCheck: false},
  },
  // `vp staged` runs these on the staged files before each commit.
  staged: {
    '*': 'vp check --fix',
  },
  fmt: {
    bracketSpacing: false,
    singleQuote: true,
    printWidth: 80,
    trailingComma: 'all',
    arrowParens: 'avoid',
    proseWrap: 'always',
    sortPackageJson: false,
    ignorePatterns: [
      '.git',
      '.docusaurus',
      '.github',
      'node_modules',
      'pnpm-lock.yaml',
      'CHANGELOG.md',
      '/packages/*/dist',
      '/packages/*/editor',
      '/packages/*/lib',
      '/packages/*/static',
      '/packages/*/build',
      '/packages/docs/src/generated',
    ],
  },
});
