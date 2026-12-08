// Asset index model: pure data + key normalizer, zero DOM/Vite/Tauri imports.
// The mutable singleton lives here so headless consumers (validation, the
// mcp/ CLI) can read it without pulling in PNG assets, canvas, or the shell.
// All mutation stays in assets.ts, in place, on this same object.
import type { ShaderDef } from "./shader";

export interface AssetRootRef {
  id: string;
  label: string;
  kind: "tauri-dir" | "web-pk3";
}

export interface AssetEntryRef {
  rootId: string;
  pk3: string; // .pk3 file name (tauri) or picked file name (web)
  path: string; // inner path, e.g. textures/yavin/wall01.jpg
  /** In-pack path override. Project-folder audio lives at audio/… on disk but ships at its engine path (music/<map>/…). */
  packPath?: string;
}

export interface AssetIndexData {
  roots: AssetRootRef[];
  /** key = path without extension, lowercase. Values across all roots/pk3s. */
  textures: Record<string, AssetEntryRef[]>;
  /** key = shader name, lowercase. */
  shaders: Record<string, ShaderDef>;
  /** key = lowercase inner path (extension kept, e.g. models/map_objects/crate.md3). */
  models: Record<string, AssetEntryRef[]>;
  /** key = lowercase inner path (extension kept, e.g. music/mus_win.mp3). */
  audio: Record<string, AssetEntryRef[]>;
  counts: { pk3s: number; textures: number; shaders: number; models: number; audio: number };
}

export function emptyAssetIndex(): AssetIndexData {
  return { roots: [], textures: {}, shaders: {}, models: {}, audio: {}, counts: { pk3s: 0, textures: 0, shaders: 0, models: 0, audio: 0 } };
}

export const assetIndex: AssetIndexData = emptyAssetIndex();

export function normalizeTexKey(p: string): string {
  const clean = p.replace(/\\/g, "/").toLowerCase();
  const dot = clean.lastIndexOf(".");
  return dot > clean.lastIndexOf("/") ? clean.slice(0, dot) : clean;
}

/** Model keys keep their extension (engine model paths include it). */
export function normalizeModelKey(p: string): string {
  return p.replace(/\\/g, "/").toLowerCase();
}

/** Audio keys keep their extension (scenario roundover/worldspawn paths include it). */
export function normalizeAudioKey(p: string): string {
  return p.replace(/\\/g, "/").toLowerCase();
}
