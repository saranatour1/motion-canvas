import type {
  CodeAttribute,
  CodeElement,
  CodeSceneSpot,
  CodeTransition,
  CodeTween,
  CodeValue,
} from '@motion-canvas/editor-react';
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

function argumentOf(
  file: ts.SourceFile,
  name: string,
  expression: ts.Expression | undefined,
): CodeAttribute | null {
  if (!expression) return null;
  return {
    name,
    start: expression.getStart(file),
    end: expression.end,
    value: literal(expression),
  };
}

function holderOf(node: Opening) {
  const element = ts.isJsxOpeningElement(node) ? node.parent : node;
  let holder: ts.Node = element.parent;
  while (ts.isParenthesizedExpression(holder)) holder = holder.parent;
  return ts.isVariableDeclaration(holder) && ts.isIdentifier(holder.name)
    ? holder.name.text
    : null;
}

function refOf(node: Opening, file: ts.SourceFile) {
  const ref = node.attributes.properties.find(
    (attribute): attribute is ts.JsxAttribute =>
      ts.isJsxAttribute(attribute) && attribute.name.getText(file) === 'ref',
  )?.initializer;
  return ref && ts.isJsxExpression(ref) && ref.expression
    ? ts.isIdentifier(ref.expression)
      ? ref.expression.text
      : null
    : null;
}

interface Target {
  owner: string;
  name: string;
}

function targetOf(call: ts.CallExpression): Target | null {
  const names: string[] = [];
  let callee: ts.Expression = call.expression;
  while (ts.isPropertyAccessExpression(callee)) {
    names.unshift(callee.name.text);
    callee = callee.expression;
  }
  if (names.length === 1 && names[0] === 'to' && ts.isCallExpression(callee)) {
    return targetOf(callee);
  }
  if (names.length === 0) return null;
  if (ts.isIdentifier(callee)) {
    return { owner: callee.text, name: names.join('.') };
  }
  if (
    ts.isCallExpression(callee) &&
    callee.arguments.length === 0 &&
    ts.isIdentifier(callee.expression)
  ) {
    return { owner: `${callee.expression.text}()`, name: names.join('.') };
  }
  return null;
}

function isCode(expression: ts.Expression) {
  return (
    ts.isJsxElement(expression) ||
    ts.isJsxSelfClosingElement(expression) ||
    ts.isJsxFragment(expression) ||
    ts.isArrowFunction(expression) ||
    ts.isFunctionExpression(expression)
  );
}

