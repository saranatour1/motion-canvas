import { ConvexError } from 'convex/values';
import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { logFailure } from '../lib/log';

describe('logFailure', () => {
  afterEach(() => vi.restoreAllMocks());

  test('writes an unexpected error as one JSON line with its stack', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    logFailure('captions.transcribe', { job: 'j1' }, new Error('Gateway down'));
    const line = JSON.parse(error.mock.calls[0][0] as string);
    expect(line).toMatchObject({
      event: 'captions.transcribe',
      job: 'j1',
      error: 'Gateway down',
      name: 'Error',
    });
    expect(line.stack).toContain('Gateway down');
  });

  test('writes a refusal as a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    logFailure('batch.failed', { job: 'j2' }, new ConvexError('No such item.'));
    expect(error).not.toHaveBeenCalled();
    expect(JSON.parse(warn.mock.calls[0][0] as string)).toEqual({
      event: 'batch.failed',
      job: 'j2',
      error: 'No such item.',
    });
  });
});
