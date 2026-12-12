import React from 'react';

import ParameterPreview from '@site/src/components/Api/Preview/ParameterPreview';
import type {JSONOutput} from 'typedoc';

export default function PropertyPreview({
  reflection,
  withAnchor = true,
}: {
  reflection: JSONOutput.DeclarationReflection;
  /** Off when the property's own heading is shown, since it owns the anchor. */
  withAnchor?: boolean;
}) {
  return <ParameterPreview reflection={reflection} withAnchor={withAnchor} />;
}
