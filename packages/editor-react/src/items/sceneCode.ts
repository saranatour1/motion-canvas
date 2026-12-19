export const SCENE_CODE_STARTER = `import { makeScene2D, Rect, Txt } from '@motion-canvas/2d';
import { all, createRef } from '@motion-canvas/core';

export default makeScene2D(function* (view) {
  const box = createRef<Rect>();
  view.add(
    <Rect ref={box} width={320} height={320} radius={32} fill="#f97316">
      <Txt text="Hello" fill="#ffffff" fontSize={64} />
    </Rect>,
  );
  yield* all(box().rotation(90, 1), box().scale(1.4, 1));
  yield* box().scale(1, 0.6);
});
`;
