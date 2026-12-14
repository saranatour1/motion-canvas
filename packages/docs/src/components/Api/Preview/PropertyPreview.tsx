import React from 'react';

import ParameterPreview from '@site/src/components/Api/Preview/ParameterPreview';
import type { JSONOutput } from 'typedoc';

export default function PropertyPreview({
  reflection,
  withAnchor = true,
}: {
  reflection: JSONOutput.DeclarationReflection;
  withAnchor?: boolean;
}) {
  return <ParameterPreview reflection={reflection} withAnchor={withAnchor} />;
}
