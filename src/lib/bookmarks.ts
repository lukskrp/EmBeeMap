// C2 camera bookmarks: pure ops over MapDoc.cameraBookmarks (name + orbit
// position + orbit target). Editor-only view aids — never validated, never
// exported. Headless-safe: no store, no viewport; the store owns journaling,
// the viewport owns the live pose feed (see cameraRig.reportCameraPose).
import type { CameraBookmark } from "../types/entities";

/** Max bookmarks per map (palette Hotkey list stays scannable). */
export const MAX_BOOKMARKS = 24;

/** Lenient shape check for project loads (old saves predate bookmarks). */
export function normalizeBookmarks(raw: unknown): CameraBookmark[] {
  if (!Array.isArray(raw)) return [];
  const v3 = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
  const out: CameraBookmark[] = [];
  for (const e of raw) {
    const b = e as Record<string, unknown>;
    if (!b || typeof b !== "object") continue;
    if (typeof b["name"] !== "string" || !b["name"].trim()) continue;
    if (!v3(b["pos"]) || !v3(b["target"])) continue;
    out.push({
      name: b["name"].trim().slice(0, 48),
      pos: [...b["pos"]] as [number, number, number],
      target: [...b["target"]] as [number, number, number],
    });
  }
  return out;
}

/** Next free auto-name ("View", "View 2", …), gap-tolerant. */
export function nextBookmarkName(existing: CameraBookmark[]): string {
  const names = new Set(existing.map((b) => b.name));
  if (!names.has("View")) return "View";
  for (let i = 2; ; i++) {
    const cand = `View ${i}`;
    if (!names.has(cand)) return cand;
  }
}

/**
 * Append a bookmark. Blank names fall back to the auto-name; duplicates gain
 * a numeric suffix ("Base" → "Base 2"). Returns name null when the list is
 * full (caller toasts; the graph stays untouched).
 */
export function addBookmark(
  list: CameraBookmark[],
  name: string,
  pos: [number, number, number],
  target: [number, number, number]
): { list: CameraBookmark[]; name: string | null } {
  if (list.length >= MAX_BOOKMARKS) return { list, name: null };
  const stem = (name.trim() || nextBookmarkName(list)).slice(0, 48);
  const names = new Set(list.map((b) => b.name));
  let final = stem;
  for (let i = 2; names.has(final); i++) final = `${stem} ${i}`.slice(0, 48);
  return {
    list: [...list, { name: final, pos: [...pos] as [number, number, number], target: [...target] as [number, number, number] }],
    name: final,
  };
}

/** Delete by name (no-op when absent). */
export function deleteBookmark(list: CameraBookmark[], name: string): CameraBookmark[] {
  return list.filter((b) => b.name !== name);
}
