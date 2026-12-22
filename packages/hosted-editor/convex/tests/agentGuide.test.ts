import { describe, expect, test } from 'vite-plus/test';
import { INSTRUCTIONS } from '../lib/agentGuide';

describe('agent instructions', () => {
  test('fit before clients cut them off', () => {
    expect(INSTRUCTIONS.length).toBeLessThan(2000);
  });
});
