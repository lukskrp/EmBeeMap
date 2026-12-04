// Rectangle through-cut on a single brush (one face + drag rect).
// Q3 brushes must stay convex: the rect lives on the picked face plane and is
// extruded through the full brush thickness.
//   inclusive ("In", default): keep only the rect  -> 1 cropped brush.
//   exclusive ("Out"): remove the rect -> up to 4 side strips, middle dropped.
// All sizes snap to 8; pieces thinner than MIN_CUT are dropped. Textures are
// preserved by outward normal: each new face copies the original plane with the
// same normal; fresh interior cut sides copy the nearest perpendicular original.
import type { Brush } from "../types/entities";
import { orientedPlanes } from "./paint";
import { boxBrush } from "./sample";

export type V3 = [number, number, number];
export type CutPlane = "xy" | "xz" | "yz";
export type CutMode = "in" | "out";

export const MIN_CUT = 8;

export interface CutRect {
  plane: CutPlane;
  /** Tangential ranges, ordered [lo, hi] in world coords. */
  u: [number, number];
  v: [number, number];
}

/** True when every outward normal is axis-aligned (cut-safe for v1). */
export function isAxisAlignedBrush(brush: Brush): boolean {
  const planes = orientedPlanes(brush);
  return planes.every((pl) => {
    const ax = Math.abs(pl.n[0]), ay = Math.abs(pl.n[1]), az = Math.abs(pl.n[2]);
    const best = Math.max(ax, ay, az);
    return best > 0.999;
  });
}

function ordered(a: number, b: number): [number, number] {
  return a <= b ? [a, b] : [b, a];
}

/** Draft corners -> snapped cut rect on the draft plane. Null when degenerate. */
export function cutRectFromDraft(
  plane: CutPlane,
  start: V3,
  current: V3,
  snap: (v: number) => number
): CutRect | null {
  let u: [number, number] | null = null;
  let v: [number, number] | null = null;
  if (plane === "xy") {
    u = ordered(snap(start[0]), snap(current[0]));
    v = ordered(snap(start[1]), snap(current[1]));
  } else if (plane === "xz") {
    u = ordered(snap(start[0]), snap(current[0]));
    v = ordered(snap(start[2]), snap(current[2]));
  } else {
    u = ordered(snap(start[1]), snap(current[1]));
    v = ordered(snap(start[2]), snap(current[2]));
  }
  if (!u || !v) return null;
  if (u[1] - u[0] < MIN_CUT || v[1] - v[0] < MIN_CUT) return null;
  return { plane, u, v };
}

interface Bounds { min: V3; max: V3 }

function brushBounds(brush: Brush): Bounds | null {
  let min: V3 | null = null;
  let max: V3 | null = null;
  for (const p of brush.planes) {
    for (const c of [p.p1, p.p2, p.p3]) {
      if (!min || !max) { min = [...c] as V3; max = [...c] as V3; continue; }
      for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
        if (c[a] < min[a]) min[a] = c[a];
        if (c[a] > max[a]) max[a] = c[a];
      }
    }
  }
  return min && max ? { min, max } : null;
}

function texForNormal(brush: Brush, n: V3): string {
  const planes = orientedPlanes(brush);
  let best = -2, tex = "common/caulk";
  planes.forEach((pl, i) => {
    const d = pl.n[0] * n[0] + pl.n[1] * n[1] + pl.n[2] * n[2];
    if (d > best) { best = d; tex = brush.planes[i]?.texture ?? tex; }
  });
  return tex;
}

/** Build an axis-aligned box, copying per-normal textures from the source. */
function texturedBox(min: V3, max: V3, src: Brush): Brush {
  const dx = max[0] - min[0], dy = max[1] - min[1], dz = max[2] - min[2];
  if (dx < MIN_CUT || dy < MIN_CUT || dz < MIN_CUT) throw new Error("cut piece too small");
  const b = boxBrush(min, max, "common/caulk");
  const normals: V3[] = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];
  b.planes.forEach((pl, i) => {
    pl.texture = texForNormal(src, normals[i]);
  });
  return b;
}

/**
 * Through-cut one axis-aligned brush. Returns 1+ brushes (inclusive: exactly
 * 1) or an empty array when the rect misses / would delete the brush.
 * Throws never — invalid input yields [].
 */
