// Overlap tests for placement: two convex brush volumes intersect (not just touch).
// Touching faces (stacked slabs) are fine; penetration is not. Trigger volumes
// are ignored on both sides — trigger zones legitimately overlap solids.
// Yawed solids use 2D SAT on XY hulls plus a Z-interval check. Arch segments
// additionally need the shared inclined face test below. All comparisons
// use OVERLAP_EPS so coplanar touching faces never count as overlap.
import type { Brush, BrushPlane } from "../types/entities";

export const OVERLAP_EPS = 1e-4;

/** Faces with these textures never render, so they can't z-fight. */
function isNonDrawnFace(texture: string): boolean {
  const t = texture.toLowerCase();
  return t.startsWith("system/") || t.includes("caulk") || t.includes("nodraw");
}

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
  return hullsOverlap(ha, hb) && !inclinedSeam(a, b);
}

// Adjacent arch wedges overlap in XY and Z projection. Only dismiss a
// contact when both solids have the same boundary plane facing opposite
// ways, with all their defining points on opposite sides of it.
function inclinedSeam(a: Brush, b: Brush): boolean {
  for (const p of a.planes) {
    const n = planeNormal(p);
    if (Math.abs(n[2]) < 1e-10 || Math.hypot(n[0], n[1]) < 1e-10) continue;
    const d = planeOffset(n, p.p1);
    const distance = (v: V3) => planeOffset(n, v) - d;
    for (const q of b.planes) {
      if (Math.abs(distance(q.p1)) > OVERLAP_EPS || Math.abs(distance(q.p2)) > OVERLAP_EPS ||
        Math.abs(distance(q.p3)) > OVERLAP_EPS || planeOffset(n, planeNormal(q)) > -1 + 1e-10) continue;
      const onSide = (brush: Brush, sign: number) => brush.planes.every(f =>
        [f.p1, f.p2, f.p3].every(v => sign * distance(v) >= -OVERLAP_EPS));
      if ((onSide(a, 1) && onSide(b, -1)) || (onSide(a, -1) && onSide(b, 1))) return true;
    }
  }
  return false;
}

/** True when the brush would interpenetrate anything in `others`. */
export function overlapsAny(brush: Brush, others: Brush[]): boolean {
  return others.some((o) => brushesOverlap(brush, o));
}

// ---------- Coplanar face audit (W108 z-fighting) ----------

type V3 = [number, number, number];

