// @babel/standalone ships no types. This covers the part of its API that the
// fiddle transformer uses.
declare module '@babel/standalone' {
  interface Node {
    type: string;
    start: number;
    end: number;
  }

  interface Identifier extends Node {
    name: string;
  }

  interface ImportDeclaration extends Node {
    source: { value: string };
  }

  interface NodePath<T extends Node = Node> {
    node: T;
    scope: { hasBinding(name: string): boolean };
  }

  type Plugin = (babel: {
    types: { isIdentifier(node: Node): node is Identifier };
  }) => {
    visitor: {
      ImportDeclaration?(path: NodePath<ImportDeclaration>): void;
      ReferencedIdentifier?(path: NodePath): void;
    };
  };

  export function transform(
    code: string,
    options: {
      filename: string;
      presets: (string | [string, Record<string, unknown>])[];
      plugins: Plugin[];
    },
  ): { code: string };
}
