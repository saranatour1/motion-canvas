import Fiddle, { FiddleProps } from '@site/src/components/Fiddle/index';
import { Props } from '@theme/MDXComponents/Pre';
import React, { isValidElement } from 'react';

interface CodeProps {
  className?: string;
  metastring?: string;
  // The code in the block.
  children: string;
}

/**
 * Read the `editor`, `mode` and `ratio` options from a code block's meta
 * string, such as `editor mode=preview ratio=2`. MDX 1 used to turn them into
 * props by itself.
 */
function parseMeta(metastring = '') {
  const meta: Record<string, string | true> = {};
  for (const [, key, value] of metastring.matchAll(/(\w+)(?:=(\S+))?/g)) {
    meta[key] = value ?? true;
  }
  return meta;
}

export default function FiddleCodeBlock(props: Props) {
  if (isValidElement<CodeProps>(props.children)) {
    const { className, metastring, children } = props.children.props;
    const meta = parseMeta(metastring);
    if (meta.editor) {
      return (
        <Fiddle
          className={className}
          mode={
            typeof meta.mode === 'string'
              ? (meta.mode as FiddleProps['mode'])
              : undefined
          }
          ratio={typeof meta.ratio === 'string' ? meta.ratio : undefined}
        >
          {children}
        </Fiddle>
      );
    }
  }

  // Fenced code blocks render the `code` MDX component, which picks between
  // an inline code element and a code block.
  return <>{props.children}</>;
}
