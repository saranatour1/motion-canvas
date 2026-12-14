/**
 * A file produced by an exporter, such as a single frame of an image sequence.
 */
export interface ExportedFile {
  /**
   * The frame this file was rendered from.
   */
  frame: number;
  /**
   * The file name, without the extension.
   */
  name: string;
  /**
   * The file contents as a data URL.
   */
  data: string;
  /**
   * The MIME type of the file. Used to pick the extension.
   */
  mimeType: string;
  /**
   * The directories, relative to the output directory, to put the file in.
   */
  subDirectories: string[];
}

/**
 * Connects the editor to wherever it saves and exports files.
 *
 * @remarks
 * By default, Motion Canvas talks to the Vite dev server, which writes meta
 * files and exported frames to disk. A host that runs the editor without the
 * dev server, such as a hosted editor that saves to browser storage, can
 * provide its own transport with {@link setEditorTransport}. It must do so
 * before the project is bootstrapped.
 *
 * @experimental
 */
export interface EditorTransport {
  /**
   * Whether this transport can save meta files and export files.
   *
   * @remarks
   * When `false`, changes to meta files are kept in memory only and exporters
   * that write files skip them.
   */
  readonly available: boolean;

  /**
   * Save the serialized data of a meta file.
   *
   * @param source - The identifier of the meta file.
   * @param data - The serialized data.
   * @returns A promise that resolves once the data has been saved.
   */
  saveMeta(source: string, data: unknown): Promise<void>;

  /**
   * Write an exported file.
   *
   * @param file - The file to write.
   * @returns A promise that resolves once the file has been written.
   */
  exportFile(file: ExportedFile): Promise<void>;

  /**
   * Listen for changes to the files of assets, such as audio.
   *
   * @param handler - Called with the URLs of the assets that changed.
   * @returns A function that removes the listener.
   */
  onAssetsChanged(handler: (urls: string[]) => void): () => void;
}

const META_TIMEOUT = 1000;

/**
 * The default transport, which talks to the Vite dev server through its
 * hot module replacement connection.
 *
 * @internal
 */
export class ViteEditorTransport implements EditorTransport {
  private readonly metaLookup = new Map<string, () => void>();
  private readonly exportLookup = new Map<number, (() => void)[]>();
  private readonly assetHandlers = new Set<(urls: string[]) => void>();

  public constructor() {
    if (import.meta.hot) {
      import.meta.hot.on('motion-canvas:meta-ack', ({ source }) => {
        this.metaLookup.get(source)?.();
      });
      import.meta.hot.on('motion-canvas:export-ack', ({ frame }) => {
        this.exportLookup.get(frame)?.shift()?.();
      });
      import.meta.hot.on('motion-canvas:assets', ({ urls }) => {
        for (const handler of this.assetHandlers) {
          handler(urls);
        }
      });
    }
  }

  public get available() {
    return !!import.meta.hot;
  }

  public saveMeta(source: string, data: unknown): Promise<void> {
    if (!import.meta.hot) {
      return Promise.resolve();
    }

    if (this.metaLookup.has(source)) {
      return Promise.reject(
        new Error(`Metadata for ${source} is already being updated`),
      );
    }

    return new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.metaLookup.delete(source);
        reject(`Connection timeout when updating metadata for ${source}`);
      }, META_TIMEOUT);
      this.metaLookup.set(source, () => {
        clearTimeout(timeout);
        this.metaLookup.delete(source);
        resolve();
      });
      import.meta.hot!.send('motion-canvas:meta', { source, data });
    });
  }

  public exportFile(file: ExportedFile): Promise<void> {
    if (!import.meta.hot) {
      return Promise.resolve();
    }

    return new Promise<void>(resolve => {
      const pending = this.exportLookup.get(file.frame) ?? [];
      pending.push(() => {
        if (pending.length === 0) {
          this.exportLookup.delete(file.frame);
        }
        resolve();
      });
      this.exportLookup.set(file.frame, pending);
      import.meta.hot!.send('motion-canvas:export', file);
    });
  }

  public onAssetsChanged(handler: (urls: string[]) => void): () => void {
    this.assetHandlers.add(handler);
    return () => this.assetHandlers.delete(handler);
  }
}

let transport: EditorTransport | null = null;

/**
 * Get the transport the editor uses to save and export files.
 *
 * @remarks
 * Falls back to the Vite dev server transport when none has been set.
 *
 * @experimental
 */
export function useEditorTransport(): EditorTransport {
  transport ??= new ViteEditorTransport();
  return transport;
}

/**
 * Replace the transport the editor uses to save and export files.
 *
 * @remarks
 * Call this before the project is bootstrapped.
 *
 * @param newTransport - The transport to use.
 *
 * @experimental
 */
export function setEditorTransport(newTransport: EditorTransport) {
  transport = newTransport;
}
