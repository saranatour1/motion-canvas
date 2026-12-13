import { makeScene2D } from '@saranatour1/2d';
import { useScene, waitFor } from '@saranatour1/core';

// An empty scene. It keeps the name of the template scene the editor used to
// open, so items saved for that scene still show here. Its length comes from
// the editor's "Scene length" field, and is five seconds until that is set.
export default makeScene2D(function* () {
  yield* waitFor(useScene().variables.get('sceneLength', 5)());
});
