import { describe, expect, test } from 'vite-plus/test';
import { decodeData } from '../lib/importMedia';
import { applyToDocument, PROJECT_SCHEMA_VERSION } from '../lib/projects';

const svg = 'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22x%22%2F%3E';
const put = (values: Record<string, unknown>) => ({
  op: 'put' as const,
  index: 0,
  item: { id: 'logo', type: 'image', values },
});

describe('inline files', () => {
  test('a new data: URL in an item is refused, one already there is kept', () => {
    const empty = { schemaVersion: PROJECT_SCHEMA_VERSION, items: [] };
    expect(() => applyToDocument(empty, [put({ src: svg })])).toThrow(
      'add_media',
    );
    const old = {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      items: [put({ src: svg }).item],
    };
    expect(
      applyToDocument(old, [put({ src: svg, opacity: 0.5 })]).items,
    ).toHaveLength(1);
  });

  test('an SVG data: URL that is not base64 decodes to its file', () => {
    const file = decodeData(svg);
    expect(file.type).toBe('image/svg+xml');
    expect(new TextDecoder().decode(file.bytes)).toBe('<svg xmlns="x"/>');
  });
});
