// Import-time origin normalization for decompiled (.bsp-converted) maps.
//
// q3map2 `-convert` drops the `origin` key of nonzero-origin model owners
// and instead emits a synthetic `system/origin` brush (16x16x16, centered
// exactly on the authored origin) while translating that owner's brush
// plane points and patch control verts by +origin. BSP verts/STs stay
// absolute. This pass reverses the conversion artifact per owner
// (worldspawn first, then every entity): it removes the synthetic cube(s),
// shifts remaining geometry back by -origin, and restores the origin as
// data (`fields.origin`, plus the `origin` array on entities).
//
// Sequencing: run AFTER UV restoration (`restoreImportedUvs`), which
// recovers authored texdefs in the absolute frame; shifting geometry back
// makes texdefs and coordinates agree again. Import path only — never on
// plain `.map` opens, where a `system/origin` brush is authored geometry.
//
// Detection/tolerances are probe-pinned (see F:\tmp\r1-probe\REPORT.md):
// convert prints plane points to 3dp, so observed spans are exactly 16 and
// centers exactly the authored origin; ORIGIN_CUBE_TOL (0.01) is 10x the
// print noise. Pure/headless; mutates `doc` in place per owner, atomically
// (replacement arrays are built before any assignment). Idempotent: a
// normalized owner carries an origin, which the guard then skips, and a
// zero-origin cube is simply gone on the second run.
import type { Brush, MapDoc, Patch } from "../types/entities";
import { brushBBox, translateBrush, type V3 } from "./gizmo";
import { translatePatch } from "./patch";

export const ORIGIN_CUBE_SPAN = 16;
export const ORIGIN_CUBE_TOL = 0.01;

const ORIGIN_TEXTURE = "system/origin";
const ZERO_EPS = 1e-6;

