import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { EditorItem } from '../../items/types';
import type { MediaFile } from '../../project/store';
import { MediaPanel } from './MediaPanel';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean;
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('../../report', () => ({ reportError: () => {} }));

const unmounts: (() => void)[] = [];
afterEach(() => unmounts.splice(0).forEach(unmount => unmount()));

const logo: MediaFile = {
  url: '/api/media/u/logo',
  name: 'logo.png',
  type: 'image/png',
  size: 10,
};

function mount(onDelete: (file: MediaFile) => Promise<unknown>, items = 0) {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const using = Array.from(
    { length: items },
    (_, index) =>
      ({ id: `${index}`, values: { src: logo.url } }) as unknown as EditorItem,
  );
  act(() =>
    root.render(
      <MediaPanel
        canAdd
        current="video"
        files={[logo]}
        items={using}
        onAdd={() => {}}
        onDelete={onDelete}
        upload={null}
      />,
    ),
  );
  unmounts.push(() => {
    act(() => root.unmount());
    container.remove();
  });
  const button = () =>
    container.querySelector<HTMLButtonElement>('button[aria-label^="D"]');
  return { container, button };
}

const flush = () => act(() => new Promise(resolve => setTimeout(resolve)));

describe('MediaPanel', () => {
  it('deletes a file forever only on a double click', async () => {
    const onDelete = vi.fn(async () => {});
    const { container, button } = mount(onDelete);
    act(() =>
      button()!.dispatchEvent(
        new MouseEvent('click', { detail: 1, bubbles: true }),
      ),
    );
    expect(onDelete).not.toHaveBeenCalled();
    expect(button()!.textContent).toBe('Double-click');

    act(() =>
      button()!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
    );
    await flush();
    expect(onDelete).toHaveBeenCalledWith(logo);
    expect(container.textContent).not.toContain('logo.png');
  });

  it('deletes on a second key press, and says where the file is used', async () => {
    const onDelete = vi.fn(async () => {});
    const { button } = mount(onDelete, 2);
    expect(button()!.title).toContain('used 2 times in this project');
    act(() => button()!.click());
    expect(onDelete).not.toHaveBeenCalled();
    act(() => button()!.click());
    await flush();
    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('keeps the file and says why when deleting fails', async () => {
    const { container, button } = mount(async () => {
      throw new Error('Sign in first.');
    });
    act(() =>
      button()!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })),
    );
    await flush();
    expect(container.textContent).toContain('logo.png');
    expect(container.textContent).toContain('Sign in first.');
  });
});