export function cutBrushPieces(brush: Brush, rect: CutRect, mode: CutMode): Brush[] {
  if (!isAxisAlignedBrush(brush)) return [];
  const bb = brushBounds(brush);
  if (!bb) return [];
  const out: Brush[] = [];
  try {
    if (rect.plane === "xy") {
      const [x0, x1] = [Math.max(rect.u[0], bb.min[0]), Math.min(rect.u[1], bb.max[0])];
      const [y0, y1] = [Math.max(rect.v[0], bb.min[1]), Math.min(rect.v[1], bb.max[1])];
      if (x1 - x0 < MIN_CUT || y1 - y0 < MIN_CUT) return [];
      if (mode === "in") {
        out.push(texturedBox([x0, y0, bb.min[2]], [x1, y1, bb.max[2]], brush));
      } else {
        const full = x1 - x0 >= bb.max[0] - bb.min[0] - 0.001 && y1 - y0 >= bb.max[1] - bb.min[1] - 0.001;
        if (full) return [];
        if (x0 - bb.min[0] >= MIN_CUT) out.push(texturedBox([bb.min[0], bb.min[1], bb.min[2]], [x0, bb.max[1], bb.max[2]], brush));
        if (bb.max[0] - x1 >= MIN_CUT) out.push(texturedBox([x1, bb.min[1], bb.min[2]], [bb.max[0], bb.max[1], bb.max[2]], brush));
        if (y0 - bb.min[1] >= MIN_CUT) out.push(texturedBox([x0, bb.min[1], bb.min[2]], [x1, y0, bb.max[2]], brush));
        if (bb.max[1] - y1 >= MIN_CUT) out.push(texturedBox([x0, y1, bb.min[2]], [x1, bb.max[1], bb.max[2]], brush));
      }
    } else if (rect.plane === "xz") {
      const [x0, x1] = [Math.max(rect.u[0], bb.min[0]), Math.min(rect.u[1], bb.max[0])];
      const [z0, z1] = [Math.max(rect.v[0], bb.min[2]), Math.min(rect.v[1], bb.max[2])];
      if (x1 - x0 < MIN_CUT || z1 - z0 < MIN_CUT) return [];
      if (mode === "in") {
        out.push(texturedBox([x0, bb.min[1], z0], [x1, bb.max[1], z1], brush));
      } else {
        const full = x1 - x0 >= bb.max[0] - bb.min[0] - 0.001 && z1 - z0 >= bb.max[2] - bb.min[2] - 0.001;
        if (full) return [];
        if (x0 - bb.min[0] >= MIN_CUT) out.push(texturedBox([bb.min[0], bb.min[1], bb.min[2]], [x0, bb.max[1], bb.max[2]], brush));
        if (bb.max[0] - x1 >= MIN_CUT) out.push(texturedBox([x1, bb.min[1], bb.min[2]], [bb.max[0], bb.max[1], bb.max[2]], brush));
        if (z0 - bb.min[2] >= MIN_CUT) out.push(texturedBox([x0, bb.min[1], bb.min[2]], [x1, bb.max[1], z0], brush));
        if (bb.max[2] - z1 >= MIN_CUT) out.push(texturedBox([x0, bb.min[1], z1], [x1, bb.max[1], bb.max[2]], brush));
      }
    } else {
      const [y0, y1] = [Math.max(rect.u[0], bb.min[1]), Math.min(rect.u[1], bb.max[1])];
      const [z0, z1] = [Math.max(rect.v[0], bb.min[2]), Math.min(rect.v[1], bb.max[2])];
      if (y1 - y0 < MIN_CUT || z1 - z0 < MIN_CUT) return [];
      if (mode === "in") {
        out.push(texturedBox([bb.min[0], y0, z0], [bb.max[0], y1, z1], brush));
      } else {
        const full = y1 - y0 >= bb.max[1] - bb.min[1] - 0.001 && z1 - z0 >= bb.max[2] - bb.min[2] - 0.001;
        if (full) return [];
        if (y0 - bb.min[1] >= MIN_CUT) out.push(texturedBox([bb.min[0], bb.min[1], bb.min[2]], [bb.max[0], y0, bb.max[2]], brush));
        if (bb.max[1] - y1 >= MIN_CUT) out.push(texturedBox([bb.min[0], y1, bb.min[2]], [bb.max[0], bb.max[1], bb.max[2]], brush));
        if (z0 - bb.min[2] >= MIN_CUT) out.push(texturedBox([bb.min[0], y0, bb.min[2]], [bb.max[0], y1, z0], brush));
        if (bb.max[2] - z1 >= MIN_CUT) out.push(texturedBox([bb.min[0], y0, z1], [bb.max[0], y1, z1], brush));
      }
    }
  } catch {
    return [];
  }
  return out;
}