function tweensOf(file: ts.SourceFile) {
  const found = new Map<string, CodeTween[]>();
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node) && node.arguments.length > 0) {
      const target = targetOf(node);
      const [value, seconds] = node.arguments;
      const written =
        target && !isCode(value) && argumentOf(file, target.name, value);
      if (target && written) {
        const list = found.get(target.owner) ?? [];
        list.push({
          name: target.name,
          line: lineOf(file, node.getStart(file)),
          value: written,
          seconds: argumentOf(file, 'seconds', seconds),
        });
        found.set(target.owner, list);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

export function elementsOf(source: string): CodeElement[] {
  const file = ts.createSourceFile(
    'scene.tsx',
    source,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const tweens = tweensOf(file);
  const ownTweens = (node: Opening) => {
    const ref = refOf(node, file);
    const holder = holderOf(node);
    return [
      ...(ref ? (tweens.get(`${ref}()`) ?? []) : []),
      ...(holder ? (tweens.get(holder) ?? []) : []),
    ].sort((a, b) => a.value.start - b.value.start);
  };
  return openings(file).map(node => ({
    tag: node.tagName.getText(file),
    line: lineOf(file, node.getStart(file)),
    start: node.getStart(file),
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
    tweens: ownTweens(node),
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
): Record<string, unknown> {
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
  return module.exports;
}

export interface SceneExport {
  key: string;
  index: number | null;
  scene: CodeSceneSpot;
}

const TRANSITIONS = new Set([
  'fadeTransition',
  'slideTransition',
  'zoomInTransition',
  'zoomOutTransition',
]);

function generatorOf(expression: ts.Expression | undefined) {
  if (!expression || !ts.isCallExpression(expression)) return null;
  const [made] = expression.arguments;
  return made &&
    (ts.isFunctionExpression(made) || ts.isArrowFunction(made)) &&
    ts.isBlock(made.body)
    ? made.body
    : null;
}

function firstYield(body: ts.Block) {
  return body.statements.find(
    (statement): statement is ts.ExpressionStatement =>
      ts.isExpressionStatement(statement) &&
      ts.isYieldExpression(statement.expression),
  );
}

function transitionOf(
  file: ts.SourceFile,
  first: ts.ExpressionStatement,
): CodeTransition | null {
  const yielded = first.expression;
  if (!ts.isYieldExpression(yielded) || !yielded.expression) return null;
  const call = yielded.expression;
  if (!ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) {
    return null;
  }
  const name = call.expression.text;
  if (!TRANSITIONS.has(name)) return null;
  const [first_, last] = [call.arguments[0], call.arguments.at(-1)];
  const direction =
    first_ && ts.isPropertyAccessExpression(first_) ? first_.name.text : null;
  return {
    name,
    direction,
    seconds: last && ts.isNumericLiteral(last) ? Number(last.text) : null,
    start: first.getStart(file),
    end: first.end,
  };
}

function isSceneCall(expression: ts.Expression | undefined) {
  if (!expression || !ts.isCallExpression(expression)) return false;
  const callee = expression.expression;
  const name = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : ts.isIdentifier(callee)
      ? callee.text
      : '';
  return name === 'makeScene2D';
}

function isExported(statement: ts.Statement) {
  return (
    ts.canHaveModifiers(statement) &&
    !!ts
      .getModifiers(statement)
      ?.some(modifier => modifier.kind === ts.SyntaxKind.ExportKeyword)
  );
}

export function scenesOf(source: string): SceneExport[] {
  const file = ts.createSourceFile(
    'scene.tsx',
    source,
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TSX,
  );
  const spot = (
    name: string,
    node: ts.Node,
    scene: ts.Expression | undefined,
  ): CodeSceneSpot => {
    const body = generatorOf(scene);
    const first = body && firstYield(body);
    return {
      name,
      line: lineOf(file, node.getStart(file)),
      at: node.getStart(file),
      transitionAt: body ? (first ? first.getStart(file) : body.end - 1) : null,
      transition: first ? transitionOf(file, first) : null,
    };
  };
  const declared = new Map<string, ts.VariableDeclaration>();
  const found: SceneExport[] = [];
  let listed: SceneExport[] | null = null;
  for (const statement of file.statements) {
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (
          !ts.isIdentifier(declaration.name) ||
          !isSceneCall(declaration.initializer)
        ) {
          continue;
        }
        const name = declaration.name.text;
        declared.set(name, declaration);
        if (isExported(statement)) {
          found.push({
            key: name,
            index: null,
            scene: spot(name, statement, declaration.initializer),
          });
        }
      }
    } else if (ts.isExportAssignment(statement)) {
      const { expression } = statement;
      if (ts.isArrayLiteralExpression(expression)) {
        listed = expression.elements.map((element, index) => {
          const name = ts.isIdentifier(element)
            ? element.text
            : `scene${index + 1}`;
          const declaration = declared.get(name);
          return {
            key: 'default',
            index,
            scene: spot(
              name,
              declaration?.parent.parent ?? element,
              declaration?.initializer ?? element,
            ),
          };
        });
      } else if (
        !ts.isIdentifier(expression) ||
        !found.some(({ key }) => key === expression.text)
      ) {
        found.push({
          key: 'default',
          index: null,
          scene: spot(
            ts.isIdentifier(expression) ? expression.text : 'scene',
            statement,
            ts.isIdentifier(expression)
              ? declared.get(expression.text)?.initializer
              : expression,
          ),
        });
      }
    }
  }
  return listed ?? found;
}
