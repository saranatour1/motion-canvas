// jest-image-snapshot ships no type declarations. This covers the part the
// tests use.
declare module 'jest-image-snapshot' {
  export interface MatchImageSnapshotOptions {
    customSnapshotIdentifier?: string;
    failureThreshold?: number;
    failureThresholdType?: 'pixel' | 'percent';
  }

  export function toMatchImageSnapshot(
    this: unknown,
    received: unknown,
    options?: MatchImageSnapshotOptions,
  ): { pass: boolean; message: () => string };
}
