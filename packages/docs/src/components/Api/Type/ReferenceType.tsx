import React from 'react';

import Token from '@site/src/components/Api/Code/Token';
import TokenList, { ListType } from '@site/src/components/Api/Code/TokenList';
import Type from '@site/src/components/Api/Type';
import { getUrl, useApiLookup } from '@site/src/contexts/api';
import type { JSONOutput } from 'typedoc';

export default function ReferenceType({
  type,
}: {
  type: JSONOutput.ReferenceType | JSONOutput.Reflection;
}) {
  const lookup = useApiLookup(type.project);
  // TypeDoc 0.24 renamed the `id` of reference types to `target`. Group
  // listings pass reflections here, which still have an `id`.
  const target = 'target' in type ? type.target : undefined;
  const id =
    typeof target === 'number' ? target : 'id' in type ? type.id : undefined;
  const reference = id === undefined ? undefined : lookup?.[id];
  const to =
    ('externalUrl' in type ? type.externalUrl : undefined) ?? getUrl(reference);
  const typeArguments =
    'typeArguments' in type ? type.typeArguments : undefined;

  return (
    <>
      <Token to={to} type={to ? 'class-name' : 'constant'} tooltip>
        {type.name}
      </Token>
      {!!typeArguments?.length && (
        <TokenList type={ListType.Angle}>
          {typeArguments.map((type, index) => (
            <Type key={index} type={type} />
          ))}
        </TokenList>
      )}
    </>
  );
}
