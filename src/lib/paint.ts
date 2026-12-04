// Paint-geometry math: box creation + face picking helpers (pure, headless-testable).
// The viewport maps pointer rays to these; the store commits the results.
import type { Brush } from "../types/entities";
import { boxBrush } from "./sample";

export type V3 = [number, number, number];

const MIN_FOOTPRINT = 8;
const MIN_HEIGHT = 8;

/** Null when valid, otherwise a human reason. Keeps slivers/clicks out of the map. */
export function validateBox(min: V3, max: V3): string | null {
  const dx = max[0] - min[0], dy = max[1] - min[1], dz = max[2] - min[2];
  if (!(dx > 0 && dy > 0 && dz > 0)) return "inverted box";
  if (dx < MIN_FOOTPRINT || dy < MIN_FOOTPRINT) return `footprint too small (min ${MIN_FOOTPRINT}x${MIN_FOOTPRINT})`;
  if (dz < MIN_HEIGHT) return `too flat (min height ${MIN_HEIGHT})`;
  return null;
}

/** Axis-aligned box brush from two corners. Throws on degenerate input. */
export function createBoxBrush(min: V3, max: V3, texture: string): Brush {
  const err = validateBox(min, max);
  if (err) throw new Error(`invalid box: ${err}`);
  if (!texture) throw new Error("invalid box: no texture");
  return boxBrush(min, max, texture);
}

function sub(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

interface OrientedPlane { n: V3; d: number }

/** Brush planes oriented outward (centroid on the negative side), like brushPoints(). */
export function orientedPlanes(brush: Brush): OrientedPlane[] {
  const all: V3[] = [];
  for (const p of brush.planes) all.push(p.p1, p.p2, p.p3);
  const c: V3 = [0, 0, 0];
  for (const p of all) { c[0] += p[0] / all.length; c[1] += p[1] / all.length; c[2] += p[2] / all.length; }
  return brush.planes.map((p) => {
    const n = norm(cross(sub(p.p2, p.p1), sub(p.p3, p.p1)));
    let d = dot(n, p.p1);
    const nn: V3 = [...n] as V3;
    if (nn[0] * c[0] + nn[1] * c[1] + nn[2] * c[2] - d > 0) { nn[0] *= -1; nn[1] *= -1; nn[2] *= -1; d = -d; }
    return { n: nn, d };
  });
}

/**
 * Which plane does a hovered face belong to? Matches the raycast face normal
 * against outward plane normals. -1 when nothing aligns (threshold 0.999).
 */
export function findFacePlane(brush: Brush, normal: V3): number {
  const n = norm(normal);
  const planes = orientedPlanes(brush);
  let best = -1, bestD = 0.999;
  planes.forEach((pl, i) => {
    const d = dot(pl.n, n);
    if (d > bestD) { bestD = d; best = i; }
  });
  return best;
}

/** Convex face polygon (ordered verts) for a highlight overlay. Null when degenerate. */
export function facePolygon(brush: Brush, planeIndex: number): V3[] | null {
  const planes = orientedPlanes(brush);
  const pl = planes[planeIndex];
  if (!pl) return null;
  // all hull vertices: every triple-plane intersection inside every plane
  const pts: V3[] = [];
  const raw = brush.planes;
  const eq = raw.map((p) => {
    const n = norm(cross(sub(p.p2, p.p1), sub(p.p3, p.p1)));
    return { n, d: dot(n, p.p1) };
  });
  const solve = (a: number, b: number, c: number): V3 | null => {
    const [A, B, C] = [eq[a], eq[b], eq[c]];
    const det = A.n[0] * (B.n[1] * C.n[2] - B.n[2] * C.n[1])
      - A.n[1] * (B.n[0] * C.n[2] - B.n[2] * C.n[0])
      + A.n[2] * (B.n[0] * C.n[1] - B.n[1] * C.n[0]);
    if (Math.abs(det) < 1e-9) return null;
    const d = [A.d, B.d, C.d];
    const x = (d[0] * (B.n[1] * C.n[2] - B.n[2] * C.n[1]) - A.n[1] * (d[1] * C.n[2] - B.n[2] * d[2]) + A.n[2] * (d[1] * C.n[1] - B.n[1] * d[2])) / det;
    const y = (A.n[0] * (d[1] * C.n[2] - B.n[2] * d[2]) - d[0] * (B.n[0] * C.n[2] - B.n[2] * C.n[0]) + A.n[2] * (B.n[0] * d[2] - d[1] * C.n[0])) / det;
    const z = (A.n[0] * (B.n[1] * d[2] - d[1] * C.n[1]) - A.n[1] * (B.n[0] * d[2] - d[1] * C.n[0]) + d[0] * (B.n[0] * C.n[1] - B.n[1] * C.n[0])) / det;
    return [x, y, z];
  };
  for (let a = 0; a < raw.length; a++)
    for (let b = a + 1; b < raw.length; b++)
      for (let c = b + 1; c < raw.length; c++) {
        const p = solve(a, b, c);
        if (!p) continue;
        if (!planes.every((q) => q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] - q.d <= 0.6)) continue;
        if (Math.abs(pl.n[0] * p[0] + pl.n[1] * p[1] + pl.n[2] * p[2] - pl.d) > 1.0) continue;
        if (!pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.6)) pts.push(p);
      }
  if (pts.length < 3) return null;
  // order around the face centroid
  const c: V3 = [0, 0, 0];
  for (const p of pts) { c[0] += p[0] / pts.length; c[1] += p[1] / pts.length; c[2] += p[2] / pts.length; }
  const ax = Math.abs(pl.n[0]) >= Math.abs(pl.n[1]) && Math.abs(pl.n[0]) >= Math.abs(pl.n[2]) ? 0 : Math.abs(pl.n[1]) >= Math.abs(pl.n[2]) ? 1 : 2;
  const u = (ax + 1) % 3, v = (ax + 2) % 3;
  return pts.slice().sort((a, b) =>
    Math.atan2(a[v] - c[v], a[u] - c[u]) - Math.atan2(b[v] - c[v], b[u] - c[u]));
}
