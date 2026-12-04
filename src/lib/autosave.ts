// Crash-proof sandbox: periodic localStorage snapshot of the editable project.
// Explicit project files stay the source of truth — this only rescues an
// unsaved session after a crash or accidental close. Editor-only, like everything
// in the `.embeemap.json` editor section. All storage access is injectable and
// no-throw (private mode, quota, headless tests).
import { parseProjectFile, serializeProject, type ProjectFile, type ProjectSnapshot } from "./projectFile";

export const AUTOSAVE_KEY = "emmeemap.autosave";

export interface StringStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Real browser storage, or null when unavailable (private mode/headless). */
export function realStorage(): StringStorage | null {
  try {
    localStorage.setItem("__emmeemap_probe", "1");
    localStorage.removeItem("__emmeemap_probe");
    return localStorage;
  } catch {
    return null;
  }
}

/** In-memory stand-in for tests. */
export function memoryStorage(): StringStorage {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => { m.set(k, v); }
  };
}

/** Snapshot the project. Returns false when there is nowhere to write. */
export function writeAutosave(s: ProjectSnapshot, storage?: StringStorage): boolean {
  return writeAutosaveText(serializeProject(s), storage);
}

/** Snapshot pre-serialized text (lets callers reuse one serialize for compare + write). */
export function writeAutosaveText(text: string, storage?: StringStorage): boolean {
  const st = storage ?? realStorage();
  if (!st) return false;
  try {
    st.setItem(AUTOSAVE_KEY, text);
    return true;
  } catch {
    return false; // quota etc. — the sandbox just doesn't persist
  }
}

/** Latest snapshot, or null when missing/corrupt/unavailable. */
export function readAutosave(storage?: StringStorage): ProjectFile | null {
  const st = storage ?? realStorage();
  if (!st) return null;
  try {
    const raw = st.getItem(AUTOSAVE_KEY);
    if (!raw) return null;
    return parseProjectFile(raw);
  } catch {
    return null;
  }
}
