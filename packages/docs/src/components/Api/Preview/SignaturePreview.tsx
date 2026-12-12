import React, {createContext, useContext} from 'react';

import Token from '@site/src/components/Api/Code/Token';
import TokenList, {ListType} from '@site/src/components/Api/Code/TokenList';
import FlagsPreview from '@site/src/components/Api/Preview/FlagsPreview';
import ParameterPreview from '@site/src/components/Api/Preview/ParameterPreview';
import TypeParameterPreview from '@site/src/components/Api/Preview/TypeParameterPreview';
import {ReflectionKind} from '@site/src/components/Api/ReflectionKind';
import Type from '@site/src/components/Api/Type';
import {useApiFinder} from '@site/src/contexts/api';
import type {JSONOutput} from 'typedoc';

/**
 * Whether the inline function types in a signature carry their parameters'
 * anchors. Overloads repeat the same inline types with the same anchors, so
 * only the selected overload does.
 */
export const InlineAnchorsContext = createContext(true);

export default function SignaturePreview({
  reflection,
  flags,
  skipAnchors,
}: {
  reflection: JSONOutput.SignatureReflection;
  flags?: JSONOutput.ReflectionFlags;
  /**
   * Anchors of parameters that another overload already carries. Overloads
   * share their parameters' anchors, and each anchor belongs to one element.
   */
  skipAnchors?: ReadonlySet<string>;
}) {
  const find = useApiFinder();
  const isArrow = reflection.name === '__type';
  // Without the anchor, a link to it would lead nowhere, so leave both out.
  const inline = !useContext(InlineAnchorsContext) && isArrow;

  return (
    <>
      <FlagsPreview
        flags={flags ?? reflection.flags}
        explicitAccessModifier={!isArrow}
      />
      {reflection.kind === ReflectionKind.GetSignature && (
        <Token type="keyword">get </Token>
      )}
      {reflection.kind === ReflectionKind.SetSignature && (
        <Token type="keyword">set </Token>
      )}
      {reflection.overwrites && (
        <>
          <Token to={reflection.overwrites.externalUrl} type="keyword">
            override
          </Token>{' '}
        </>
      )}
      {reflection.kind === ReflectionKind.ConstructorSignature ? (
        <>
          <Token to={'#'} type="keyword">
            new
          </Token>{' '}
          <Token type="plain">
            {(reflection.type as JSONOutput.ReferenceType).name}
          </Token>
        </>
      ) : isArrow ? (
        ''
      ) : (
        <Token type="function">{reflection.name}</Token>
      )}
      {!!reflection.typeParameters?.length && (
        <TokenList type={ListType.Angle}>
          {reflection.typeParameters.map(type => (
            <TypeParameterPreview
              key={type.id}
              reflection={find(type)}
              withAnchor={!inline && !skipAnchors?.has(find(type).anchor ?? '')}
              linked={!inline}
            />
          ))}
        </TokenList>
      )}
      {reflection.parameters?.length ? (
        <TokenList type={ListType.Parentheses}>
          {reflection.parameters.map(parameter => (
            <ParameterPreview
              key={parameter.id}
              reflection={find(parameter)}
              withAnchor={
                !inline && !skipAnchors?.has(find(parameter).anchor ?? '')
              }
              linked={!inline}
            />
          ))}
        </TokenList>
      ) : (
        '()'
      )}
      {reflection.type && (
        <>
          {isArrow ? ' => ' : ': '}
          <Type type={reflection.type} />
        </>
      )}
    </>
  );
}
