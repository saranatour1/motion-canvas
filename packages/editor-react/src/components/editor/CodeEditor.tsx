import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from '@codemirror/commands';
import {
  HighlightStyle,
  LRLanguage,
  bracketMatching,
  syntaxHighlighting,
} from '@codemirror/language';
import {
  Annotation,
  EditorState,
  StateEffect,
  StateField,
  Transaction,
} from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { parser } from '@lezer/javascript';
import { useEffect, useEffectEvent, useRef } from 'react';
import { cn } from '../../lib/utils';

const typescript = LRLanguage.define({
  name: 'typescript',
  parser: parser.configure({ dialect: 'ts jsx' }),
  languageData: {
    commentTokens: { line: '//', block: { open: '/*', close: '*/' } },
  },
});

const colors = HighlightStyle.define([
  { tag: [tags.keyword, tags.modifier], color: 'light-dark(#a626a4, #c678dd)' },
  {
    tag: [tags.string, tags.special(tags.string)],
    color: 'light-dark(#50a14f, #98c379)',
  },
  { tag: [tags.number, tags.bool], color: 'light-dark(#986801, #d19a66)' },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment],
    color: 'light-dark(#8a8f98, #7f848e)',
    fontStyle: 'italic',
  },
  {
    tag: [tags.typeName, tags.className, tags.tagName],
    color: 'light-dark(#c18401, #e5c07b)',
  },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: 'light-dark(#4078f2, #61afef)',
  },
  { tag: tags.propertyName, color: 'light-dark(#e45649, #e06c75)' },
  { tag: tags.attributeName, color: 'light-dark(#986801, #d19a66)' },
]);

const look = EditorView.theme({
  '&': { height: '100%', fontSize: '12px', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': {
    fontFamily:
      'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
    lineHeight: '1.5',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    border: 'none',
    color: 'var(--muted-foreground)',
  },
  '.cm-content': { caretColor: 'var(--foreground)' },
  '.cm-picked': {
    backgroundColor: 'light-dark(rgb(59 130 246 / 14%), rgb(59 130 246 / 24%))',
    borderRadius: '2px',
  },
  '.cm-cursor': { borderLeftColor: 'var(--foreground)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground': {
    backgroundColor: 'light-dark(#d7e4ff, #3a4660)',
  },
});

const outside = Annotation.define<boolean>();

export interface CodeRange {
  from: number;
  to: number;
}

const mark = Decoration.mark({ class: 'cm-picked' });

const setHighlight = StateEffect.define<CodeRange[]>();

const highlighted = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, transaction) {
    let next = marks.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (!effect.is(setHighlight)) continue;
      const length = transaction.state.doc.length;
      next = Decoration.set(
        effect.value
          .map(({ from, to }) => ({
            from: Math.min(from, length),
            to: Math.min(to, length),
          }))
          .filter(({ from, to }) => to > from)
          .sort((a, b) => a.from - b.from)
          .map(({ from, to }) => mark.range(from, to)),
      );
    }
    return next;
  },
  provide: field => EditorView.decorations.from(field),
});

function changeBetween(before: string, after: string) {
  let start = 0;
  const shortest = Math.min(before.length, after.length);
  while (start < shortest && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < shortest - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end++;
  }
  return {
    from: start,
    to: before.length - end,
    insert: after.slice(start, after.length - end),
  };
}

const revealers = new Set<(at: number) => void>();
let pending: number | null = null;

export function revealInCode(at: number) {
  if (revealers.size === 0) {
    pending = at;
    return;
  }
  for (const reveal of revealers) reveal(at);
}

export function CodeEditor({
  id,
  value,
  onChange,
  label,
  className,
  highlight,
  onCursor,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  label: string;
  className?: string;
  /** Parts of the code to mark, such as the shape picked on the canvas. */
  highlight?: CodeRange[];
  /** Where the cursor is while the editor has focus, or `null` once it leaves. */
  onCursor?: (position: number | null) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useEffectEvent(onChange);
  const moved = useEffectEvent((position: number | null) =>
    onCursor?.(position),
  );
  const initial = useEffectEvent(() => value);

  useEffect(() => {
    if (!host.current) return;
    const editor = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: initial(),
        extensions: [
          lineNumbers(),
          history(),
          drawSelection(),
          bracketMatching(),
          typescript,
          syntaxHighlighting(colors),
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorState.tabSize.of(2),
          EditorView.lineWrapping,
          look,
          highlighted,
          EditorView.focusChangeEffect.of((state, focused) => {
            moved(focused ? state.selection.main.head : null);
            return null;
          }),
          EditorView.contentAttributes.of({
            'aria-label': label,
            ...(id ? { id } : {}),
          }),
          EditorView.updateListener.of(update => {
            if (update.selectionSet && update.view.hasFocus) {
              moved(update.state.selection.main.head);
            }
            if (!update.docChanged) return;
            if (update.transactions.some(step => step.annotation(outside))) {
              return;
            }
            changed(update.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = editor;
    const reveal = (at: number) => {
      const position = Math.min(at, editor.state.doc.length);
      editor.dispatch({
        selection: { anchor: position },
        effects: EditorView.scrollIntoView(position, { y: 'center' }),
      });
      editor.focus();
    };
    revealers.add(reveal);
    if (pending !== null) {
      reveal(pending);
      pending = null;
    }
    return () => {
      revealers.delete(reveal);
      editor.destroy();
      view.current = null;
    };
  }, [id, label]);

  useEffect(() => {
    const editor = view.current;
    if (!editor) return;
    const current = editor.state.doc.toString();
    if (current === value) return;
    editor.dispatch({
      changes: changeBetween(current, value),
      annotations: [outside.of(true), Transaction.addToHistory.of(false)],
    });
  }, [value]);

  const ranges = JSON.stringify(highlight ?? []);
  useEffect(() => {
    view.current?.dispatch({
      effects: setHighlight.of(JSON.parse(ranges) as CodeRange[]),
    });
  }, [ranges]);

  return (
    <div
      className={cn(
        'h-80 min-h-40 w-full resize-y overflow-hidden rounded-lg border border-input bg-background shadow-xs/5 transition-shadow focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/24 dark:bg-input/32',
        className,
      )}
      ref={host}
    />
  );
}
