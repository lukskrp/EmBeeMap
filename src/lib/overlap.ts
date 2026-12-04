// Overlap tests for placement: two convex brush volumes intersect (not just touch).
// Touching faces (stacked slabs) are fine; penetration is not. Trigger volumes
// are ignored on both sides — trigger zones legitimately overlap solids.
// Rotation is handled exactly: only yaw exists in the editor, so the test is a
// 2D SAT check on the XY convex hulls plus a Z-interval check. All comparisons
// use OVERLAP_EPS so coplanar touching faces never count as overlap.
import type { Brush } from "../types/entities";

export const OVERLAP_EPS = 1e-4;

type P2 = [number, number];

/** True when any face of the brush is a trigger (non-solid volume). */
export function isTriggerBrush(brush: Brush): boolean {
  return brush.planes.some((p) => p.texture === "system/trigger");
}

function hullXY(brush: Brush): P2[] {
  const seen = new Set<string>();
  const pts: P2[] = [];
  for (const pl of brush.planes) {
    for (const v of [pl.p1, pl.p2, pl.p3]) {
      const k = `${v[0]},${v[1]}`;
      if (!seen.has(k)) { seen.add(k); pts.push([v[0], v[1]]); }
    }
  }
  // Andrew monotone chain (CCW, no duplicate endpoint).
  const sorted = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: P2, a: P2, b: P2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: P2[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return [...lower, ...upper];
}

function zRange(brush: Brush): [number, number] {
  let lo = Infinity, hi = -Infinity;
  for (const pl of brush.planes) {
    for (const v of [pl.p1, pl.p2, pl.p3]) {
      if (v[2] < lo) lo = v[2];
      if (v[2] > hi) hi = v[2];
    }
  }
  return [lo, hi];
}

function intervalsOverlap(a0: number, a1: number, b0: number, b1: number): boolean {
  return Math.min(a1, b1) - Math.max(a0, b0) > OVERLAP_EPS;
}

/** Separating-axis test for two convex CCW hulls (touching counts as separate). */
function hullsOverlap(a: P2[], b: P2[]): boolean {
  const polys = [a, b];
  for (const poly of polys) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = -(q[1] - p[1]), ny = q[0] - p[0];
      const len = Math.hypot(nx, ny);
      if (len < 1e-12) continue;
      const ax = nx / len, ay = ny / len;
      let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
      for (const v of a) { const d = v[0] * ax + v[1] * ay; if (d < aMin) aMin = d; if (d > aMax) aMax = d; }
      for (const v of b) { const d = v[0] * ax + v[1] * ay; if (d < bMin) bMin = d; if (d > bMax) bMax = d; }
      if (!intervalsOverlap(aMin, aMax, bMin, bMax)) return false;
    }
  }
  return true;
}

/**
 * True when two brush volumes interpenetrate. Trigger volumes never count.
 * Degenerate inputs fall back to an AABB test so placement never hard-blocks.
 */
export function brushesOverlap(a: Brush, b: Brush): boolean {
  if (isTriggerBrush(a) || isTriggerBrush(b)) return false;
  const [az0, az1] = zRange(a);
  const [bz0, bz1] = zRange(b);
  if (!intervalsOverlap(az0, az1, bz0, bz1)) return false;
  const ha = hullXY(a);
  const hb = hullXY(b);
  if (ha.length < 3 || hb.length < 3) {
    const bb = (br: Brush): [number, number, number, number] => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const pl of br.planes) for (const v of [pl.p1, pl.p2, pl.p3]) {
        if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0];
        if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1];
      }
      return [x0, x1, y0, y1];
    };
    const [a0, a1, a2, a3] = bb(a);
    const [c0, c1, c2, c3] = bb(b);
    return intervalsOverlap(a0, a1, c0, c1) && intervalsOverlap(a2, a3, c2, c3);
  }
  return hullsOverlap(ha, hb);
}

/** True when the brush would interpenetrate anything in `others`. */
export function overlapsAny(brush: Brush, others: Brush[]): boolean {
  return others.some((o) => brushesOverlap(brush, o));
}
