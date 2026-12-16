// Gizmo math: pure translate/snap helpers for the Phase-1 move gizmo.
// The viewport maps pointer drags to a delta; the store commits via moveSelected().
// Everything here is headless-testable — see __tests__/gizmo.test.ts.
import type { Brush, EntityInstance } from "../types/entities";
import { patchCentroid, translatePatch } from "./patch";

export type V3 = [number, number, number];

export const SNAP_SIZE = 8;

/** Snap one axis value to the grid. No-op when snapping is off. */
export function snapValue(v: number, size = SNAP_SIZE, enabled = true): number {
  if (!enabled) return v;
  return Math.round(v / size) * size;
}

/** Snap a point per-axis. */
export function snapPoint(p: V3, size = SNAP_SIZE, enabled = true): V3 {
  if (!enabled) return [...p] as V3;
  return [snapValue(p[0], size, true), snapValue(p[1], size, true), snapValue(p[2], size, true)];
}

/** Shift a point by a delta. */
export function translatePoint(p: V3, delta: V3): V3 {
  return [p[0] + delta[0], p[1] + delta[1], p[2] + delta[2]];
}

/**
 * Dominant-axis lock for corner-handle drags. Raw per-axis offsets come from
 * the pointer ray, so a "horizontal" screen drag still carries the other two
 * axes — without a lock the whole block grows vertically too. First nonzero
 * motion picks the axis (ties go X); Shift (free) passes everything through
 * and clears the lock.
 */
export function lockedResizeTotals(
  raw: V3,
  locked: 0 | 1 | 2 | null,
  free: boolean
): { totals: V3; locked: 0 | 1 | 2 | null } {
  if (free) return { totals: [...raw] as V3, locked: null };
  let lk = locked;
  if (lk == null) {
    let best = -1;
    for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
      if (raw[a] !== 0 && (best < 0 || Math.abs(raw[a]) > Math.abs(raw[best as 0 | 1 | 2]))) best = a;
    }
    if (best < 0) return { totals: [0, 0, 0], locked: null };
    lk = best as 0 | 1 | 2;
  }
  const totals: V3 = [0, 0, 0];
  totals[lk] = raw[lk];
  return { totals, locked: lk };
}

/** Deep copy of a brush (duplicate action). */
export function cloneBrush(brush: Brush): Brush {
  const cp = (p: V3): V3 => [p[0], p[1], p[2]];
  return { planes: brush.planes.map((pl) => ({ ...pl, p1: cp(pl.p1), p2: cp(pl.p2), p3: cp(pl.p3) })) };
}

/** Axis-aligned bounds over every plane corner. Null when the brush has no points. */
export function brushBBox(brush: Brush): { min: V3; max: V3 } | null {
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

/** Union bounds over a brush list. Null when empty. */
export function unionBBox(brushes: Brush[]): { min: V3; max: V3 } | null {
  let out: { min: V3; max: V3 } | null = null;
  for (const b of brushes) {
    const bb = brushBBox(b);
    if (!bb) continue;
    if (!out) { out = { min: [...bb.min] as V3, max: [...bb.max] as V3 }; continue; }
    for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
      if (bb.min[a] < out.min[a]) out.min[a] = bb.min[a];
      if (bb.max[a] > out.max[a]) out.max[a] = bb.max[a];
    }
  }
  return out;
}

/** Faces within this distance count as touching (shared with the store's rigid path). */
export const FACE_EPS = 1.0;
/** Brushes at most this thick along the drag axis translate rigidly (walls keep thickness). */
const WALL_MAX_THICK = 64;

function planeCentroid(brush: Brush, planeIndex: number): V3 {
  const pl = brush.planes[planeIndex];
  return [(pl.p1[0] + pl.p2[0] + pl.p3[0]) / 3, (pl.p1[1] + pl.p2[1] + pl.p3[1]) / 3, (pl.p1[2] + pl.p2[2] + pl.p3[2]) / 3];
}

function planeCentroidAxis(brush: Brush, planeIndex: number, axis: 0 | 1 | 2): number {
  return planeCentroid(brush, planeIndex)[axis];
}

