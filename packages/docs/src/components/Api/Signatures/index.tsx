import React, {useMemo, useState} from 'react';

import CodeBlock from '@site/src/components/Api/Code/CodeBlock';
import Container from '@site/src/components/Api/Code/Container';
import Line from '@site/src/components/Api/Code/Line';
import Comment from '@site/src/components/Api/Comment';
import Parameters from '@site/src/components/Api/Parameters';
import SignaturePreview, {
  InlineAnchorsContext,
} from '@site/src/components/Api/Preview/SignaturePreview';
import TypeParameters from '@site/src/components/Api/TypeParameters';
import {ReflectionRef, useApiFinder} from '@site/src/contexts/api';
import type {JSONOutput} from 'typedoc';

export default function Signatures({
  signatures,
  flags,
  source,
}: {
  signatures: ReflectionRef[];
  flags?: JSONOutput.ReflectionFlags;
  source?: JSONOutput.SourceReference;
}) {
  const find = useApiFinder();
  const data = useMemo(
    () => signatures.map(find<JSONOutput.SignatureReflection>),
    [signatures],
  );
  const [signature, setSignature] = useState(data[0]);

  // Overloads share their parameters' anchors, and each anchor belongs to one
  // element. The selected overload carries all of its own, and each other one
  // only those that no overload before it carries.
  const skipAnchors = useMemo(() => {
    const claimed = new Set<string>();
    const skip = new Map<number, ReadonlySet<string>>();
    for (const child of [signature, ...data.filter(c => c !== signature)]) {
      skip.set(child.id, new Set(claimed));
      for (const ref of [
        ...(child.typeParameters ?? []),
        ...(child.parameters ?? []),
      ]) {
        const anchor = find(ref).anchor;
        if (anchor) {
          claimed.add(anchor);
        }
      }
    }
    return skip;
  }, [data, signature]);

  return (
    <>
      <Container>
        {data.map(child => (
          <CodeBlock
            link={source?.url}
            key={child.id}
            highlight={signatures.length > 1 && child.id === signature.id}
            onClick={
              signatures.length > 1 ? () => setSignature(child) : undefined
            }
          >
            <Line>
              <InlineAnchorsContext.Provider value={child.id === signature.id}>
                <SignaturePreview
                  reflection={child}
                  flags={flags}
                  skipAnchors={skipAnchors.get(child.id)}
                />
              </InlineAnchorsContext.Provider>
            </Line>
          </CodeBlock>
        ))}
      </Container>
      <Comment comment={signature.comment} />
      <TypeParameters parameters={signature.typeParameters}></TypeParameters>
      <Parameters parameters={signature.parameters}></Parameters>
    </>
  );
}
