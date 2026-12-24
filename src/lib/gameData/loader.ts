// High-level Tauri-backed loaders for game text files. Pure parsing lives in
// GameFile; these functions only perform native reads and template lookup.
import { extensionOf, normalizeGamePath } from "./profile";
import { GameFile } from "./gameFile";
import { readGameTextEntry, readGameTextFile, scanGameTextFolder, scanGameTextPk3 } from "./native";
import { BUILTIN_TEMPLATE_REGISTRY, type TemplateRegistry } from "./registry";

function templateFor(path: string, registry: TemplateRegistry) {
  return registry.getByExtension(extensionOf(path)) ?? null;
}

export async function openLooseGameFile(
  root: string | null,
  path: string,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): Promise<GameFile> {
  const normalized = normalizeGamePath(path);
  const read = await readGameTextFile(root, normalized);
  return GameFile.fromRead({
    source: { kind: "loose", ...(root ? { root } : {}), path: normalized },
    virtualPath: normalized,
    read,
    template: templateFor(normalized, registry),
  });
}

export async function openPk3GameFile(
  root: string,
  pk3: string,
  entry: string,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): Promise<GameFile> {
  const normalizedEntry = normalizeGamePath(entry);
  const read = await readGameTextEntry(root, pk3, normalizedEntry);
  return GameFile.fromRead({
    source: { kind: "pk3", root, pk3: pk3.replace(/\\/g, "/"), entry: normalizedEntry },
    virtualPath: normalizedEntry,
    read,
    template: templateFor(normalizedEntry, registry),
  });
}

/** Open all recognized top-level text files in a folder. */
export async function openLooseFolderGameFiles(
  folder: string,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): Promise<GameFile[]> {
  const entries = await scanGameTextFolder(folder);
  const files: GameFile[] = [];
  for (const entry of entries) {
    const read = await readGameTextFile(folder, entry.path);
    files.push(GameFile.fromRead({
      source: { kind: "loose", root: folder, path: entry.path },
      virtualPath: entry.path,
      read,
      template: templateFor(entry.path, registry),
    }));
  }
  return files;
}

/** Re-read the same loose file or PK3 entry, discarding unsaved edits. */
export async function refreshGameFile(
  file: GameFile,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): Promise<GameFile> {
  if (file.source.kind === "pk3") {
    const root = file.source.root;
    if (!root) throw new Error("PK3 source has no profile root");
    const read = await readGameTextEntry(root, file.source.pk3, file.source.entry);
    return GameFile.fromRead({
      source: file.source,
      virtualPath: file.virtualPath,
      read,
      template: file.template ?? templateFor(file.virtualPath, registry),
      id: file.id,
    });
  }
  const read = await readGameTextFile(file.source.root ?? null, file.source.path);
  return GameFile.fromRead({
    source: file.source,
    virtualPath: file.virtualPath,
    read,
    template: file.template ?? templateFor(file.virtualPath, registry),
    id: file.id,
  });
}

/** Open every recognized text entry of one PK3 archive. */
export async function openPk3GameFiles(
  root: string,
  pk3: string,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): Promise<GameFile[]> {
  const archive = await scanGameTextPk3(root, pk3);
  const files: GameFile[] = [];
  for (const entry of archive.entries) {
    const read = await readGameTextEntry(root, pk3, entry.path);
    files.push(GameFile.fromRead({
      source: { kind: "pk3", root, pk3: pk3.replace(/\\/g, "/"), entry: entry.path },
      virtualPath: entry.path,
      read,
      template: templateFor(entry.path, registry),
    }));
  }
  return files;
}
