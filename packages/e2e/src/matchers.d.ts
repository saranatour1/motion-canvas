import type { MatchImageSnapshotOptions } from 'jest-image-snapshot';
import 'vite-plus/test';

// Adds the matcher that the tests register with `expect.extend()` to the type
// of Vitest's `expect()`.
declare module 'vite-plus/test' {
  interface Matchers<R extends void | Promise<void> = void | Promise<void>> {
    toMatchImageSnapshot(options?: MatchImageSnapshotOptions): R;
  }
}
