// Pure, synchronous texture-size resolver for headless BSP import.
//
// A line-for-line port of `src/lib/assets.ts resolveTextureSize` precedence
// (ice 128x128 -> shader stages[0].map -> editorImage -> direct canon /
// textures/<canon>), rebuilt over an index the caller builds from
// --assets dirs / --pk3 files on disk. The app's `assets.ts` is Vite-bound
// (PNG imports) and stays out of the headless bundle; this file only uses
// pure libs (assetIndex normalizeTexKey, imageSize header sniffing,
// shader parsing, zipList central-directory reads) plus node:fs.
//
// Fidelity delta vs the editor: builtin starter/kenney textures are NOT
// reachable here (they live in the Vite asset graph), so sizes for those
// keys resolve null and UV restore keeps convert values + flags W110,
// exactly like a headless validate with an empty asset index.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { normalizeTexKey } from "../../../src/lib/assetIndex";
import { sniffImageSize, type ImageSize } from "../../../src/lib/imageSize";
import { parseShaderFile, type ShaderDef } from "../../../src/lib/shader";
import { extractZipEntry, listZipCentralDirectory, type ZipEntry } from "../../../src/lib/zipList";
import type { MapDoc } from "../../../src/types/entities";
import { CodedError } from "../envelope";

export type { ImageSize };

/** One indexed image file: loose on disk, or an entry inside a .pk3. */
export interface ImportTextureRef {
  /** Engine inner path (forward slashes), e.g. textures/yavin/wall01.jpg. */
  path: string;
  /** .pk3 file name for packed refs; "" for loose files. */
  pk3: string;
  /** Loose-file absolute path (loose refs only). */
  filePath?: string;
  /** Absolute .pk3 path (packed refs only). */
  pk3Path?: string;
  /** Central-directory entry (packed refs only). */
  entry?: ZipEntry;
  /** Origin label: the --assets dir or --pk3 path it was found under. */
  source: string;
}

/** One verbatim .shader file (bytes retained for compile staging). */
export interface ImportShaderFile {
  /** Engine inner path (loose: relative to its --assets dir; packed: zip path). */
  path: string;
  /** Verbatim file bytes, exactly as found on disk / in the pk3. */
  bytes: Uint8Array;
  /** Shader definitions parsed from those bytes. */
  defs: ShaderDef[];
  /** Origin label: the --assets dir or --pk3 path it was found under. */
  source: string;
}

/** A file staged into the compile VFS: engine-relative dest path + bytes. */
export interface StagedFile {
  /** Engine-relative path with forward slashes, e.g. textures/foo/bar.tga. */
  path: string;
  bytes: Uint8Array;
  source: string;
}

export interface ImportAssetIndex {
  /** normalizeTexKey(inner path) -> every ref carrying that key, discovery order. */
  textures: Map<string, ImportTextureRef[]>;
  /** Shader name (lowercase, as authored) -> def. Later sources win, like assets.ts. */
  shaders: Map<string, ShaderDef>;
  /** Every .shader file indexed, verbatim bytes retained for staging. */
  shaderFiles: ImportShaderFile[];
  /** --assets dirs as passed (stringified). */
  assetDirs: string[];
  /** Explicit --pk3 paths as passed. */
  pk3s: string[];
  /** Every .pk3 actually indexed (explicit + discovered under --assets dirs). */
  indexedPk3s: string[];
  /** Whole-archive bytes per indexed pk3 (absolute path -> bytes). */
  pk3Data: Map<string, Uint8Array>;
  counts: { textures: number; textureRefs: number; shaders: number; shaderFiles: number; pk3s: number };
}

const TEX_EXTS = [".jpg", ".jpeg", ".png", ".tga"];
const IMAGE_PREFIXES = ["textures/", "gfx/", "models/"];

const toPosix = (p: string): string => p.replace(/\\/g, "/");

