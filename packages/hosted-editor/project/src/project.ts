import { makeProject } from '@saranatour1/core';

import example from './scenes/example?scene';

// The project the hosted editor opens. Its scene starts empty, so everything
// on the canvas is an item added in the editor, which can be removed there.
export default makeProject({
  experimentalFeatures: true,
  scenes: [example],
});
