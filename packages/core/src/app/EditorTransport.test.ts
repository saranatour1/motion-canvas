import { afterEach, describe, expect, test, vi } from 'vite-plus/test';
import { NumberMetaField } from '../meta/NumberMetaField.js';
import { MetaFile } from '../meta/MetaFile.js';
import {
  EditorTransport,
  ViteEditorTransport,
  setEditorTransport,
  useEditorTransport,
} from './EditorTransport.js';

function fakeTransport(): EditorTransport & {
  saveMeta: ReturnType<typeof vi.fn>;
} {
  return {
    available: true,
    saveMeta: vi.fn(async () => {}),
    exportFile: vi.fn(async () => {}),
    onAssetsChanged: vi.fn(() => () => {}),
  };
}

describe('EditorTransport', () => {
  afterEach(() => {
    setEditorTransport(new ViteEditorTransport());
  });

  test('Uses the transport that was set', () => {
    const transport = fakeTransport();
    setEditorTransport(transport);

    expect(useEditorTransport()).toBe(transport);
  });

  test('Is available only with the dev server', () => {
    // Browser tests run on a Vite dev server, so `import.meta.hot` is set
    // here, while a production build leaves it undefined.
    const transport = new ViteEditorTransport();

    expect(transport.available).toBe(!!import.meta.hot);
  });

  test('Saves meta files through the transport', async () => {
    const transport = fakeTransport();
    setEditorTransport(transport);

    const file = new MetaFile<number>('test', 'test.meta');
    const field = new NumberMetaField('value', 0);
    file.attach(field);
    field.set(7);

    await vi.waitFor(() => {
      expect(transport.saveMeta).toHaveBeenCalledWith('test.meta', 7);
    });
  });

  test('Keeps meta files in memory when the transport is unavailable', () => {
    const transport = { ...fakeTransport(), available: false };
    setEditorTransport(transport);

    const file = new MetaFile<number>('test', 'test.meta');
    const field = new NumberMetaField('value', 0);
    file.attach(field);
    field.set(7);

    expect(transport.saveMeta).not.toHaveBeenCalled();
  });
});
