import type { CodeElement, CodeValue } from '@motion-canvas/editor-react';
import ts from 'typescript';

export const GUARD = '__guardLoop';

export class CodeError extends Error {
  public constructor(
    message: string,
    public readonly line?: number,
  ) {
    super(line ? `Line ${line}: ${message}` : message);
  }
}

function lineOf(file: ts.SourceFile, position: number) {
  return file.getLineAndCharacterOfPosition(position).line + 1;
}

function guarded(
  factory: ts.NodeFactory,
  body: ts.Statement,
  line: number,
): ts.Block {
  const check = factory.createExpressionStatement(
    factory.createCallExpression(factory.createIdentifier(GUARD), undefined, [
      factory.createNumericLiteral(line),
    ]),
  );
  return ts.isBlock(body)
    ? factory.updateBlock(body, [check, ...body.statements])
    : factory.createBlock([check, body], true);
}

const guardLoops: ts.TransformerFactory<ts.SourceFile> = context => file => {
  const { factory } = context;
  const original = ts.getOriginalNode(file) as ts.SourceFile;
  const visit = (node: ts.Node): ts.Node => {
    const line = ts.isIterationStatement(node, false)
      ? lineOf(original, ts.getOriginalNode(node).getStart(original))
      : 0;
    const next = ts.visitEachChild(node, visit, context);
    if (ts.isForStatement(next)) {
      return factory.updateForStatement(
        next,
        next.initializer,
        next.condition,
        next.incrementor,
        guarded(factory, next.statement, line),
      );
    }
    if (ts.isForOfStatement(next)) {
      return factory.updateForOfStatement(
        next,
        next.awaitModifier,
        next.initializer,
        next.expression,
        guarded(factory, next.statement, line),
      );
    }
    if (ts.isForInStatement(next)) {
      return factory.updateForInStatement(
        next,
        next.initializer,
        next.expression,
        guarded(factory, next.statement, line),
      );
    }
    if (ts.isWhileStatement(next)) {
      return factory.updateWhileStatement(
        next,
        next.expression,
        guarded(factory, next.statement, line),
      );
    }
    if (ts.isDoStatement(next)) {
      return factory.updateDoStatement(
        next,
        guarded(factory, next.statement, line),
        next.expression,
      );
    }
    return next;
  };
  return ts.visitNode(file, visit) as ts.SourceFile;
};

export const ELEMENT = '__element';

type Opening = ts.JsxOpeningElement | ts.JsxSelfClosingElement;

function openings(file: ts.SourceFile) {
  const found: Opening[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      found.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

function literal(expression: ts.Expression | undefined): CodeValue | null {
  if (!expression) return null;
  if (ts.isNumericLiteral(expression)) return Number(expression.text);
  if (
    ts.isPrefixUnaryExpression(expression) &&
    expression.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(expression.operand)
  ) {
    return -Number(expression.operand.text);
  }
  if (ts.isStringLiteralLike(expression)) return expression.text;
  if (ts.isArrayLiteralExpression(expression)) {
    const values = expression.elements.map(element => literal(element));
    return values.every(value => typeof value === 'number')
      ? (values as number[])
      : null;
  }
  return null;
}

function valueOf(attribute: ts.JsxAttribute): CodeValue | null {
  const { initializer } = attribute;
  if (initializer && ts.isStringLiteral(initializer)) return initializer.text;
  if (initializer && ts.isJsxExpression(initializer)) {
    return literal(initializer.expression);
  }
  return null;
}

export function elementsOf(source: string): CodeElement[] {
  const file = ts.createSourceFile(
    'scene.tsx',
    source,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  return openings(file).map(node => ({
    tag: node.tagName.getText(file),
    line: lineOf(file, node.getStart(file)),
    at: (
      node.attributes.properties.at(-1) ??
      node.typeArguments ??
      node.tagName
    ).end,
    attributes: node.attributes.properties
      .filter(ts.isJsxAttribute)
      .map(attribute => ({
        name: attribute.name.getText(file),
        start: attribute.getStart(file),
        end: attribute.end,
        value: valueOf(attribute),
      })),
  }));
}

const tagElements: ts.TransformerFactory<ts.SourceFile> = context => file => {
  const { factory } = context;
  const order = new Map<ts.Node, number>(
    openings(file).map((node, index) => [node, index]),
  );
  const tagged = (original: Opening, node: Opening) =>
    factory.updateJsxAttributes(node.attributes, [
      ...node.attributes.properties,
      factory.createJsxAttribute(
        factory.createIdentifier(ELEMENT),
        factory.createJsxExpression(
          undefined,
          factory.createNumericLiteral(order.get(original) ?? -1),
        ),
      ),
    ]);
  const visit = (node: ts.Node): ts.Node => {
    const next = ts.visitEachChild(node, visit, context);
    if (ts.isJsxSelfClosingElement(node) && ts.isJsxSelfClosingElement(next)) {
      return factory.updateJsxSelfClosingElement(
        next,
        next.tagName,
        next.typeArguments,
        tagged(node, next),
      );
    }
    if (ts.isJsxOpeningElement(node) && ts.isJsxOpeningElement(next)) {
      return factory.updateJsxOpeningElement(
        next,
        next.tagName,
        next.typeArguments,
        tagged(node, next),
      );
    }
    return next;
  };
  return ts.visitNode(file, visit) as ts.SourceFile;
};

export function compile(source: string): string {
  const output = ts.transpileModule(source, {
    fileName: 'scene.tsx',
    reportDiagnostics: true,
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      jsx: ts.JsxEmit.ReactJSX,
      jsxImportSource: '@saranatour1/2d/lib',
    },
    transformers: { before: [tagElements, guardLoops] },
  });
  const problem = output.diagnostics?.find(
    diagnostic => diagnostic.category === ts.DiagnosticCategory.Error,
  );
  if (problem) {
    throw new CodeError(
      ts.flattenDiagnosticMessageText(problem.messageText, '\n'),
      problem.file && problem.start !== undefined
        ? lineOf(problem.file, problem.start)
        : undefined,
    );
  }
  return output.outputText;
}

export function evaluate(
  code: string,
  modules: Record<string, unknown>,
  guard: (line: number) => void,
): unknown {
  const module = { exports: {} as Record<string, unknown> };
  const require = (name: string) => {
    if (name in modules) return modules[name];
    throw new CodeError(
      `Scene code can import from @motion-canvas/core and @motion-canvas/2d only, not "${name}".`,
    );
  };
  new Function('require', 'exports', 'module', GUARD, code)(
    require,
    module.exports,
    module,
    guard,
  );
  return module.exports.default;
}
