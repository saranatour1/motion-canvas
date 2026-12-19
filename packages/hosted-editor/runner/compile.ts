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
  const visit = (node: ts.Node): ts.Node => {
    const line = ts.isIterationStatement(node, false)
      ? lineOf(file, node.getStart(file))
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
    transformers: { before: [guardLoops] },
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
