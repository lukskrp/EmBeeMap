// Game-data asset index for cross-file links (maps, teams, classes, models,
// shaders, sounds, effects and icons). Pure data; populated from profile scans
// and loaded documents.
import { isBlockToken, walkTokens } from "../fa/token";
import type { GameFile } from "./gameFile";
import { baseNameWithoutExtension, extensionOf, type GameProfileScan } from "./profile";

export const GAME_ASSET_KINDS = [
  "model", "skin", "shader", "sound", "effect", "class", "map", "team", "icon",
] as const;

export type GameAssetKind = (typeof GAME_ASSET_KINDS)[number];

export interface GameAssetRef {
  kind: GameAssetKind;
  name: string;
  path: string;
  source?: string;
}

const MODEL_EXTS = new Set([".glm", ".md3", ".mdr", ".ase", ".obj"]);
const AUDIO_EXTS = new Set([".wav", ".mp3", ".ogg"]);
const IMAGE_EXTS = new Set([".tga", ".jpg", ".jpeg", ".png"]);

/** Infer the asset kind from a game-relative virtual path. */
export function classifyGameAssetPath(path: string): GameAssetKind | null {
  const p = path.replace(/\\/g, "/").toLowerCase();
  const ext = extensionOf(p);
  if (p.startsWith("ext_data/mb2/character/") && ext === ".mbch") return "class";
  if (p.startsWith("ext_data/siege/classes/") && ext === ".scl") return "class";
  if (p.startsWith("ext_data/mb2/teamconfig/") && ext === ".mbtc") return "team";
  if (p.startsWith("ext_data/siege/teams/") && ext === ".team") return "team";
  if (p.startsWith("maps/") && (ext === ".bsp" || ext === ".siege")) return "map";
  if (p.startsWith("models/")) {
    if (MODEL_EXTS.has(ext)) return "model";
    if (ext === ".skin") return "skin";
    if (IMAGE_EXTS.has(ext) && p.includes("icon")) return "icon";
  }
  if ((p.startsWith("sound/") || p.startsWith("music/")) && AUDIO_EXTS.has(ext)) return "sound";
  if (p.startsWith("effects/") || ext === ".efx") return "effect";
  if (p.startsWith("shaders/") || ext === ".shader") return "shader";
  if (p.startsWith("gfx/") && IMAGE_EXTS.has(ext) && p.includes("icon")) return "icon";
  return null;
}

export function assetNameForPath(path: string, kind: GameAssetKind): string {
  if (kind === "class" || kind === "team" || kind === "map" || kind === "shader") {
    return baseNameWithoutExtension(path);
  }
  return path.replace(/\\/g, "/");
}

export class GameAssetIndex {
  private readonly refs = new Map<GameAssetKind, Map<string, GameAssetRef[]>>(
    GAME_ASSET_KINDS.map(kind => [kind, new Map()]),
  );

  add(kind: GameAssetKind, name: string, path: string, source?: string): void {
    const clean = name.trim();
    if (!clean) return;
    const map = this.refs.get(kind)!;
    const key = clean.toLowerCase();
    const list = map.get(key) ?? [];
    if (!list.some(ref => ref.path.toLowerCase() === path.toLowerCase() && ref.source === source)) {
      list.push({ kind, name: clean, path: path.replace(/\\/g, "/"), ...(source ? { source } : {}) });
      map.set(key, list);
    }
  }

  /** Classify and add a path. Returns the asset kind, or null when not an asset path. */
  addPath(path: string, source?: string): GameAssetKind | null {
    const kind = classifyGameAssetPath(path);
    if (!kind) return null;
    this.add(kind, assetNameForPath(path, kind), path, source);
    return kind;
  }

  /**
   * Add names defined inside a loaded document: shader block names, class and
   * team identity names, and class icon references.
   */
  addDocument(file: GameFile): void {
    const format = (file.template?.format ?? file.extension.replace(/^\./, "")).toLowerCase();
    if (format === "shader") {
      for (const token of file.document.tokens) {
        if (isBlockToken(token) && token.key) this.add("shader", token.key, file.virtualPath, file.id);
      }
    } else if (format === "mbch" || format === "scl") {
      const name = file.document.getValue("name", "ClassInfo");
      if (name) this.add("class", name, file.virtualPath, file.id);
    } else if (format === "mbtc" || format === "team") {
      const name = file.document.getValue("name");
      if (name) this.add("team", name, file.virtualPath, file.id);
    }
  }

  /** Add every classified text and asset path reported by a profile scan. */
  static fromProfileScan(scan: GameProfileScan): GameAssetIndex {
    const index = new GameAssetIndex();
    for (const entry of scan.loose) index.addPath(entry.path, "loose");
    for (const path of scan.looseAssets) index.addPath(path, "loose");
    for (const archive of scan.archives) {
      for (const entry of archive.entries) index.addPath(entry.path, archive.path);
      for (const path of archive.assets) index.addPath(path, archive.path);
    }
    return index;
  }

  find(kind: GameAssetKind, name: string): GameAssetRef[] {
    return this.refs.get(kind)?.get(name.trim().toLowerCase()) ?? [];
  }

  has(kind: GameAssetKind, name: string): boolean {
    return this.find(kind, name).length > 0;
  }

  names(kind: GameAssetKind): string[] {
    return [...(this.refs.get(kind)?.values() ?? [])].flat().map(ref => ref.name);
  }

  count(kind: GameAssetKind): number {
    let n = 0;
    for (const list of this.refs.get(kind)?.values() ?? []) n += list.length;
    return n;
  }

  /** All references for a kind, deterministic file/name order. */
  all(kind: GameAssetKind): GameAssetRef[] {
    const out: GameAssetRef[] = [];
    for (const list of this.refs.get(kind)?.values() ?? []) out.push(...list);
    return out.sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase())
      || a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
  }

  /** Convenience for walking every indexed path. */
  static kinds(): readonly GameAssetKind[] {
    return GAME_ASSET_KINDS;
  }
}

// Re-exported for callers that want to inspect token kinds without another import.
export { walkTokens };
