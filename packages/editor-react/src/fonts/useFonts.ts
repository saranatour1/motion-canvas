import { useEffect, useSyncExternalStore } from 'react';
import {
  getFontsSnapshot,
  getServerFontsSnapshot,
  loadProjectFonts,
  subscribeFonts,
} from './fontStore';

/** The fonts added to the project, and those installed on this computer. */
export function useFonts() {
  return useSyncExternalStore(
    subscribeFonts,
    getFontsSnapshot,
    getServerFontsSnapshot,
  );
}

/** Loads the fonts saved with a project, so its text can use them. */
export function useProjectFonts(project: string) {
  useEffect(() => {
    void loadProjectFonts(project);
  }, [project]);
}
