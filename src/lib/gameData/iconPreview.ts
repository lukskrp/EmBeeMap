// Preview asset resolution helpers for class icons and MD3 models.
import type { GameAssetIndex, GameAssetRef } from "./gameAssetIndex";
import { readGameTextEntry, readGameTextFile } from "./native";

export const MAX_PREVIEW_ASSET_BYTES = 8 * 1024 * 1024;

function normalizeRef(path: string): string {
  return path.replace(/\\/g, "/").replace(/^\/+/, "").toLowerCase();
}

function stripExt(path: string): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  return dot > slash ? path.slice(0, dot) : path;
}

export function mimeTypeForPath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith(".tga")) return "image/x-tga";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".bmp")) return "image/bmp";
  return "application/octet-stream";
}

/** Resolve a .mbch `uishader` reference to an indexed icon or shader path. */
export function findClassIcon(
  assetIndex: GameAssetIndex | null | undefined,
  iconRef: string | undefined,
): GameAssetRef | null {
  if (!assetIndex || !iconRef || !iconRef.trim()) return null;
  const normalized = normalizeRef(iconRef.trim());
  const noExt = stripExt(normalized);
  for (const kind of ["icon", "shader"] as const) {
    const direct = assetIndex.find(kind, iconRef.trim());
    if (direct.length > 0) return direct[0];
    const candidates = assetIndex.all(kind);
    const exact = candidates.find(ref => {
      const p = normalizeRef(ref.path);
      return p === normalized || stripExt(p) === noExt;
    });
    if (exact) return exact;
  }
  return null;
}

/**
 * Resolve a model reference (class `model` field or an explicit MD3 path) to
 * an indexed .md3 entry. GLM models are intentionally not matched.
 */
export function findMd3Model(
  assetIndex: GameAssetIndex | null | undefined,
  modelRef: string | undefined,
): GameAssetRef | null {
  if (!assetIndex || !modelRef || !modelRef.trim()) return null;
  const normalized = normalizeRef(modelRef.trim());
  const direct = assetIndex.find("model", modelRef.trim());
  const exact = direct.find(ref => ref.path.toLowerCase().endsWith(".md3"));
  if (exact) return exact;
  const candidates = assetIndex.all("model")
    .filter(ref => ref.path.toLowerCase().endsWith(".md3"));
  if (normalized.endsWith(".md3")) {
    const p = candidates.find(ref => normalizeRef(ref.path) === normalized || normalizeRef(ref.path).endsWith("/" + normalized));
    return p ?? null;
  }
  return candidates.find(ref => {
    const p = normalizeRef(ref.path);
    return p.includes(`/${normalized}/`) || stripExt(p).endsWith(`/${normalized}`);
  }) ?? null;
}

/** Read preview bytes from the scanned profile root (loose asset or PK3 entry). */
export async function loadPreviewAssetBytes(ref: GameAssetRef, assetRoot: string): Promise<Uint8Array> {
  if (!assetRoot || !assetRoot.trim()) throw new Error("no scanned game root is available");
  const source = (ref.source ?? "").replace(/\\/g, "/");
  if (!source || source === "loose") {
    const read = await readGameTextFile(assetRoot, ref.path, MAX_PREVIEW_ASSET_BYTES);
    return bytesFromBase64(read.bytesBase64);
  }
  if (source.startsWith("project:") || source.startsWith("pk3:")) {
    throw new Error(`asset "${ref.path}" is only available from the loaded project source (${source})`);
  }
  const read = await readGameTextEntry(assetRoot, source, ref.path, MAX_PREVIEW_ASSET_BYTES);
  return bytesFromBase64(read.bytesBase64);
}

function bytesFromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
