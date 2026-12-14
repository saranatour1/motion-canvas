const fs = require('fs');
const path = require('path');
const ts = require('typescript');
const marked = require('../common/marked');

const SCRIPT = /\.[cm]?tsx?$/;
const MARKDOWN_COMMENT = '// language=markdown';

/**
 * Renders Markdown to HTML at build time. Works with Vite and with `vp pack`.
 *
 * - In TypeScript files, `import name from './file.md'` is replaced with a
 *   string constant holding the rendered file, so no module is emitted for it.
 * - A string or template literal preceded by a `// language=markdown` comment
 *   is replaced with its rendered HTML.
 * - Any other `.md` import becomes a module that exports the rendered HTML.
 */
module.exports = () => ({
  name: 'markdown-literals',
  enforce: 'pre',
  transform(code, id) {
    const file = id.split('?')[0];
    if (file.endsWith('.md')) {
      return `export default ${JSON.stringify(marked.parse(code))};`;
    }
    if (
      SCRIPT.test(file) &&
      (code.includes(MARKDOWN_COMMENT) || /\.md['"]/.test(code))
    ) {
      return inlineMarkdown(code, file);
    }
  },
});

function inlineMarkdown(code, file) {
  const source = ts.createSourceFile(
    file,
    code,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const edits = [];

  const visit = node => {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text.endsWith('.md') &&
      node.importClause?.name &&
      !node.importClause.namedBindings &&
      !node.importClause.isTypeOnly
    ) {
      const html = marked.parse(
        fs.readFileSync(
          path.resolve(path.dirname(file), node.moduleSpecifier.text),
          'utf-8',
        ),
      );
      edits.push({
        start: node.getStart(),
        end: node.getEnd(),
        text: `const ${node.importClause.name.text} = ${JSON.stringify(html)};`,
      });
      return;
    }

    if (
      (ts.isNoSubstitutionTemplateLiteral(node) || ts.isStringLiteral(node)) &&
      node.getFullText().trim().startsWith(MARKDOWN_COMMENT)
    ) {
      const start = node.getStart();
      const end = node.getEnd();
      // Keep the line count, so later lines still match the source map.
      const lines = code.slice(start, end).split('\n').length - 1;
      edits.push({
        start,
        end,
        text: JSON.stringify(marked.parse(node.text)) + '\n'.repeat(lines),
      });
      return;
    }

    ts.forEachChild(node, visit);
  };
  visit(source);

  if (edits.length === 0) {
    return;
  }

  let result = code;
  for (const { start, end, text } of edits.sort((a, b) => b.start - a.start)) {
    result = result.slice(0, start) + text + result.slice(end);
  }
  return { code: result, map: null };
}
