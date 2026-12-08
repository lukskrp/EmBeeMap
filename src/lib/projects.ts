// Project-folder picker helpers (pure, headless-safe): which filenames in a
// folder listing count as loadable projects. Tauri `fs` calls stay in App.tsx;
// this module only filters/sorts names so the rules are unit-testable.
export const PROJECT_FILE_SUFFIX = ".embeemap.json";

/** The Save-project mirror copy — always a duplicate of a real save, so the picker hides it. */
export const MIRROR_FILE = "current.embeemap.json";

export function isProjectFileName(name: string): boolean {
  return name.toLowerCase().endsWith(PROJECT_FILE_SUFFIX);
}

/** Loadable project entries: `.embeemap.json` files minus the mirror copy, A–Z. */
export function listProjectFiles(names: string[]): string[] {
  return names
    .filter((n) => isProjectFileName(n) && n.toLowerCase() !== MIRROR_FILE)
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
}
