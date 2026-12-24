// Game-text save/export helpers.
// - Loose edits save as copies unless overwrite is explicitly requested.
// - PK3-loaded files are written into a NEW archive, never into the source PK3.
import { unzipSync, zipSync } from "fflate";
import type { GameFile } from "./gameFile";
import { writeGameTextFile } from "./native";
import { normalizeGamePath, type GameTextWrite } from "./profile";

export interface GameFileChangeSummary {
  path: string;
  changed: boolean;
  originalBytes: number;
  currentBytes: number;
  byteDelta: number;
}

export interface GameFileChangeTotals {
  changed: number;
  unchanged: number;
  originalBytes: number;
  currentBytes: number;
  items: GameFileChangeSummary[];
}

/** Compare a loaded file's original and current encoded sizes. */
export function summarizeGameFileChange(file: GameFile): GameFileChangeSummary {
  const currentBytes = file.toBytes().length;
  return {
    path: file.virtualPath,
    changed: file.hasPendingEdits,
    originalBytes: file.originalBytes.length,
    currentBytes,
    byteDelta: currentBytes - file.originalBytes.length,
  };
}

/** Aggregate changed/unchanged byte counts for a save report. */
export function summarizeGameFileChanges(files: GameFile[]): GameFileChangeTotals {
  const items = files.map(summarizeGameFileChange);
  return {
    changed: items.filter(i => i.changed).length,
    unchanged: items.filter(i => !i.changed).length,
    originalBytes: items.reduce((n, i) => n + i.originalBytes, 0),
    currentBytes: items.reduce((n, i) => n + i.currentBytes, 0),
    items,
  };
}

function samePath(a: string, b: string): boolean {
  const norm = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
  return norm(a) === norm(b);
}

/**
 * Build a fresh PK3 from an existing archive and a set of replacement entries.
 * Untouched entries keep their exact bytes; new paths are appended.
 */
export function mergeIntoNewPk3(
  sourcePk3Bytes: Uint8Array,
  replacements: Record<string, Uint8Array>,
): Uint8Array {
  const entries: Record<string, Uint8Array> = unzipSync(sourcePk3Bytes);
  const existing = new Map(Object.keys(entries).map(name => [name.toLowerCase(), name]));
  for (const [rawPath, data] of Object.entries(replacements)) {
    const path = normalizeGamePath(rawPath);
    const key = existing.get(path.toLowerCase());
    if (key !== undefined) entries[key] = data;
    else {
      entries[path] = data;
      existing.set(path.toLowerCase(), path);
    }
  }
  return zipSync(entries, { level: 6 });
}

/** Save a loose file as a copy; overwriting an existing/source file is explicit. */
export async function saveLooseGameFile(
  file: GameFile,
  targetPath: string,
  options: { overwrite?: boolean } = {},
): Promise<GameTextWrite> {
  const overwrite = options.overwrite === true;
  if (file.source.kind === "loose" && samePath(file.source.path, targetPath) && !overwrite) {
    throw new Error(`Refusing to overwrite ${targetPath}; pass overwrite:true explicitly`);
  }
  return writeGameTextFile(targetPath, file.toBytes(), overwrite);
}

/**
 * Write edited PK3-sourced files into a new archive.
 * Refuses to target the source archive path itself.
 */
export async function savePk3EditsAsNewPk3(
  sourcePk3Path: string,
  sourcePk3Bytes: Uint8Array,
  editedFiles: GameFile[],
  targetPk3Path: string,
  options: { overwrite?: boolean } = {},
): Promise<GameTextWrite> {
  if (samePath(sourcePk3Path, targetPk3Path)) {
    throw new Error("Refusing to write edited files into the source PK3; choose a new path");
  }
  const replacements: Record<string, Uint8Array> = {};
  for (const file of editedFiles) {
    if (file.source.kind !== "pk3") continue;
    replacements[file.virtualPath] = file.toBytes();
  }
  const bytes = mergeIntoNewPk3(sourcePk3Bytes, replacements);
  return writeGameTextFile(targetPk3Path, bytes, options.overwrite === true);
}