function sub3(a: V3, b: V3): V3 { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function cross3(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function norm3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Rotate a point about the Z axis through `pivot` (counterclockwise, degrees). */
export function rotatePointZ(p: V3, pivot: V3, yawDeg: number): V3 {
  const r = yawDeg * Math.PI / 180;
  const c = Math.cos(r), s = Math.sin(r);
  const x = p[0] - pivot[0], y = p[1] - pivot[1];
  return [pivot[0] + x * c - y * s, pivot[1] + x * s + y * c, p[2]];
}

/**
 * Yaw a whole brush about a pivot (radians-free, planes stay planar).
 * Identity (0/360) returns the input untouched. Powers brick rotation and
 * copy-stamp rotation; rotated brushes stay convex-valid.
 */
export function rotateBrushYaw(brush: Brush, pivot: V3, yawDeg: number): Brush {
  if ((((yawDeg % 360) + 360) % 360) === 0) return brush;
  const rot = (p: V3): V3 => rotatePointZ(p, pivot, yawDeg);
  return {
    planes: brush.planes.map((pl) => ({ ...pl, p1: rot(pl.p1), p2: rot(pl.p2), p3: rot(pl.p3) }))
  };
}

/**
 * True when the plane set still encloses volume: some triple-plane intersection
 * lies strictly inside every plane. Catches faces dragged past their opposite.
 */
export function brushHasVolume(brush: Brush): boolean {
  const eq = brush.planes.map((p) => {
    const n = norm3(cross3(sub3(p.p2, p.p1), sub3(p.p3, p.p1)));
    return { n, d: n[0] * p.p1[0] + n[1] * p.p1[1] + n[2] * p.p1[2] };
  });
  // Orient outward (centroid on the negative side), like paint.orientedPlanes.
  const c: V3 = [0, 0, 0];
  let n = 0;
  for (const p of brush.planes) for (const v of [p.p1, p.p2, p.p3]) { c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; n++; }
  if (n) { c[0] /= n; c[1] /= n; c[2] /= n; }
  const oriented = eq.map(({ n: nn, d }) =>
    (nn[0] * c[0] + nn[1] * c[1] + nn[2] * c[2] - d > 0)
      ? { n: [-nn[0], -nn[1], -nn[2]] as V3, d: -d }
      : { n: nn, d });
  const solve = (a: number, b: number, c: number): V3 | null => {
    const [A, B, C] = [eq[a], eq[b], eq[c]];
    const det = A.n[0] * (B.n[1] * C.n[2] - B.n[2] * C.n[1])
      - A.n[1] * (B.n[0] * C.n[2] - B.n[2] * C.n[0])
      + A.n[2] * (B.n[0] * C.n[1] - B.n[1] * C.n[0]);
    if (Math.abs(det) < 1e-9) return null;
    const dd = [A.d, B.d, C.d];
    const x = (dd[0] * (B.n[1] * C.n[2] - B.n[2] * C.n[1]) - A.n[1] * (dd[1] * C.n[2] - B.n[2] * dd[2]) + A.n[2] * (dd[1] * C.n[1] - B.n[1] * dd[2])) / det;
    const y = (A.n[0] * (dd[1] * C.n[2] - B.n[2] * dd[2]) - dd[0] * (B.n[0] * C.n[2] - B.n[2] * C.n[0]) + A.n[2] * (B.n[0] * dd[2] - dd[1] * C.n[0])) / det;
    const z = (A.n[0] * (B.n[1] * dd[2] - dd[1] * C.n[1]) - A.n[1] * (B.n[0] * dd[2] - dd[1] * C.n[0]) + dd[0] * (B.n[0] * C.n[1] - B.n[1] * C.n[0])) / det;
    return [x, y, z];
  };
  const pts: V3[] = [];
  for (let a = 0; a < eq.length; a++)
    for (let b = a + 1; b < eq.length; b++)
      for (let c = b + 1; c < eq.length; c++) {
        const p = solve(a, b, c);
        if (!p) continue;
        // Loose pass: on-or-inside every plane (vertices sit exactly ON theirs).
        if (oriented.every((q) => q.n[0] * p[0] + q.n[1] * p[1] + q.n[2] * p[2] - q.d <= 1e-6)) pts.push(p);
      }
  if (!pts.length) return false;
  // The vertex average of a real volume is strictly interior; of a flat/empty
  // set it sits on (or outside) a plane.
  const mid: V3 = [0, 0, 0];
  for (const p of pts) { mid[0] += p[0] / pts.length; mid[1] += p[1] / pts.length; mid[2] += p[2] / pts.length; }
  return oriented.every((q) => q.n[0] * mid[0] + q.n[1] * mid[1] + q.n[2] * mid[2] - q.d <= -1e-9);
}

/** Trailing faces of thin boundary brushes (the faces spanning slabs must follow). */
export function collectFollows(
  brushes: Brush[],
  sel: { min: V3; max: V3 },
  axis: 0 | 1 | 2,
  face: number
): number[] {
  const maxSide = Math.abs(face - sel.max[axis]) <= FACE_EPS;
  const minSide = Math.abs(face - sel.min[axis]) <= FACE_EPS;
  if (!maxSide && !minSide) return [];
  const out = new Set<number>();
  for (const b of brushes) {
    const bb = brushBBox(b);
    if (!bb) continue;
    const touches = maxSide ? Math.abs(bb.max[axis] - face) <= FACE_EPS : Math.abs(bb.min[axis] - face) <= FACE_EPS;
    if (!touches || bb.max[axis] - bb.min[axis] > WALL_MAX_THICK) continue;
    out.add(maxSide ? bb.min[axis] : bb.max[axis]);
  }
  return [...out];
}

/**
 * Thickness-preserving resize of ONE brush. `follows` carries trailing faces of
 * moved walls (see {@link resizeBrushes}); pass [] for standalone behavior.
 */
export function resizeBrush(
  brush: Brush,
  sel: { min: V3; max: V3 },
  axis: 0 | 1 | 2,
  face: number,
  delta: number,
  follows: number[] = []
): Brush {
  if (delta === 0) return brush;
  const maxSide = Math.abs(face - sel.max[axis]) <= FACE_EPS;
  const minSide = Math.abs(face - sel.min[axis]) <= FACE_EPS;
  if (!maxSide && !minSide) return brush;
  const target = face + delta;
  const bb = brushBBox(brush);
  if (!bb) return brush;
  const extent = bb.max[axis] - bb.min[axis];
  const touches = maxSide ? Math.abs(bb.max[axis] - face) <= FACE_EPS : Math.abs(bb.min[axis] - face) <= FACE_EPS;
  const at = (c: number, v: number) => Math.abs(c - v) <= FACE_EPS;
  const hits = (c: number) => at(c, face) || follows.some((f) => at(c, f));
  if (!touches && !brush.planes.some((_, pi) => hits(planeCentroidAxis(brush, pi, axis)))) return brush;
  if (extent <= WALL_MAX_THICK) {
    const d: V3 = [0, 0, 0];
    d[axis] = delta;
    return translateBrush(brush, d); // wall or attached trim: rigid, thickness kept
  }
  // Slab: stretch — snap matching planes to the new face position.
  const planes = brush.planes.map((pl, pi) => {
    const c = planeCentroidAxis(brush, pi, axis);
    if (!hits(c)) return pl;
    const s = target - c;
    const mv = (p: V3): V3 => { const q: V3 = [p[0], p[1], p[2]]; q[axis] += s; return q; };
    return { ...pl, p1: mv(pl.p1), p2: mv(pl.p2), p3: mv(pl.p3) };
  });
  return { planes };
}

/**
 * Room-aware resize of a brush set against a shared selection bbox.
 * Dragging the max (`face` == sel.max) or min (`face` == sel.min) face by `delta`:
 * thin brushes (<=64u) touching the dragged face translate rigidly as whole walls
 * (thickness preserved) and their trailing faces are recorded; spanning brushes
 * stretch (planes on the dragged face snap to the new face, planes on a moved
 * wall's trailing face follow it so rooms stay sealed); attached trim rides along;
 * interior brushes are untouched. All shifts are rigid per-plane translations, so
 * results stay convex-valid. Returns the input array untouched (same refs) when
 * nothing applies or any touched brush would lose its volume.
 */
export function resizeBrushes(
  brushes: Brush[],
  sel: { min: V3; max: V3 },
  axis: 0 | 1 | 2,
  face: number,
  delta: number
): Brush[] {
  if (delta === 0) return brushes;
  const maxSide = Math.abs(face - sel.max[axis]) <= FACE_EPS;
  const minSide = Math.abs(face - sel.min[axis]) <= FACE_EPS;
  if (!maxSide && !minSide) return brushes;
  const follows = collectFollows(brushes, sel, axis, face);
  const out = brushes.map((b) => resizeBrush(b, sel, axis, face, delta, follows));
  if (!out.some((b, i) => b !== brushes[i])) return brushes;
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== brushes[i] && !brushHasVolume(out[i])) return brushes;
  }
  return out;
}

