import Token from '@site/src/components/Api/Code/Token';
import FlagsSummary from '@site/src/components/Api/Preview/FlagsPreview';
import Type from '@site/src/components/Api/Type';
import React from 'react';
import type {JSONOutput} from 'typedoc';

export default function TypeParameterPreview({
  reflection,
  withAnchor = true,
  linked = true,
}: {
  reflection: JSONOutput.TypeParameterReflection;
  /**
   * Whether the name carries the reflection's anchor as its id. Turn it off
   * where the preview above already owns the anchor, like the type parameter
   * list does.
   */
  withAnchor?: boolean;
  /** Whether the name links to the anchor. */
  linked?: boolean;
}) {
  return (
    <>
      <FlagsSummary flags={reflection.flags} />
      {reflection.varianceModifier && (
        <Token type="keyword">{reflection.varianceModifier} </Token>
      )}
      <Token
        id={withAnchor ? reflection.anchor : undefined}
        to={linked && reflection.anchor ? `#${reflection.anchor}` : undefined}
        type="class-name"
      >
        {reflection.name}
      </Token>
      {reflection.type && (
        <>
          {' extends '}
          <Type type={reflection.type} />
        </>
      )}
      {reflection.default && (
        <>
          {' = '}
          <Type type={reflection.default} />
        </>
      )}
    </>
  );
}
