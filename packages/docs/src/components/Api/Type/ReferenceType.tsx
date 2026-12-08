import React from 'react';

import Token from '@site/src/components/Api/Code/Token';
import TokenList, {ListType} from '@site/src/components/Api/Code/TokenList';
import Type from '@site/src/components/Api/Type';
import {getUrl, useApiLookup} from '@site/src/contexts/api';
import type {JSONOutput} from 'typedoc';

export default function ReferenceType({
  type,
}: {
  type: JSONOutput.ReferenceType;
}) {
  const lookup = useApiLookup(type.project);
  // TypeDoc 0.24 renamed the `id` of reference types to `target`. Group
  // listings pass reflections here, which still have an `id`.
  const id =
    typeof type.target === 'number'
      ? type.target
      : (type as unknown as JSONOutput.Reflection).id;
  const reference = id === undefined ? undefined : lookup?.[id];
  const to = type.externalUrl ?? getUrl(reference);

  return (
    <>
      <Token to={to} type={to ? 'class-name' : 'constant'} tooltip>
        {type.name}
      </Token>
      {!!type.typeArguments?.length && (
        <TokenList type={ListType.Angle}>
          {type.typeArguments.map((type, index) => (
            <Type key={index} type={type} />
          ))}
        </TokenList>
      )}
    </>
  );
}