/** Shift every plane corner of a brush by a delta (new object, input untouched). */
export function translateBrush(brush: Brush, delta: V3): Brush {
  if (delta[0] === 0 && delta[1] === 0 && delta[2] === 0) return brush;
  const move = (p: V3): V3 => [p[0] + delta[0], p[1] + delta[1], p[2] + delta[2]];
  return {
    planes: brush.planes.map((pl) => ({ ...pl, p1: move(pl.p1), p2: move(pl.p2), p3: move(pl.p3) }))
  };
}

/** Average of every UNIQUE plane corner — the visual center of a brush. */
export function brushCentroid(brush: Brush): V3 | null {
  const uniq: V3[] = [];
  const seen = (p: V3) => uniq.some((q) => Math.abs(q[0] - p[0]) < 1e-6 && Math.abs(q[1] - p[1]) < 1e-6 && Math.abs(q[2] - p[2]) < 1e-6);
  for (const p of brush.planes) {
    for (const v of [p.p1, p.p2, p.p3]) if (!seen(v)) uniq.push(v);
  }
  if (!uniq.length) return null;
  let x = 0, y = 0, z = 0;
  for (const v of uniq) { x += v[0] / uniq.length; y += v[1] / uniq.length; z += v[2] / uniq.length; }
  return [x, y, z];
}

