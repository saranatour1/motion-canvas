import * as generated from '@site/src/generated/markdown';
import React, { ComponentType } from 'react';

const Summaries: Record<string, ComponentType | undefined> = generated;

export default function Summary({ id }: { id?: string }) {
  const Content =
    (id === undefined ? undefined : Summaries[id]) ?? React.Fragment;
  return <Content />;
}