/** Canonical shader key: lowercase, one leading textures/ stripped (uvRestore normShaderKey). */
export function canonicalShaderKey(tex: string): string {
  return toPosix(tex).toLowerCase().replace(/^textures\//, "");
}

function isIndexableImage(lowPath: string): boolean {
  return IMAGE_PREFIXES.some((p) => lowPath.startsWith(p)) && TEX_EXTS.some((x) => lowPath.endsWith(x));
}

function isShaderPath(lowPath: string): boolean {
  return (lowPath.startsWith("scripts/") || lowPath.startsWith("shaders/") || lowPath.includes("/scripts/") || lowPath.includes("/shaders/"))
    && lowPath.endsWith(".shader");
}

function sortNames(names: string[]): string[] {
  return names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

function addTextureRef(index: ImportAssetIndex, ref: ImportTextureRef): void {
  const key = normalizeTexKey(ref.path);
  const list = index.textures.get(key);
  if (list) list.push(ref);
  else index.textures.set(key, [ref]);
  index.counts.textureRefs++;
}

function addShaderFile(index: ImportAssetIndex, file: ImportShaderFile): void {
  index.shaderFiles.push(file);
  index.counts.shaderFiles++;
  for (const def of file.defs) {
    index.shaders.set(def.name.toLowerCase(), def);
    index.counts.shaders++;
  }
}

/** Read a loose file's bytes, IO-coded on failure (source was explicitly named). */
function readLoose(path: string, what: string): Uint8Array {
  try {
    return new Uint8Array(readFileSync(path));
  } catch {
    throw new CodedError("IO", `cannot read ${what}: ${path}`);
  }
}

function indexPk3(index: ImportAssetIndex, pk3Path: string, seenPk3: Set<string>): void {
  const key = resolve(pk3Path).toLowerCase();
  if (seenPk3.has(key)) return;
  seenPk3.add(key);
  let data: Uint8Array;
  try {
    const st = statSync(pk3Path);
    if (!st.isFile()) throw new Error("not a file");
    data = new Uint8Array(readFileSync(pk3Path));
  } catch {
    throw new CodedError("IO", `cannot read pk3: ${pk3Path}`);
  }
  let entries: ZipEntry[];
  try {
    entries = listZipCentralDirectory(data);
  } catch (e) {
    throw new CodedError("IO", `cannot index pk3 ${pk3Path}: ${e instanceof Error ? e.message : String(e)}`);
  }
  index.pk3Data.set(resolve(pk3Path), data);
  index.indexedPk3s.push(pk3Path);
  index.counts.pk3s++;
  const pk3Name = basename(pk3Path);
  for (const e of entries) {
    const low = e.path.toLowerCase();
    if (isIndexableImage(low)) {
      addTextureRef(index, { path: e.path, pk3: pk3Name, pk3Path: resolve(pk3Path), entry: e, source: pk3Path });
    } else if (isShaderPath(low)) {
      let bytes: Uint8Array;
      try {
        bytes = extractZipEntry(data, e);
      } catch (err) {
        throw new CodedError("IO", `cannot read shader ${e.path} in pk3 ${pk3Path}: ${err instanceof Error ? err.message : String(err)}`);
      }
      addShaderFile(index, {
        path: e.path,
        bytes,
        defs: parseShaderFile(new TextDecoder().decode(bytes)),
        source: pk3Path,
      });
    }
  }
}

/** Index one loose file under `rootDir` with engine inner path `inner`. */
function indexLooseFile(index: ImportAssetIndex, rootDir: string, filePath: string, inner: string): void {
  const low = inner.toLowerCase();
  if (TEX_EXTS.some((x) => low.endsWith(x))) {
    addTextureRef(index, { path: inner, pk3: "", filePath, source: rootDir });
  } else if (low.endsWith(".shader") && isShaderPath(low)) {
    const bytes = readLoose(filePath, "shader file");
    addShaderFile(index, {
      path: inner,
      bytes,
      defs: parseShaderFile(new TextDecoder().decode(bytes)),
      source: rootDir,
    });
  }
}

/** Deterministic sorted recursive walk of an --assets dir (loose images, .shader, nested .pk3). */
function walkAssetsDir(index: ImportAssetIndex, rootDir: string, dir: string, seenPk3: Set<string>): void {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch {
    throw new CodedError("IO", `cannot read assets dir: ${dir}`);
  }
  for (const name of sortNames(names)) {
    const full = join(dir, name);
    let isDir = false;
    try {
      isDir = statSync(full).isDirectory();
    } catch {
      continue; // dangling entry (broken symlink etc.) — not indexable, keep walking
    }
    if (isDir) {
      walkAssetsDir(index, rootDir, full, seenPk3);
    } else if (name.toLowerCase().endsWith(".pk3")) {
      indexPk3(index, full, seenPk3);
    } else {
      indexLooseFile(index, rootDir, full, toPosix(relative(rootDir, full)));
    }
  }
}

/**
 * Build the import asset index from --assets dirs (walked recursively:
 * loose images + nested .pk3s + shaders/*.shader / scripts/*.shader) and
 * explicit --pk3 archives. Synchronous and deterministic (sorted walk).
 * Throws CodedError("IO") for missing/unreadable named sources.
 */
export function buildAssetIndex(assets?: string[], pk3?: string[]): ImportAssetIndex {
  const index: ImportAssetIndex = {
    textures: new Map(),
    shaders: new Map(),
    shaderFiles: [],
    assetDirs: [],
    pk3s: [],
    indexedPk3s: [],
    pk3Data: new Map(),
    counts: { textures: 0, textureRefs: 0, shaders: 0, shaderFiles: 0, pk3s: 0 },
  };
  const seenPk3 = new Set<string>();
  for (const dir of assets ?? []) {
    if (typeof dir !== "string" || !dir) throw new CodedError("USAGE", "--assets needs a directory path");
    index.assetDirs.push(dir);
    if (!existsSync(dir)) throw new CodedError("IO", `assets path not found: ${dir}`);
    let st;
    try {
      st = statSync(dir);
    } catch {
      throw new CodedError("IO", `cannot read assets path: ${dir}`);
    }
    if (st.isDirectory()) {
      walkAssetsDir(index, dir, dir, seenPk3);
    } else if (st.isFile() && dir.toLowerCase().endsWith(".pk3")) {
      indexPk3(index, dir, seenPk3);
    } else if (st.isFile()) {
      indexLooseFile(index, dir, resolve(dir), basename(dir));
    } else {
      throw new CodedError("IO", `assets path is neither dir nor file: ${dir}`);
    }
  }
  for (const p of pk3 ?? []) {
    if (typeof p !== "string" || !p) throw new CodedError("USAGE", "--pk3 needs a file path");
    index.pk3s.push(p);
    indexPk3(index, p, seenPk3);
  }
  index.counts.textures = index.textures.size;
  return index;
}

/** All refs indexed under a texture key (normalizeTexKey applied to the candidate). */
export function textureRefs(index: ImportAssetIndex, key: string): ImportTextureRef[] {
  return index.textures.get(normalizeTexKey(key)) ?? [];
}

/** Bytes for one indexed texture ref. Throws on unreadable packed/loose refs. */
export function readRefBytes(index: ImportAssetIndex, ref: ImportTextureRef): Uint8Array {
  if (ref.filePath) return new Uint8Array(readFileSync(ref.filePath));
  if (ref.pk3Path && ref.entry) {
    const data = index.pk3Data.get(resolve(ref.pk3Path));
    if (!data) throw new Error(`pk3 bytes not retained: ${ref.pk3Path}`);
    return extractZipEntry(data, ref.entry);
  }
  throw new Error(`texture ref has no bytes source: ${ref.path}`);
}

/**
 * True pixel size for a shader/texture key — sync port of assets.ts
 * resolveTextureSize: generated ice is always 128x128; otherwise the
 * shader's first-stage map, then its editorImage, then direct canon /
 * textures/<canon> files. Within a winning candidate all refs must agree
 * on one sniffed size: >1 distinct size => null (ambiguous, no
 * fallthrough); sniff-null/unreadable refs are skipped. Returns null
 * when nothing resolves (caller keeps convert values + flags).
 */
export function resolveSize(index: ImportAssetIndex, key: string): ImageSize | null {
  const canon = normalizeTexKey(key).replace(/^textures\//, "");
  if (canon === "embeemap/ice") return { w: 128, h: 128 };
  const candidates: string[] = [];
  const shader = index.shaders.get(`textures/${canon}`) ?? index.shaders.get(canon);
  if (shader) {
    const stageMap = shader.stages?.[0]?.map;
    if (stageMap) candidates.push(stageMap);
    if (shader.editorImage) candidates.push(shader.editorImage);
  }
  candidates.push(canon, `textures/${canon}`);
  for (const cand of candidates) {
    const refs = textureRefs(index, cand);
    if (!refs.length) continue;
    const sizes = new Map<string, ImageSize>();
    for (const ref of refs) {
      try {
        const sz = sniffImageSize(readRefBytes(index, ref));
        if (sz) sizes.set(`${sz.w}x${sz.h}`, sz);
      } catch { /* unreadable ref: try the next */ }
    }
    if (sizes.size === 1) return [...sizes.values()][0]!;
    if (sizes.size > 1) return null;
  }
  return null;
}

/** Alias matching the editor's resolveTextureSize name. */
export const resolveTextureSize = resolveSize;

/**
 * Texture-size map for applyUvRestore: resolve each needed key once,
 * keyed by canonical shader key (lowercase, textures/ stripped), keeping
 * only keys that resolve. Keys arrive as authored shader names.
 */
export function buildTexSizeMap(index: ImportAssetIndex, keys: Iterable<string>): Map<string, ImageSize> {
  const out = new Map<string, ImageSize>();
  const seen = new Set<string>();
  for (const raw of keys) {
    if (typeof raw !== "string" || !raw) continue;
    const canon = canonicalShaderKey(normalizeTexKey(raw));
    if (seen.has(canon)) continue;
    seen.add(canon);
    const sz = resolveSize(index, raw);
    if (sz) out.set(canon, sz);
  }
  return out;
}

/** Every texture/shader name a doc references (brush planes + patch shaders), authored form. */
export function referencedTextures(doc: MapDoc): string[] {
  const out = new Set<string>();
  const addPatch = (shader: string) => { if (shader) out.add(shader); };
  for (const b of doc.worldBrushes) for (const p of b.planes) addPatch(p.texture);
  for (const p of doc.worldPatches ?? []) addPatch(p.shader);
  for (const e of doc.entities) {
    for (const b of e.brushes ?? []) for (const p of b.planes) addPatch(p.texture);
    for (const p of e.patches ?? []) addPatch(p.shader);
  }
  return [...out].sort();
}

/**
 * Texture files to stage for a set of referenced shader/texture names:
 * direct canon / textures/<canon> files plus each shader's first-stage
 * map and editorImage, deduped by engine path (first ref wins), sorted.
 * Unresolvable refs are skipped (the compiler warns; not a hard error).
 */
export function stagedTextureFiles(index: ImportAssetIndex, referenced: Iterable<string>): StagedFile[] {
  const byPath = new Map<string, StagedFile>();
  const consider = (cand: string) => {
    for (const ref of textureRefs(index, cand)) {
      const dest = ref.path;
      const k = dest.toLowerCase();
      if (byPath.has(k)) continue;
      try {
        byPath.set(k, { path: dest, bytes: readRefBytes(index, ref), source: ref.source });
        break; // first readable ref per candidate wins
      } catch { /* unreadable ref: try the next, else compiler warns */ }
    }
  };
  for (const raw of referenced) {
    if (typeof raw !== "string" || !raw) continue;
    const canon = normalizeTexKey(raw).replace(/^textures\//, "");
    const shader = index.shaders.get(`textures/${canon}`) ?? index.shaders.get(canon);
    if (shader) {
      const stageMap = shader.stages?.[0]?.map;
      if (stageMap) consider(stageMap);
      if (shader.editorImage) consider(shader.editorImage);
    }
    consider(canon);
    consider(`textures/${canon}`);
  }
  return [...byPath.values()].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Engine dest path for a staged texture under the compile fs_game root. */
export function stagedTextureDest(path: string): string {
  const clean = toPosix(path).replace(/^\/+/, "");
  const low = clean.toLowerCase();
  if (low.startsWith("textures/") || low.startsWith("gfx/") || low.startsWith("models/") || low.startsWith("scripts/")) return clean;
  return `textures/${clean}`;
}

/** Human/machine summary of the index for envelope `assets` notes. */
export function assetIndexSummary(index: ImportAssetIndex): Record<string, unknown> {
  let textureRefsTotal = 0;
  for (const refs of index.textures.values()) textureRefsTotal += refs.length;
  return {
    dirs: [...index.assetDirs],
    assetDirs: [...index.assetDirs],
    pk3s: [...index.pk3s],
    indexedPk3s: [...index.indexedPk3s],
    textures: index.textures.size,
    textureRefs: textureRefsTotal,
    shaders: index.shaders.size,
    shaderFiles: index.shaderFiles.length,
    counts: {
      textures: index.textures.size,
      textureRefs: textureRefsTotal,
      shaders: index.shaders.size,
      shaderFiles: index.shaderFiles.length,
      pk3s: index.indexedPk3s.length,
    },
  };
}

// Kept for callers that stage shader files by inner path: directory part
// of a posix engine path ("" at the root).
export function engineDirname(p: string): string {
  const clean = toPosix(p);
  const i = clean.lastIndexOf("/");
  return i < 0 ? "" : clean.slice(0, i);
}
