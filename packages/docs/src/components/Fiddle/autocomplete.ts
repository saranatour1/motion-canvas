import {
  javascriptLanguage,
  localCompletionSource,
} from '@codemirror/lang-javascript';
import { syntaxTree } from '@codemirror/language';
import ExecutionEnvironment from '@docusaurus/ExecutionEnvironment';

// `@codemirror/autocomplete` isn't a dependency of the docs, so the type comes
// from a function that takes it.
type CompletionContext = Parameters<typeof localCompletionSource>[0];

function isConstructor(obj: { prototype?: { constructor: { name: string } } }) {
  return !!obj.prototype && !!obj.prototype.constructor.name;
}

const Options: { label: string; type: string }[] = [];

function loadModule(module: Record<string, unknown>) {
  Object.entries(module).forEach(([name, value]) => {
    Options.push({
      label: name,
      type:
        typeof value === 'function'
          ? isConstructor(value)
            ? 'class'
            : 'function'
          : 'variable',
    });
  });
}

if (ExecutionEnvironment.canUseDOM) {
  import(/* webpackIgnore: true */ '@saranatour1/core')
    .then(loadModule)
    .catch();
  import(/* webpackIgnore: true */ '@saranatour1/2d').then(loadModule).catch();
}

export function autocomplete() {
  return javascriptLanguage.data.of({
    autocomplete: (context: CompletionContext) => {
      const nodeBefore = syntaxTree(context.state).resolveInner(
        context.pos,
        -1,
      );
      if (nodeBefore.name === 'String') return;

      // Always matches, if only an empty string.
      const word = context.matchBefore(/\w*/)!;
      if (word.from === word.to && !context.explicit) return null;
      return {
        from: word.from,
        options: Options,
      };
    },
  });
}
