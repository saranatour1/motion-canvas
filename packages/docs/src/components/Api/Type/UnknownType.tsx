import React from 'react';

import Token from '@site/src/components/Api/Code/Token';
import type { JSONOutput } from 'typedoc';

/**
 * A type TypeDoc couldn't break down, such as `keyof` of a DOM type. It only
 * has the type's source text.
 */
export default function UnknownType({
  type,
}: {
  type: JSONOutput.UnknownType;
}) {
  return <Token type="plain">{type.name}</Token>;
}