function planeNormal(p: BrushPlane): V3 {
  // Newell's method — robust for quads and n-gons, not just the first triangle.
  const pts = [p.p1, p.p2, p.p3];
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

function planeOffset(n: V3, p: V3): number {
  return n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
}

/** All brush corner points lying on the given plane (within eps). */
function faceVerts(brush: Brush, planeIdx: number, eps: number): V3[] {
  const ref = brush.planes[planeIdx];
  const n = planeNormal(ref);
  const d = planeOffset(n, ref.p1);
  const seen = new Set<string>();
  const out: V3[] = [];
  for (const pl of brush.planes) {
    for (const v of [pl.p1, pl.p2, pl.p3]) {
      const dist = Math.abs(n[0] * v[0] + n[1] * v[1] + n[2] * v[2] - d);
      if (dist > eps) continue;
      const k = `${Math.round(v[0] * 64)},${Math.round(v[1] * 64)},${Math.round(v[2] * 64)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push([v[0], v[1], v[2]]);
    }
  }
  return out;
}

function orderOnPlane(pts: V3[], n: V3): [number, number][] {
  // Project onto the plane's dominant 2D axes and sort by angle.
  const ax = Math.abs(n[0]), ay = Math.abs(n[1]);
  const drop = ax >= ay && ax >= Math.abs(n[2]) ? 0 : ay >= Math.abs(n[2]) ? 1 : 2;
  const u = (p: V3) => (drop === 0 ? p[1] : p[0]);
  const v = (p: V3) => (drop === 2 ? p[1] : p[2]);
  const cx = pts.reduce((a, p) => a + u(p), 0) / pts.length;
  const cy = pts.reduce((a, p) => a + v(p), 0) / pts.length;
  return pts
    .map((p) => ({ x: u(p), y: v(p), a: Math.atan2(v(p) - cy, u(p) - cx) }))
    .sort((m, z) => m.a - z.a)
    .map(({ x, y }) => [x, y] as [number, number]);
}

function polyArea(poly: [number, number][]): number {
  return Math.abs(signedArea(poly));
}

function signedArea(poly: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}

function clipPoly(poly: [number, number][], ex: number, ey: number, nx: number, ny: number): [number, number][] {
  // Sutherland–Hodgman half-plane clip (keep dot(p,e) <= dot(n,e)).
  const out: [number, number][] = [];
  const c = ex * nx + ey * ny;
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i], prev = poly[(i + poly.length - 1) % poly.length];
    const dc = cur[0] * nx + cur[1] * ny - c, dp = prev[0] * nx + prev[1] * ny - c;
    if (dc <= 1e-9) {
      if (dp > 1e-9) {
        const t = dp / (dp - dc);
        out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
      }
      out.push(cur);
    } else if (dp <= 1e-9) {
      const t = dp / (dp - dc);
      out.push([prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t]);
    }
  }
  return out;
}

function clippedArea(qa: [number, number][], qb: [number, number][]): number {
  let clipped = qa;
  for (let i = 0; i < qb.length && clipped.length >= 3; i++) {
    const p = qb[i], q = qb[(i + 1) % qb.length];
    clipped = clipPoly(clipped, q[0], q[1], -(q[1] - p[1]), q[0] - p[0]);
  }
  return clipped.length >= 3 ? polyArea(clipped) : 0;
}

export interface CoplanarPair {  a: number;
  b: number;
  at: [number, number, number];
  area: number;
}

/**
 * Brush index pairs whose SAME-FACING faces are coplanar (within eps) with
 * real area overlap — the classic z-fighting shimmer. Stacked slabs stay
 * quiet (opposite normals); trigger brushes and nodraw/caulk/system faces
 * never render so they can't fight. `at` is the overlap centroid for messages.
 */
export function findCoplanarPairs(brushes: Brush[], eps = 0.5): CoplanarPair[] {
  const out: CoplanarPair[] = [];
  const normals = brushes.map((b) => b.planes.map(planeNormal));
  const offsets = brushes.map((b, bi) => b.planes.map((p, pi) => planeOffset(normals[bi][pi], p.p1)));
  for (let a = 0; a < brushes.length; a++) {
    if (isTriggerBrush(brushes[a])) continue;
    for (let b = a + 1; b < brushes.length; b++) {
      if (isTriggerBrush(brushes[b])) continue;
      for (let pa = 0; pa < brushes[a].planes.length && out.length < 200; pa++) {
        const ta = brushes[a].planes[pa].texture;
        if (isNonDrawnFace(ta)) continue;
        for (let pb = 0; pb < brushes[b].planes.length; pb++) {
          const tb = brushes[b].planes[pb].texture;
          if (isNonDrawnFace(tb)) continue;
          const na = normals[a][pa], nb = normals[b][pb];
          const dot = na[0] * nb[0] + na[1] * nb[1] + na[2] * nb[2];
          if (dot < 0.9999) continue; // same facing only
          if (Math.abs(offsets[a][pa] - offsets[b][pb]) > eps) continue;
          const va = faceVerts(brushes[a], pa, eps);
          const vb = faceVerts(brushes[b], pb, eps);
          if (va.length < 3 || vb.length < 3) continue;
          const qa = orderOnPlane(va, na), qb0 = orderOnPlane(vb, nb);
          const qb = signedArea(qb0) > 0 ? qb0.slice().reverse() : qb0;
          const area = clippedArea(qa, qb);
          if (area <= 1.0) continue;
          const cx = va.reduce((s, v) => s + v[0], 0) / va.length;
          const cy = va.reduce((s, v) => s + v[1], 0) / va.length;
          const cz = va.reduce((s, v) => s + v[2], 0) / va.length;
          out.push({ a, b, at: [Math.round(cx), Math.round(cy), Math.round(cz)], area: Math.round(area) });
        }
      }
    }
  }
  return out;
}
