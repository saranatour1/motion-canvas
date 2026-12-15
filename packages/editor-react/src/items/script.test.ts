import { describe, expect, it } from 'vite-plus/test';
import { scriptParts } from './script';

describe('scriptParts', () => {
  it('splits on blank lines', () => {
    expect(
      scriptParts('Hello there.\nThis is one part.\n\n  \nNext part.'),
    ).toEqual(['Hello there.\nThis is one part.', 'Next part.']);
  });

  it('splits on lines of dashes', () => {
    expect(scriptParts('One\n---\nTwo\n\n---\n\nThree\n---')).toEqual([
      'One',
      'Two',
      'Three',
    ]);
  });

  it('has no parts when empty', () => {
    expect(scriptParts('  \n\n ---\n')).toEqual([]);
  });
});
