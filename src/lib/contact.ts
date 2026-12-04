// Snap-to-contact for placements: new solids magnetize to exact face contact
// instead of overlapping (or hovering with a sliver gap). Touching faces count
// as contact — only gaps and small penetrations (within the threshold) move.
// Anything deeper is left for the overlap rule to block, and Allow overlaps
// skips snapping entirely (explicit intent wins over assistance).
import type { Brush } from "../types/entities";

export type V3 = [number, number, number];

export interface ContactBox { min: V3; max: V3 }

/** Snap radius in map units (one grid square): near-touch becomes exact touch. */
export const SNAP_GAP = 8;

/** Axis-aligned bounds of a brush (null when it has no points). */
export function brushContactBox(brush: Brush): ContactBox | null {
  let min: V3 | null = null;
  let max: V3 | null = null;
  for (const p of brush.planes) {
    for (const v of [p.p1, p.p2, p.p3]) {
      if (!min || !max) { min = [...v] as V3; max = [...v] as V3; continue; }
      for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
        if (v[a] < min[a]) min[a] = v[a];
        if (v[a] > max[a]) max[a] = v[a];
      }
    }
  }
  return min && max ? { min, max } : null;
}

/**
 * Shift that docks `moving` flush against `obstacles` (per axis, smallest move
 * wins; 0 when already touching or far away). Small penetrations (≤ threshold)
 * push out to contact; deeper ones are left alone for the overlap rule.
 */
export function snapShift(moving: ContactBox, obstacles: ContactBox[], threshold: number = SNAP_GAP): V3 {
  const out: V3 = [0, 0, 0];
  for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
    let best: number | null = null;
    const consider = (s: number) => {
      if (Math.abs(s) <= threshold + 1e-9 && (best === null || Math.abs(s) < Math.abs(best))) best = s;
    };
    for (const o of obstacles) {
      // Faces must actually face each other on the other two axes.
      let faces = true;
      for (let b = 0 as 0 | 1 | 2; b < 3; b = (b + 1) as 0 | 1 | 2) {
        if (b === a) continue;
        if (Math.min(moving.max[b], o.max[b]) - Math.max(moving.min[b], o.min[b]) < 0) { faces = false; break; }
      }
      if (!faces) continue;
      const gapPlus = o.min[a] - moving.max[a]; // moving sits below the obstacle face
      const gapMinus = moving.min[a] - o.max[a]; // moving sits above it
      if (gapPlus > 0) consider(gapPlus);
      else if (gapMinus > 0) consider(-gapMinus);
      else {
        // interpenetrating: push out the short way (touching faces yield no-ops)
        const pushUp = o.max[a] - moving.min[a];
        const pushDown = moving.max[a] - o.min[a];
        const s = pushUp <= pushDown ? pushUp : -pushDown;
        if (s !== 0) consider(s);
      }
    }
    if (best !== null) out[a] = best;
  }
  return out;
}

/** Union bounds over a list (null when empty). */
export function unionContact(boxes: ContactBox[]): ContactBox | null {
  let out: ContactBox | null = null;
  for (const b of boxes) {
    if (!out) { out = { min: [...b.min] as V3, max: [...b.max] as V3 }; continue; }
    for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
      if (b.min[a] < out.min[a]) out.min[a] = b.min[a];
      if (b.max[a] > out.max[a]) out.max[a] = b.max[a];
    }
  }
  return out;
}

/** Dominant axis of a face normal (0=x, 1=y, 2=z). Null when degenerate. */
export function dominantAxis(n: V3): 0 | 1 | 2 | null {
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
  if (ax < 1e-9 && ay < 1e-9 && az < 1e-9) return null;
  if (ax >= ay && ax >= az) return 0;
  if (ay >= ax && ay >= az) return 1;
  return 2;
}

/**
 * Flush-dock shift for side-face placement (the "face, not center" rule).
 * `built` is the union bbox of the brushes as built at the raw hit point
 * (centered on XY, base at Z). Returns the shift that seats the relevant
 * face exactly on `hit` along the normal's dominant axis:
 * +X/-X/+Y/-Y dock the matching side, +Z seats the base (no-op when exact),
 * -Z hangs the top under a ceiling. Other axes are untouched so the drop
 * stays centered on the hit tangentially.
 */
export function dockToFace(built: ContactBox, hit: V3, normal: V3): V3 {
  const ax = dominantAxis(normal);
  if (ax === null) return [0, 0, 0];
  const out: V3 = [0, 0, 0];
  if (ax === 2) {
    out[2] = normal[2] >= 0 ? hit[2] - built.min[2] : hit[2] - built.max[2];
  } else {
    out[ax] = normal[ax] >= 0 ? hit[ax] - built.min[ax] : hit[ax] - built.max[ax];
  }
  return out;
}
