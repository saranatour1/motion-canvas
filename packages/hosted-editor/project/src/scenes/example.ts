import {makeScene2D} from '@saranatour1/2d';
import {waitFor} from '@saranatour1/core';

// An empty scene, five seconds long. It keeps the name of the template scene
// the editor used to open, so items saved for that scene still show here.
export default makeScene2D(function* () {
  yield* waitFor(5);
});
