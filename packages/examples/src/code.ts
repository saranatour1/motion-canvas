import { makeProject } from '@saranatour1/core';
import scene from './scenes/code?scene';

import { parser } from '@lezer/javascript';
import { Code, LezerHighlighter } from '@saranatour1/2d';

Code.defaultHighlighter = new LezerHighlighter(parser);

export default makeProject({
  scenes: [scene],
});
