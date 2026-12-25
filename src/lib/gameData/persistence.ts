// Conversion and validation between in-editor GameFile objects and the
// authored gameFiles map persisted inside .embeemap.json.
import type { AuthoredGameFile, GameFilesMap } from "../../types/gameData";
import { encodeFaText, type FaEncoding } from "../fa/encoding";
import { GameFile } from "./gameFile";
import { extensionOf, validateGamePath } from "./profile";
import { BUILTIN_TEMPLATE_REGISTRY, type TemplateRegistry } from "./registry";

export const GAME_FILE_ENCODINGS: readonly FaEncoding[] = [
  "utf-8", "utf-16le", "utf-16be", "windows-1252",
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Encode an authored record using its stored encoding/BOM. */
export function authoredToBytes(record: AuthoredGameFile): Uint8Array {
  return encodeFaText(record.text, record.encoding, record.bom);
}

/** Validate and normalize one authored record; throws with a precise reason. */
export function normalizeAuthoredGameFile(input: unknown, key?: string): AuthoredGameFile {
  if (!isRecord(input)) throw new Error("gameFiles entry must be an object");
  const rawPath = typeof input.path === "string" ? input.path : "";
  const check = validateGamePath(rawPath);
  if (!check.ok) throw new Error(`gameFiles entry has invalid path: ${check.error}`);
  const path = check.path!;
  if (key !== undefined) {
    const keyCheck = validateGamePath(key);
    if (!keyCheck.ok) throw new Error(`gameFiles key "${key}": ${keyCheck.error}`);
    if (keyCheck.path!.toLowerCase() !== path.toLowerCase()) {
      throw new Error(`gameFiles key "${key}" does not match record path "${path}"`);
    }
  }
  if (typeof input.format !== "string" || !input.format.trim()) {
    throw new Error(`gameFiles "${path}": format must be a non-empty string`);
  }
  if (typeof input.encoding !== "string" || !GAME_FILE_ENCODINGS.includes(input.encoding as FaEncoding)) {
    throw new Error(`gameFiles "${path}": encoding must be one of ${GAME_FILE_ENCODINGS.join(", ")}`);
  }
  if (typeof input.bom !== "boolean") throw new Error(`gameFiles "${path}": bom must be boolean`);
  if (typeof input.text !== "string") throw new Error(`gameFiles "${path}": text must be a string`);
  if (input.origin !== "authored" && input.origin !== "imported") {
    throw new Error(`gameFiles "${path}": origin must be "authored" or "imported"`);
  }
  if (input.source !== undefined && typeof input.source !== "string") {
    throw new Error(`gameFiles "${path}": source must be a string`);
  }
  if (input.originalSha256 !== undefined && typeof input.originalSha256 !== "string") {
    throw new Error(`gameFiles "${path}": originalSha256 must be a string`);
  }
  if (input.originalText !== undefined && typeof input.originalText !== "string") {
    throw new Error(`gameFiles "${path}": originalText must be a string`);
  }
  return {
    path,
    format: input.format.trim(),
    encoding: input.encoding as FaEncoding,
    bom: input.bom,
    text: input.text,
    origin: input.origin,
    ...(typeof input.source === "string" ? { source: input.source } : {}),
    ...(typeof input.originalSha256 === "string" ? { originalSha256: input.originalSha256 } : {}),
    ...(typeof input.originalText === "string" ? { originalText: input.originalText } : {}),
  };
}

/** Validate a whole persisted gameFiles object and return normalized entries. */
export function normalizeAuthoredGameFiles(input: unknown): GameFilesMap {
  if (!isRecord(input)) throw new Error('"gameFiles" must be an object');
  const out: GameFilesMap = {};
  const seen = new Map<string, string>();
  for (const [key, raw] of Object.entries(input)) {
    const record = normalizeAuthoredGameFile(raw, key);
    const lower = record.path.toLowerCase();
    if (seen.has(lower)) {
      throw new Error(`gameFiles has duplicate paths differing only by case: "${seen.get(lower)}" and "${record.path}"`);
    }
    seen.set(lower, record.path);
    out[record.path] = record;
  }
  return out;
}

/** Build a runtime GameFile from persisted authored text. */
export function authoredToGameFile(
  record: AuthoredGameFile,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): GameFile {
  const path = validateGamePath(record.path).path
    ?? (() => { throw new Error("invalid authored path"); })();
  return new GameFile({
    virtualPath: path,
    source: { kind: "loose", root: "project", path },
    bytes: authoredToBytes(record),
    template: registry.getByExtension(extensionOf(path)) ?? null,
    id: `project:${path.toLowerCase()}`,
  });
}

/** Build the editor GameFile map from persisted records. */
export function authoredMapToGameFiles(
  map: GameFilesMap | undefined,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): Record<string, GameFile> {
  const out: Record<string, GameFile> = {};
  for (const record of Object.values(map ?? {})) out[record.path] = authoredToGameFile(record, registry);
  return out;
}

/** Convert a runtime GameFile to a persistable record (current edited text). */
export function gameFileToAuthored(
  file: GameFile,
  origin: "authored" | "imported" = "authored",
  source?: string,
): AuthoredGameFile {
  const resolvedSource = source
    ?? (file.source.kind === "pk3" ? `${file.source.pk3}!${file.source.entry}` : file.source.path);
  return {
    path: validateGamePath(file.virtualPath).path ?? file.virtualPath,
    format: file.format,
    encoding: file.encoding,
    bom: file.bom,
    text: file.text,
    origin,
    ...(resolvedSource ? { source: resolvedSource } : {}),
  };
}

/** Convert a runtime GameFile map to the project file's authored map. */
export function gameFilesToAuthored(
  files: Record<string, GameFile>,
  origin: "authored" | "imported" = "authored",
): GameFilesMap {
  const out: GameFilesMap = {};
  const seen = new Set<string>();
  for (const file of Object.values(files)) {
    const record = gameFileToAuthored(file, origin);
    const lower = record.path.toLowerCase();
    if (seen.has(lower)) throw new Error(`duplicate game file path differing only by case: "${record.path}"`);
    seen.add(lower);
    out[record.path] = record;
  }
  return out;
}
