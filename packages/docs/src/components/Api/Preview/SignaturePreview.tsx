import React, { createContext, useContext } from 'react';

import Token from '@site/src/components/Api/Code/Token';
import TokenList, { ListType } from '@site/src/components/Api/Code/TokenList';
import FlagsPreview from '@site/src/components/Api/Preview/FlagsPreview';
import ParameterPreview from '@site/src/components/Api/Preview/ParameterPreview';
import TypeParameterPreview from '@site/src/components/Api/Preview/TypeParameterPreview';
import { ReflectionKind } from '@site/src/components/Api/ReflectionKind';
import Type from '@site/src/components/Api/Type';
import { ReflectionRef, useApiFinder } from '@site/src/contexts/api';
import type { JSONOutput } from 'typedoc';

export const InlineAnchorsContext = createContext(true);

export default function SignaturePreview({
  reflection,
  flags,
  skipAnchors,
}: {
  reflection: JSONOutput.SignatureReflection;
  flags?: JSONOutput.ReflectionFlags;
  skipAnchors?: ReadonlySet<string>;
}) {
  const find = useApiFinder();
  const isArrow = reflection.name === '__type';
  const inline = !useContext(InlineAnchorsContext) && isArrow;
  const anchorProps = (ref: ReflectionRef) => {
    const anchor = find(ref).anchor;
    return {
      withAnchor: !inline && !(anchor && skipAnchors?.has(anchor)),
      linked: !inline,
    };
  };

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
              {...anchorProps(type)}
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
              {...anchorProps(parameter)}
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
