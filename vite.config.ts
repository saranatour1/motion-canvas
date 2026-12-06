import {defineConfig} from 'vite-plus';

export default defineConfig({
  lint: {
    jsPlugins: [{name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin'}],
    // eslint-disable-next-line @typescript-eslint/naming-convention
    rules: {'vite-plus/prefer-vite-plus-imports': 'error'},
    // ESLint is still the linter CI runs. Type-aware Oxlint uses TypeScript 6+
    // rules and rejects our tsconfigs (`node10` resolution, `baseUrl`), so it
    // stays off until the TypeScript upgrade.
    options: {typeAware: false, typeCheck: false},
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
      'package-lock.json',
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
