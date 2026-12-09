// C1 reference images (pure helpers + thin Tauri/web IO, headless-safe):
// dropped pictures a mapper traces against — session-only on web, copied
// into <projectDir>/reference/ on Tauri (mirror of the audio ingest rule).
// Never validated, never packed: editor-only, like view tint.
import { isTauri } from "./assets";
import { resolveDropDiskName } from "./audio";

/** Project reference images live directly under this project-dir subfolder. */
export const REFERENCE_SUBDIR = "reference";

/** Browser-decodable <img> formats (TGA stays a texture-only format). */
export const REFERENCE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"] as const;

/** Indexable reference filename (forward slashes, image extensions). */
export function isReferenceImageFile(name: string): boolean {
  const low = name.replace(/\\/g, "/").toLowerCase();
  const base = low.split("/").pop() ?? "";
  if (!base || base.startsWith(".")) return false;
  return (REFERENCE_EXTENSIONS as readonly string[]).some((x) => base.endsWith(x));
}

/** Sanitize a dropped filename to disk-safe [A-Za-z0-9_.-] (spaces → _). */
export function sanitizeReferenceFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "reference";
  const clean = base.replace(/[^A-Za-z0-9_.\-]/g, "_").replace(/_+/g, "_");
  return clean || "reference.png";
}

// ---------- Web session bytes (no project folder on web) ----------

const webReferenceBytes = new Map<string, Uint8Array>();

/**
 * Web-only dropped images: bytes stay in memory for the session, keyed by
 * disk name. Identical bytes reuse the name; anything else dedupes.
 * Non-images are reported in `skipped`, never stored.
 */
export async function addWebReferenceFiles(files: File[]): Promise<{ names: string[]; skipped: string[] }> {
  const names: string[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (!isReferenceImageFile(f.name)) { skipped.push(f.name); continue; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    let disk = sanitizeReferenceFileName(f.name);
    const same = (a: Uint8Array, b: Uint8Array): boolean => {
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    };
    if (webReferenceBytes.has(disk)) {
      if (same(webReferenceBytes.get(disk)!, bytes)) { names.push(disk); continue; }
      disk = resolveDropDiskName([...webReferenceBytes.keys()], disk);
    }
    webReferenceBytes.set(disk, bytes);
    names.push(disk);
  }
  return { names, skipped };
}

/** Forget one session image (frees its bytes + revokes its URL). */
export function dropWebReferenceFile(name: string): void {
  webReferenceBytes.delete(name);
  releaseReferenceUrl(name);
}

/** Session image bytes (web drops). Undefined for Tauri disk files. */
export function findWebReferenceBytes(name: string): Uint8Array | undefined {
  return webReferenceBytes.get(name);
}

// ---------- Tauri project-folder ingest ----------

/**
 * Tauri ingest: copy dropped images into <projectDir>/reference/ and return
 * the disk names. Identical bytes reuse the existing file; anything else
 * dedupes. Non-images are reported in `skipped`, never copied.
 */
export async function ingestDroppedReference(
  projectDir: string,
  files: File[]
): Promise<{ names: string[]; skipped: string[] }> {
  const { mkdir, readDir, readFile, writeFile } = await import("@tauri-apps/plugin-fs");
  const base = projectDir.replace(/[\\/]+$/, "");
  const folder = `${base}\\${REFERENCE_SUBDIR}`;
  await mkdir(folder, { recursive: true });
  const existing = new Set<string>();
  try {
    for (const e of await readDir(folder)) {
      const n = (e as { name?: unknown }).name;
      if (typeof n === "string" && n) existing.add(n);
    }
  } catch { /* fresh folder */ }
  const same = (a: Uint8Array, b: Uint8Array): boolean => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  };
  const names: string[] = [];
  const skipped: string[] = [];
  for (const f of files) {
    if (!isReferenceImageFile(f.name)) { skipped.push(f.name); continue; }
    const bytes = new Uint8Array(await f.arrayBuffer());
    let disk = sanitizeReferenceFileName(f.name);
    if (existing.has(disk)) {
      try {
        if (same(await readFile(`${folder}\\${disk}`), bytes)) { names.push(disk); continue; }
      } catch { /* unreadable — fall through to dedupe */ }
      disk = resolveDropDiskName([...existing], disk);
    }
    await writeFile(`${folder}\\${disk}`, bytes);
    existing.add(disk);
    names.push(disk);
  }
  return { names, skipped };
}

/**
 * Re-list <projectDir>/reference/ (durable across restarts; picks up files
 * added outside the app, mirroring the audio scan). Idempotent.
 */
export async function scanProjectReferenceDir(projectDir: string): Promise<string[]> {
  const { readDir } = await import("@tauri-apps/plugin-fs");
  const folder = `${projectDir.replace(/[\\/]+$/, "")}\\${REFERENCE_SUBDIR}`;
  let entries: { name?: unknown }[];
  try {
    entries = (await readDir(folder)) as { name?: unknown }[];
  } catch {
    return [];
  }
  return entries
    .map((e) => e.name)
    .filter((n): n is string => typeof n === "string" && !!n && isReferenceImageFile(n))
    .sort();
}

// ---------- Byte + URL resolution (panel thumbnails, floating viewer) ----------

/** Raw bytes for a reference image: Tauri disk file, else the web session map. */
export async function readReferenceBytes(name: string, projectDir: string): Promise<Uint8Array> {
  if (isTauri()) {
    const { readFile } = await import("@tauri-apps/plugin-fs");
    return await readFile(`${projectDir.replace(/[\\/]+$/, "")}\\${REFERENCE_SUBDIR}\\${name}`);
  }
  const hit = webReferenceBytes.get(name);
  if (!hit) throw new Error(`session-only reference "${name}" is gone (re-drop it)`);
  return hit;
}

const referenceUrlCache = new Map<string, string>();

/** Blob URL for showing a reference image. Null when unreadable/missing. */
export async function getReferenceUrl(name: string, projectDir: string): Promise<string | null> {
  const hit = referenceUrlCache.get(name);
  if (hit) return hit;
  try {
    const bytes = await readReferenceBytes(name, projectDir);
    const low = name.toLowerCase();
    const mime = low.endsWith(".png") ? "image/png"
      : low.endsWith(".gif") ? "image/gif"
      : low.endsWith(".webp") ? "image/webp"
      : low.endsWith(".bmp") ? "image/bmp"
      : "image/jpeg";
    const url = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], { type: mime }));
    referenceUrlCache.set(name, url);
    return url;
  } catch {
    return null;
  }
}

/** Revoke a cached blob URL (call when an image leaves the list). */
export function releaseReferenceUrl(name: string): void {
  const hit = referenceUrlCache.get(name);
  if (hit) {
    try { URL.revokeObjectURL(hit); } catch { /* already gone */ }
    referenceUrlCache.delete(name);
  }
}