/** Canonical texture key: lowercase, one leading `textures/` stripped. */
function normalizedTexture(tex: unknown): string {
  if (typeof tex !== "string") return "";
  return tex.trim().replace(/\\/g, "/").toLowerCase().replace(/^textures\//, "");
}

function isFinitePoint(p: unknown): p is V3 {
  if (!Array.isArray(p) || p.length < 3) return false;
  return Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
}

const cleanZero = (v: number): number => (v === 0 ? 0 : v);

/** 3dp-trimmed, integer-clean component (`-0` reads as `0`). */
function fmtComponent(v: number): string {
  if (!Number.isFinite(v)) return "0";
  const r = Math.round(v * 1000) / 1000;
  return String(r === 0 ? 0 : r);
}

function fmtVec(v: V3): string {
  return v.map(fmtComponent).join(" ");
}

/**
 * Bbox center when `brush` is a convert origin cube (exactly 6 planes, every
 * plane `system/origin`, all points finite, every span 16 within tolerance);
 * null otherwise.
 */
function originCubeCenter(brush: Brush): V3 | null {
  if (!brush || !Array.isArray(brush.planes) || brush.planes.length !== 6) return null;
  for (const pl of brush.planes) {
    if (!pl || normalizedTexture(pl.texture) !== ORIGIN_TEXTURE) return null;
    if (!isFinitePoint(pl.p1) || !isFinitePoint(pl.p2) || !isFinitePoint(pl.p3)) return null;
  }
  const bb = brushBBox(brush);
  if (!bb) return null;
  for (let a = 0; a < 3; a++) {
    if (!Number.isFinite(bb.min[a]!) || !Number.isFinite(bb.max[a]!)) return null;
    if (Math.abs(bb.max[a]! - bb.min[a]! - ORIGIN_CUBE_SPAN) > ORIGIN_CUBE_TOL) return null;
  }
  return [
    cleanZero((bb.min[0]! + bb.max[0]!) / 2),
    cleanZero((bb.min[1]! + bb.max[1]!) / 2),
    cleanZero((bb.min[2]! + bb.max[2]!) / 2),
  ];
}

interface OwnerAccess {
  label: string;
  /** True when the owner already carries an origin (guard: skip silently). */
  hasOrigin: boolean;
  brushes: Brush[] | undefined;
  patches: Patch[] | undefined;
  /** Assign the pre-built replacement geometry + restored origin fields. */
  commit: (newBrushes: Brush[], newPatches: Patch[] | undefined, center: V3, nonzero: boolean) => void;
}

interface NormalizeStats { owners: number; removed: number }

const plural = (n: number): string => (n === 1 ? "" : "s");

function unrecognizedNote(label: string, count: number): string {
  return `left ${count} unrecognized system/origin brush${count === 1 ? "" : "es"} on ${label} in place`;
}

function malformedNote(label: string): string {
  return `skipped malformed ${label} during origin normalization (owner unchanged)`;
}

/** Normalize one owner. Never throws. */
function normalizeOwner(owner: OwnerAccess, stats: NormalizeStats, skipNotes: string[]): void {
  try {
    if (owner.hasOrigin) return;
    const brushes = owner.brushes;
    if (brushes === undefined) return;
    if (!Array.isArray(brushes)) throw new Error("brushes is not an array");

    const candidates: { index: number; center: V3 }[] = [];
    let unrecognized = 0;
    for (let i = 0; i < brushes.length; i++) {
      const brush = brushes[i]!;
      const planes = brush?.planes;
      if (!Array.isArray(planes) || planes.length === 0) continue;
      const originFlags = planes.map((pl) => normalizedTexture(pl?.texture) === ORIGIN_TEXTURE);
      const allOrigin = originFlags.every(Boolean);
      if (allOrigin) {
        const center = originCubeCenter(brush);
        if (center) candidates.push({ index: i, center });
        else unrecognized++;
      } else if (originFlags.some(Boolean)) {
        // `system/origin`-textured but not a cube (e.g. one origin face):
        // never a candidate — left in place as ordinary geometry.
        unrecognized++;
      }
    }

    if (candidates.length === 0) {
      if (unrecognized > 0) skipNotes.push(unrecognizedNote(owner.label, unrecognized));
      return;
    }

    const center = candidates[0]!.center;
    const conflict = candidates
      .slice(1)
      .find((c) => c.center.some((v, a) => Math.abs(v - center[a as 0 | 1 | 2]!) > ORIGIN_CUBE_TOL));
    if (conflict) {
      skipNotes.push(
        `skipped conflicting origin brushes on ${owner.label} ` +
        `(centers ${fmtVec(center)} / ${fmtVec(conflict.center)}; owner unchanged)`
      );
      return;
    }

    // Atomic per owner: build both replacement arrays before assigning.
    const delta: V3 = [-center[0], -center[1], -center[2]];
    const cubeIdx = new Set(candidates.map((c) => c.index));
    const newBrushes = brushes
      .filter((_, i) => !cubeIdx.has(i))
      .map((b) => translateBrush(b, delta));
    const newPatches = owner.patches === undefined
      ? undefined
      : owner.patches.map((p) => translatePatch(p, delta));
    const nonzero = center.some((v) => Math.abs(v) > ZERO_EPS);

    owner.commit(newBrushes, newPatches, center, nonzero);
    stats.owners++;
    stats.removed += candidates.length;
    if (unrecognized > 0) skipNotes.push(unrecognizedNote(owner.label, unrecognized));
  } catch {
    skipNotes.push(malformedNote(owner.label));
  }
}

/**
 * Undo convert's origin translation on every owner of a decoded doc, in
 * place (worldspawn first, then each entity). Owners that already carry an
 * origin, owners with no origin cube, and ambiguous owners (conflicting
 * cube centers) are left untouched. Returns human-readable notes (empty
 * when nothing was normalized and nothing needed skipping). Malformed
 * per-owner data is skipped with a note, never thrown. Idempotent.
 */
export function normalizeDecodedOrigins(doc: MapDoc): string[] {
  const stats: NormalizeStats = { owners: 0, removed: 0 };
  const skipNotes: string[] = [];
  if (!doc) return [];

  // Worldspawn first.
  try {
    const patchesPresent = doc.worldPatches !== undefined;
    normalizeOwner({
      label: "worldspawn",
      hasOrigin: doc.worldspawn?.origin !== undefined,
      brushes: doc.worldBrushes,
      patches: doc.worldPatches,
      commit: (newBrushes, newPatches, center, nonzero) => {
        doc.worldBrushes = newBrushes;
        if (patchesPresent) doc.worldPatches = newPatches;
        if (nonzero) doc.worldspawn.origin = fmtVec(center);
      },
    }, stats, skipNotes);
  } catch {
    skipNotes.push(malformedNote("worldspawn"));
  }

  for (const e of doc.entities ?? []) {
    try {
      const patchesPresent = e.patches !== undefined;
      normalizeOwner({
        label: e.classname ?? "entity",
        hasOrigin: e.origin !== undefined || e.fields?.origin !== undefined,
        brushes: e.brushes,
        patches: e.patches,
        commit: (newBrushes, newPatches, center, nonzero) => {
          e.brushes = newBrushes.length > 0 ? newBrushes : undefined;
          if (patchesPresent) e.patches = newPatches;
          if (nonzero) {
            e.origin = [...center] as V3;
            if (!e.fields || typeof e.fields !== "object") e.fields = { classname: e.classname };
            e.fields.origin = fmtVec(center);
          }
        },
      }, stats, skipNotes);
    } catch {
      skipNotes.push(malformedNote(e?.classname ?? "entity"));
    }
  }

  const notes: string[] = [];
  if (stats.owners > 0) {
    notes.push(
      `normalized origin on ${stats.owners} owner${plural(stats.owners)}, ` +
      `removed ${stats.removed} origin brush${stats.removed === 1 ? "" : "es"}`
    );
  }
  notes.push(...skipNotes);
  return notes;
}
