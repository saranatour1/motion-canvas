import { familyFromFileName } from './fontFamily';
import { deleteFont, listFonts, saveFont, type StoredFont } from './storage';

/** A font added to the project, as the editor lists it. */
interface ProjectFont {
  id: string;
  family: string;
  /** Where it came from: the file's name, or the URL. */
  source: string;
}

interface FontsSnapshot {
  project: string | null;
  fonts: ProjectFont[];
  /** Families installed on this computer, once the user has allowed it. */
  installed: string[];
  /** Whether this browser can list installed fonts. */
  canListInstalled: boolean;
}

type LocalFontData = { family: string };
type WindowWithLocalFonts = Window & {
  queryLocalFonts?: () => Promise<LocalFontData[]>;
};

const faces = new Map<string, FontFace>();
const listeners = new Set<() => void>();
let snapshot: FontsSnapshot = {
  project: null,
  fonts: [],
  installed: [],
  canListInstalled: false,
};

function set(change: Partial<FontsSnapshot>) {
  snapshot = { ...snapshot, ...change };
  for (const listener of listeners) listener();
}

export function subscribeFonts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFontsSnapshot() {
  return snapshot;
}

const SERVER_SNAPSHOT: FontsSnapshot = {
  project: null,
  fonts: [],
  installed: [],
  canListInstalled: false,
};

export function getServerFontsSnapshot() {
  return SERVER_SNAPSHOT;
}

function toEntry(font: StoredFont): ProjectFont {
  return {
    id: font.id,
    family: font.family,
    source: font.url ?? font.fileName,
  };
}

/** Registers a stored font with the page, and returns it once it has loaded. */
async function register(font: StoredFont): Promise<FontFace> {
  const source = font.data ?? `url("${font.url}")`;
  const face = new FontFace(font.family, source);
  await face.load();
  document.fonts.add(face);
  return face;
}

function unregister(id: string) {
  const face = faces.get(id);
  if (!face) return;
  document.fonts.delete(face);
  faces.delete(id);
}

/** Loads the fonts saved with a project and drops those of the last one. */
export async function loadProjectFonts(project: string) {
  if (snapshot.project === project) return;
  for (const id of [...faces.keys()]) unregister(id);
  set({
    project,
    fonts: [],
    canListInstalled:
      typeof (window as WindowWithLocalFonts).queryLocalFonts === 'function',
  });

  let stored: StoredFont[] = [];
  try {
    stored = await listFonts(project);
  } catch (error) {
    console.warn('Could not read the saved fonts.', error);
  }

  const loaded: ProjectFont[] = [];
  for (const font of stored) {
    try {
      faces.set(font.id, await register(font));
      loaded.push(toEntry(font));
    } catch (error) {
      console.warn(`Could not load the font "${font.family}".`, error);
    }
  }
  if (snapshot.project === project) set({ fonts: loaded });
}

async function add(font: StoredFont) {
  // Loading first means a broken file or URL is never saved.
  const face = await register(font);
  await saveFont(font);
  faces.set(font.id, face);
  set({ fonts: [...snapshot.fonts, toEntry(font)] });
}

const FONT_FILE = /\.(woff2?|ttf|otf)$/i;

/** Adds a font file to the current project. */
export async function addFontFile(file: File, family?: string) {
  if (!snapshot.project) throw new Error('No project is open.');
  if (!FONT_FILE.test(file.name)) {
    throw new Error('Choose a .woff2, .woff, .ttf or .otf file.');
  }
  await add({
    id: crypto.randomUUID(),
    project: snapshot.project,
    family: family?.trim() || familyFromFileName(file.name),
    fileName: file.name,
    data: await file.arrayBuffer(),
  });
}

/** Adds a web font, by the URL of its font file, to the current project. */
export async function addFontUrl(url: string, family: string) {
  if (!snapshot.project) throw new Error('No project is open.');
  let parsed: URL;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error('That doesn’t look like a link.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Use an http or https link.');
  }
  if (!family.trim()) throw new Error('Give the font a name.');
  const name = parsed.pathname.split('/').pop() || parsed.host;
  await add({
    id: crypto.randomUUID(),
    project: snapshot.project,
    family: family.trim(),
    fileName: name,
    url: parsed.href,
  });
}

export async function removeFont(id: string) {
  await deleteFont(id);
  unregister(id);
  set({ fonts: snapshot.fonts.filter(font => font.id !== id) });
}

/**
 * Lists the fonts installed on this computer. The browser asks the user for
 * permission the first time, so call this from a click.
 */
export async function listInstalledFonts() {
  const query = (window as WindowWithLocalFonts).queryLocalFonts;
  if (!query) return;
  const fonts = await query();
  const families = new Set(fonts.map(font => font.family));
  set({ installed: [...families].sort((a, b) => a.localeCompare(b)) });
}