/**
 * Where the gizmo sits for one entity: its origin, else the centroid of its
 * first brush (brush entities like trigger_once often have no origin).
 */
export function entityAnchor(e: EntityInstance): V3 | null {
  if (e.origin) return [...e.origin] as V3;
  if (e.brushes?.length) return brushCentroid(e.brushes[0]);
  if (e.patches?.length) return patchCentroid(e.patches[0]!);
  const f = e.fields["origin"];
  if (typeof f === "string") {
    const p = f.trim().split(/\s+/).map(Number);
    if (p.length === 3 && p.every(Number.isFinite)) return [p[0], p[1], p[2]];
  }
  return null;
}

/** Gizmo home = average of member anchors (ignores anchorless entities). */
export function selectionCenter(entities: EntityInstance[], ids: string[]): V3 | null {
  const pts: V3[] = [];
  for (const id of ids) {
    const e = entities.find((x) => x.id === id);
    if (!e) continue;
    const a = entityAnchor(e);
    if (a) pts.push(a);
  }
  if (!pts.length) return null;
  const c: V3 = [0, 0, 0];
  for (const p of pts) { c[0] += p[0] / pts.length; c[1] += p[1] / pts.length; c[2] += p[2] / pts.length; }
  return c;
}

function formatOrigin(o: V3): string {
  const f = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));
  return `${f(o[0])} ${f(o[1])} ${f(o[2])}`;
}

/**
 * Move a set of entities by a delta. Point entities shift `origin` (array +
 * `fields.origin` string, kept in sync); brush entities shift every brush.
 * Returns a new array (input untouched). Zero delta returns the input as-is.
 */
export function moveEntities(entities: EntityInstance[], ids: string[], delta: V3): EntityInstance[] {
  if (delta[0] === 0 && delta[1] === 0 && delta[2] === 0) return entities;
  const set = new Set(ids);
  let touched = false;
  const out = entities.map((e) => {
    if (!set.has(e.id)) return e;
    touched = true;
    const next: EntityInstance = { ...e };
    if (e.origin) {
      const o = translatePoint(e.origin, delta);
      next.origin = o;
      next.fields = { ...e.fields, origin: formatOrigin(o) };
    }
    if (e.brushes?.length) {
      next.brushes = e.brushes.map((b) => translateBrush(b, delta));
    }
    if (e.patches?.length) {
      next.patches = e.patches.map((p) => translatePatch(p, delta));
    }
    return next;
  });
  return touched ? out : entities;
}
