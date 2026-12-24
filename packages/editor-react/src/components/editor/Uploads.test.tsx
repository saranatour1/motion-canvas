import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { UploadMedia } from '../../project/store';
import { UploadList, useUploads } from './Uploads';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../report', () => ({ reportError: () => {} }));

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

function Harness({
  upload,
  onUploaded,
  files,
}: {
  upload: UploadMedia;
  onUploaded: (name: string) => void;
  files: File[];
}) {
  const uploads = useUploads(upload, file => {
    onUploaded(file.name!);
    return null;
  });
  return (
    <>
      <button onClick={() => uploads.sendAll(files)} type="button">
        Send
      </button>
      <UploadList
        onDismiss={uploads.dismiss}
        onRetry={uploads.retry}
        pending={uploads.pending}
      />
    </>
  );
}

const flush = () => act(() => new Promise(resolve => setTimeout(resolve)));

function mount(upload: UploadMedia, files: File[]) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const uploaded: string[] = [];
  act(() =>
    root.render(
      <Harness
        files={files}
        onUploaded={name => uploaded.push(name)}
        upload={upload}
      />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const click = (label: string) =>
    act(() =>
      [...container.querySelectorAll('button')]
        .find(button => button.textContent === label)!
        .click(),
    );
  return { container, uploaded, click };
}

const file = (name: string) => new File(['x'], name, { type: 'image/png' });

describe('UploadList', () => {
  it('retries every failed file at once and keeps the rest', async () => {
    const tries = new Map<string, number>();
    const upload: UploadMedia = async picked => {
      const count = (tries.get(picked.name) ?? 0) + 1;
      tries.set(picked.name, count);
      if (picked.name !== 'ok.png' && count === 1) throw new Error('Offline');
      return `/media/${picked.name}`;
    };
    const { container, uploaded, click } = mount(upload, [
      file('ok.png'),
      file('a.png'),
      file('b.png'),
    ]);

    click('Send');
    await flush();
    expect(uploaded).toEqual(['ok.png']);
    expect(container.textContent).toContain('2 files failed');

    click('Retry all');
    await flush();
    expect(uploaded).toEqual(['ok.png', 'a.png', 'b.png']);
    expect(container.textContent).toBe('Send');
  });

  it('retries one file on its own', async () => {
    let fail = true;
    const upload: UploadMedia = async picked => {
      if (fail) throw new Error('Offline');
      return `/media/${picked.name}`;
    };
    const { container, uploaded, click } = mount(upload, [file('a.png')]);

    click('Send');
    await flush();
    expect(container.textContent).toContain('Not uploaded');
    expect(container.textContent).not.toContain('Retry all');

    fail = false;
    click('Retry');
    await flush();
    expect(uploaded).toEqual(['a.png']);
  });
});
