import Token from '@site/src/components/Api/Code/Token';
import FlagsPreview from '@site/src/components/Api/Preview/FlagsPreview';
import Type from '@site/src/components/Api/Type';
import React from 'react';
import type {JSONOutput} from 'typedoc';

export default function ParameterPreview({
  reflection,
  withAnchor = true,
  linked = true,
}: {
  // Properties are shown like parameters.
  reflection: JSONOutput.ParameterReflection | JSONOutput.DeclarationReflection;
  /**
   * Whether the name carries the reflection's anchor as its id. Turn it off
   * where another element already owns the anchor, so it belongs to one
   * element: a property's heading, or the signature preview for the entry in
   * the parameter list.
   */
  withAnchor?: boolean;
  /** Whether the name links to the anchor. */
  linked?: boolean;
}) {
  const name =
    reflection.name === '__namedParameters' ? '{...}' : reflection.name;

  return (
    <>
      <FlagsPreview flags={reflection.flags} />
      {reflection.flags.isRest && '...'}
      <Token
        id={withAnchor ? reflection.anchor : undefined}
        to={linked && reflection.anchor ? `#${reflection.anchor}` : undefined}
        type="plain"
      >
        {name}
      </Token>
      {reflection.flags.isOptional && '?'}
      {': '}
      {reflection.type && <Type type={reflection.type} />}
      {reflection.defaultValue && (
        <>
          {' = '}
          <Token type="plain">{reflection.defaultValue}</Token>
        </>
      )}
    </>
  );
}
