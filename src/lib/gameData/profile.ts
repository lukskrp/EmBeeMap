// Shared types and pure helpers for game profiles, archive scans and text I/O.
// Keep RECOGNIZED_TEXT_EXTENSIONS in sync with RECOGNIZED_TEXT_EXTENSIONS in
// src-tauri/src/gamefiles.rs.

export const RECOGNIZED_TEXT_EXTENSIONS = [
  ".mbch", ".mbtc", ".siege", ".team", ".scl", ".npc", ".sab", ".veh", ".vwp",
  ".jkb", ".shader", ".dat", ".wpn", ".itm", ".efx", ".ent", ".cfg", ".txt",
] as const;

export type GameKind = "ja" | "mb2" | "swgl";

export interface GameProfile {
  id?: string;
  name: string;
  gameKind: GameKind;
  /** Game install root, e.g. D:\...\GameData */
  root: string;
  /** Loose files explicitly opened by the user. */
  looseFiles?: string[];
  /** PK3 files explicitly opened by the user. */
  pk3s?: string[];
}

export interface GameTextEntry {
  path: string;
  bytes: number;
}

export interface GameArchiveScan {
  /** Path relative to the profile root with forward slashes. */
  path: string;
  fileName: string;
  entries: GameTextEntry[];
  /** Model, skin, sound, effect and icon entries useful for asset linking. */
  assets: string[];
  totalEntries: number;
}

export interface GameProfileScan {
  root: string;
  loose: GameTextEntry[];
  looseAssets: string[];
  archives: GameArchiveScan[];
  errors: string[];
}

export interface GameTextRead {
  path: string;
  bytesBase64: string;
  sha256: string;
  bytes: number;
}

export interface GameTextWrite {
  path: string;
  bytes: number;
  sha256: string;
}

export interface GameTextHash {
  path: string;
  bytes: number;
  sha256: string;
}

export interface GameArchiveEntry {
  path: string;
  bytes: number;
}

export function extensionOf(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  const dot = normalized.lastIndexOf(".");
  return dot > slash ? normalized.slice(dot).toLowerCase() : "";
}

export function isRecognizedTextPath(path: string): boolean {
  return (RECOGNIZED_TEXT_EXTENSIONS as readonly string[]).includes(extensionOf(path));
}

export interface GamePathResult {
  ok: boolean;
  path?: string;
  error?: string;
}

/**
 * Validate and normalize a game-relative virtual path.
 * Rejects absolute paths, drive prefixes, empty segments and `..` escapes.
 */
export function validateGamePath(input: string): GamePathResult {
  if (typeof input !== "string") return { ok: false, error: "path must be a string" };
  const replaced = input.replace(/\\/g, "/").trim();
  if (!replaced) return { ok: false, error: "path is required" };
  if (replaced.startsWith("/")) return { ok: false, error: "path must be relative" };
  if (/^[A-Za-z]:/.test(replaced)) return { ok: false, error: "drive prefixes are not allowed" };
  if (replaced.includes("\0")) return { ok: false, error: "path contains NUL" };
  const parts: string[] = [];
  for (const segment of replaced.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") return { ok: false, error: "path escapes root" };
    if (segment.includes(":")) return { ok: false, error: "path contains ':'" };
    parts.push(segment);
  }
  if (parts.length === 0) return { ok: false, error: "path is required" };
  return { ok: true, path: parts.join("/") };
}

/** Normalize a game-relative path; throws with a human-readable reason. */
export function normalizeGamePath(input: string): string {
  const result = validateGamePath(input);
  if (!result.ok) throw new Error(result.error);
  return result.path!;
}

/** Last path segment without its extension (class/team/map reference name). */
export function baseNameWithoutExtension(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const name = normalized.slice(normalized.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
