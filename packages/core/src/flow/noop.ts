import { decorate } from '../decorators/decorate.js';
import { threadable } from '../decorators/threadable.js';
import { ThreadGenerator } from '../threading/ThreadGenerator.js';

decorate(noop, threadable());
/**
 * Do nothing.
 */
export function* noop(): ThreadGenerator {
  // do nothing
}
