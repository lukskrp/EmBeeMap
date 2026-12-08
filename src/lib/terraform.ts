// Terraform sculpting math: raise / lower / smooth / flatten the tops of
// ground slabs (pure, headless-testable). The editor maps pointer strokes to
// these plans; the store commits them.
//
// Brushes stay convex and planar throughout: only the outward +Z top face
// moves, straight up or down, so every side plane keeps facing the same way
// and q3map2 compiles the result exactly like a hand-placed slab. Yawed
// (diamond) tiles work: yaw about Z never tilts the top face.
import type { Brush } from "../types/entities";
import { brushBBox } from "./gizmo";
import { facePolygon, orientedPlanes } from "./paint";

export type V3 = [number, number, number];

export type TerraformMode = "raise" | "lower" | "smooth" | "flatten" | "slope";
export type TerraformFalloff = "linear" | "smooth";

// Maximum top-plane gradient the slope stitcher will write (≈63°). Steeper
// fits are scaled back to this — near-vertical tops make sliver brushes,
// and anything steeper reads as a cliff (keep the step).
export const MAX_SLOPE_GRADIENT = 2;

export interface TerraformCell {
  /** World-brush index the plan was computed against (re-resolve before committing). */
  index: number;
  curZ: number;
  newZ: number;
  /** 0..1 falloff weight at the brush top-center. */
  weight: number;
  /** Horizontal distance from the stroke center to the top-center. */
  dist: number;
  /** Fitted top-plane corners for slope mode (absent = uniform height shift). */
  top?: [V3, V3, V3];
}

export interface TerraformPlan {
  center: [number, number];
  radius: number;
  mode: TerraformMode;
  /** Max vertical delta per stamp (raise/lower/smooth clamp). Ignored by flatten. */
  strength: number;
  falloff: TerraformFalloff;
  /** Brushes taller than this are left alone (walls, pillars, houses). */
  maxSlab?: number;
  /** Flatten target height (required for flatten). */
  targetHeight?: number;
  /** Grid snap for resulting heights. */
  snap?: number;
  /** Minimum slab thickness after lowering. */
  minThickness?: number;
}

export const TERRAFORM_DEFAULTS = {
  strength: 16,
  radius: 256,
  tile: 256,
  maxSlab: 64,
  minThickness: 8,
  snap: 8,
} as const;

/** Outward +Z-ish face index, or -1 when the brush has no upward face.
 * The threshold is deliberately generous (not just horizontal): stitched
 * slopes stay sculptable, while walls (side faces, z ≈ 0) stay out. */
export function topFaceIndex(brush: Brush): number {
  const planes = orientedPlanes(brush);
  let best = -1, bestZ = 0.3;
  for (let i = 0; i < planes.length; i++) {
    if (planes[i].n[2] > bestZ) { bestZ = planes[i].n[2]; best = i; }
  }
  return best;
}

/** Top-face center (XY) and mean height, or null when unmeasurable. */
export function topCenter(brush: Brush): { center: [number, number]; z: number } | null {
  const idx = topFaceIndex(brush);
  if (idx < 0) return null;
  const poly = facePolygon(brush, idx);
  if (!poly || poly.length < 3) return null;
  let x = 0, y = 0, z = 0;
  for (const p of poly) {
    x += p[0] / poly.length;
    y += p[1] / poly.length;
    z += p[2] / poly.length;
  }
  if (![x, y, z].every(Number.isFinite)) return null;
  return { center: [x, y], z };
}

/** Return a copy with the top face moved to absolute height newZ (tilt preserved). */
export function setTopHeight(brush: Brush, newZ: number): Brush {
  const idx = topFaceIndex(brush);
  if (idx < 0) return brush;
  const plane = brush.planes[idx];
  const cur = (plane.p1[2] + plane.p2[2] + plane.p3[2]) / 3;
  const d = newZ - cur;
  if (Math.abs(d) < 1e-9) return brush;
  return {
    planes: brush.planes.map((p, pi) => pi !== idx ? p : {
      ...p,
      p1: [p.p1[0], p.p1[1], p.p1[2] + d],
      p2: [p.p2[0], p.p2[1], p.p2[2] + d],
      p3: [p.p3[0], p.p3[1], p.p3[2] + d],
    })
  };
}

function falloffWeight(kind: TerraformFalloff, dist: number, radius: number): number {
  if (radius <= 0) return dist <= 0 ? 1 : 0;
  if (dist >= radius) return 0;
  const t = dist / radius;
  return kind === "linear" ? 1 - t : 0.5 * (1 + Math.cos(Math.PI * t));
}

function pointInPoly2D(x: number, y: number, poly: V3[]): boolean {
  // On-edge counts as inside (touching is supported): check segments first,
  // since the ray cast below skips horizontal edges outright.
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const cross = (x - xi) * (yj - yi) - (y - yi) * (xj - xi);
    if (Math.abs(cross) > 1e-9) continue;
    if (x < Math.min(xi, xj) - 1e-9 || x > Math.max(xi, xj) + 1e-9) continue;
    if (y < Math.min(yi, yj) - 1e-9 || y > Math.max(yi, yj) + 1e-9) continue;
    return true;
  }
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi === yj) continue;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Top plane as z = ax + by + c (outward normal has +z), or null. */
function topPlaneEquation(brush: Brush): { a: number; b: number; c: number } | null {
  const idx = topFaceIndex(brush);
  if (idx < 0) return null;
  const planes = orientedPlanes(brush);
  const n = planes[idx].n;
  if (n[2] <= 1e-6) return null;
  const d = planes[idx].d;
  return { a: -n[0] / n[2], b: -n[1] / n[2], c: d / n[2] };
}

/**
 * Weighted least-squares fit of z = ax + by + c. Null when degenerate
 * (then the caller falls back to a flat plane at the weighted mean).
 */
function fitPlane(pts: Array<{ x: number; y: number; z: number; w: number }>): { a: number; b: number; c: number } | null {
  let Sxx = 0, Sxy = 0, Sx = 0, Syy = 0, Sy = 0, Sw = 0, Sxz = 0, Syz = 0, Sz = 0;
  for (const p of pts) {
    const w = p.w;
    Sw += w; Sx += w * p.x; Sy += w * p.y; Sz += w * p.z;
    Sxx += w * p.x * p.x; Sxy += w * p.x * p.y; Syy += w * p.y * p.y;
    Sxz += w * p.x * p.z; Syz += w * p.y * p.z;
  }
  const det =
    Sxx * (Syy * Sw - Sy * Sy) -
    Sxy * (Sxy * Sw - Sy * Sx) +
    Sx * (Sxy * Sy - Syy * Sx);
  if (!Number.isFinite(det) || Math.abs(det) < 1e-9) return null;
  const detA =
    Sxz * (Syy * Sw - Sy * Sy) -
    Sxy * (Syz * Sw - Sy * Sz) +
    Sx * (Syz * Sy - Syy * Sz);
  const detB =
    Sxx * (Syz * Sw - Sy * Sz) -
    Sxz * (Sxy * Sw - Sy * Sx) +
    Sx * (Sxy * Sz - Syz * Sx);
  const detC =
    Sxx * (Syy * Sz - Syz * Sy) -
    Sxy * (Sxy * Sz - Syz * Sx) +
    Sxz * (Sxy * Sy - Syy * Sx);
  const a = detA / det, b = detB / det, c = detC / det;
  if (![a, b, c].every(Number.isFinite)) return null;
  return { a, b, c };
}

/**
 * Plan one sculpt stamp: which brushes move and to what height. Pure —
 * callers re-resolve indices, then validate (volume + overlap) on commit.
 */
export function planTerraformStroke(brushes: Brush[], plan: TerraformPlan): TerraformCell[] {
  const snap = plan.snap ?? TERRAFORM_DEFAULTS.snap;
  const maxSlab = plan.maxSlab ?? TERRAFORM_DEFAULTS.maxSlab;
  const minThickness = plan.minThickness ?? TERRAFORM_DEFAULTS.minThickness;
  const snapZ = (v: number): number => Math.round(v / snap) * snap;
  interface Elig {
    index: number; curZ: number; minZ: number;
    center: [number, number]; poly: V3[]; eq: { a: number; b: number; c: number };
  }
  const elig: Elig[] = [];
  for (let i = 0; i < brushes.length; i++) {
    const b = brushes[i];
    if (topFaceIndex(b) < 0) continue;
    const bb = brushBBox(b);
    if (!bb) continue;
    if (bb.max[2] - bb.min[2] > maxSlab) continue;
    const idx = topFaceIndex(b);
    const poly = facePolygon(b, idx);
    if (!poly || poly.length < 3) continue;
    const eq = topPlaneEquation(b);
    if (!eq) continue;
    let x = 0, y = 0, z = 0;
    for (const v of poly) { x += v[0] / poly.length; y += v[1] / poly.length; z += v[2] / poly.length; }
    elig.push({ index: i, curZ: z, minZ: bb.min[2], center: [x, y], poly, eq });
  }
  type Cand = Elig & { dist: number; weight: number };
  const cands: Cand[] = [];
  for (const e of elig) {
    const dist = Math.hypot(e.center[0] - plan.center[0], e.center[1] - plan.center[1]);
    if (dist > plan.radius) continue;
    const weight = falloffWeight(plan.falloff, dist, plan.radius);
    if (weight <= 0) continue;
    cands.push({ ...e, dist, weight });
  }
  if (!cands.length) return [];
  const clampTop = (c: { minZ: number }, z: number): number => {
    const floored = Math.max(z, c.minZ + minThickness);
    return snapZ(floored);
  };
  const out: TerraformCell[] = [];
  if (plan.mode === "flatten") {
    if (plan.targetHeight === undefined || !Number.isFinite(plan.targetHeight)) return [];
    const target = snapZ(plan.targetHeight);
    for (const c of cands) {
      const newZ = Math.max(target, c.minZ + minThickness);
      if (Math.abs(newZ - c.curZ) < 1e-9) continue;
      out.push({ index: c.index, curZ: c.curZ, newZ, weight: c.weight, dist: c.dist });
    }
    return out;
  }
  if (plan.mode === "smooth") {
    let sw = 0, sz = 0;
    for (const c of cands) { sw += c.weight; sz += c.weight * c.curZ; }
    if (sw <= 0) return [];
    const mean = sz / sw;
    for (const c of cands) {
      const step = Math.max(-plan.strength, Math.min(plan.strength, mean - c.curZ));
      const newZ = clampTop(c, c.curZ + step);
      if (Math.abs(newZ - c.curZ) < 1e-9) continue;
      out.push({ index: c.index, curZ: c.curZ, newZ, weight: c.weight, dist: c.dist });
    }
    return out;
  }
  if (plan.mode === "slope") {
    // Stitch each tile's top plane to its neighbors: fit z = ax + by + c
    // through the tile center (anchored) plus the four edge midpoints, using
    // each neighbor's top height where a neighbor exists. The fit is
    // blended by falloff and capped in gradient, and stays a single plane,
    // so every brush remains convex.
    for (const c of cands) {
      const bb = brushBBox(brushes[c.index]);
      if (!bb) continue;
      const midX = (bb.min[0] + bb.max[0]) / 2;
      const midY = (bb.min[1] + bb.max[1]) / 2;
      const edges: Array<[number, number]> = [
        [midX, bb.max[1]], [midX, bb.min[1]], [bb.max[0], midY], [bb.min[0], midY],
      ];
      const pts: Array<{ x: number; y: number; z: number; w: number }> = [
        { x: c.center[0], y: c.center[1], z: c.curZ, w: 2 },
      ];
      for (const [ex, ey] of edges) {
        let z: number | null = null;
        for (const o of elig) {
          if (o.index === c.index) continue;
          if (pointInPoly2D(ex, ey, o.poly)) {
            z = o.eq.a * ex + o.eq.b * ey + o.eq.c;
            break;
          }
        }
        if (z === null) {
          // Boundary edge: hold the tile's own current height there.
          z = c.eq.a * ex + c.eq.b * ey + c.eq.c;
        }
        pts.push({ x: ex, y: ey, z, w: 1 });
      }
      let fit = fitPlane(pts);
      if (!fit) {
        const mean = pts.reduce((s, p) => s + p.z * p.w, 0) / pts.reduce((s, p) => s + p.w, 0);
        fit = { a: 0, b: 0, c: mean };
      }
      // Cap the gradient (re-anchored through the weighted centroid).
      const grad = Math.hypot(fit.a, fit.b);
      if (grad > MAX_SLOPE_GRADIENT && grad > 0) {
        const k = MAX_SLOPE_GRADIENT / grad;
        fit.a *= k;
        fit.b *= k;
        let wx = 0, wy = 0, wz = 0, ww = 0;
        for (const p of pts) { wx += p.w * p.x; wy += p.w * p.y; wz += p.w * p.z; ww += p.w; }
        fit.c = (wz - fit.a * wx - fit.b * wy) / ww;
      }
      // New corners from the tile's own top-plane points (same XZ footprint).
      const src = brushes[c.index].planes[topFaceIndex(brushes[c.index])];
      const raw = [src.p1, src.p2, src.p3].map(([px, py]) => fit.a * px + fit.b * py + fit.c);
      // Never invert the brush: lift the fitted plane so its lowest corner
      // sits on the slab bottom (thin wedges still pass volume checks).
      const lift = Math.max(0, c.minZ - Math.min(...raw));
      const corners = raw.map((fz) => {
        const blended = c.curZ + (fz + lift - c.curZ) * c.weight;
        const step = Math.max(-plan.strength, Math.min(plan.strength, blended - c.curZ));
        return snapZ(c.curZ + step);
      });
      const dz = corners.map((z, i) => z - [src.p1, src.p2, src.p3][i][2]);
      if (dz.every((d) => Math.abs(d) < 0.5)) continue;
      out.push({
        index: c.index,
        curZ: c.curZ,
        newZ: Math.round(corners.reduce((s, v) => s + v, 0) / corners.length * 10) / 10,
        weight: c.weight,
        dist: c.dist,
        top: [
          [src.p1[0], src.p1[1], corners[0]],
          [src.p2[0], src.p2[1], corners[1]],
          [src.p3[0], src.p3[1], corners[2]],
        ],
      });
    }
    return out;
  }
  const dir = plan.mode === "raise" ? 1 : -1;
  for (const c of cands) {
    const newZ = clampTop(c, c.curZ + dir * plan.strength * c.weight);
    if (Math.abs(newZ - c.curZ) < 1e-9) continue;
    out.push({ index: c.index, curZ: c.curZ, newZ, weight: c.weight, dist: c.dist });
  }
  return out;
}

/**
 * Why did a sculpt stamp change nothing? Pure — the viewport toasts the
 * answer instead of stamping silently. hitWorld is the directly-hit
 * world-brush index (null when the stroke hit nothing pickable), hitEntity
 * when an entity brush was hit (terraform only sculpts world slabs).
 */
export function terraformEmptyReason(args: {
  brushes: Brush[];
  center: [number, number];
  radius: number;
  maxSlab: number;
  mode: TerraformMode;
  hitWorld: number | null;
  hitEntity: boolean;
}): string {
  const { brushes, center, radius, maxSlab, mode, hitWorld } = args;
  if (args.hitEntity && hitWorld == null) {
    return "entity brushes can't be sculpted — terraform works on world ground slabs";
  }
  if (hitWorld == null || !brushes[hitWorld]) {
    return "no solid under the cursor — click or drag across a ground slab";
  }
  const b = brushes[hitWorld];
  if (topFaceIndex(b) < 0) {
    return "that brush has no upward face — terraform sculpts tops only";
  }
  const bb = brushBBox(b);
  const h = bb ? bb.max[2] - bb.min[2] : 0;
  if (h > maxSlab) {
    return `that solid is ${Math.round(h)}u tall — Max slab H is ${Math.round(maxSlab)} (raise it or enable Tall solids)`;
  }
  const tc = topCenter(b);
  if (tc && Math.hypot(tc.center[0] - center[0], tc.center[1] - center[1]) > radius) {
    return "that solid's middle is outside the stamp radius — widen radius or work nearer its middle";
  }
  switch (mode) {
    case "flatten":
      return "tile already at the flatten height — nothing to level";
    case "smooth":
      return "tiles already at the local mean — nothing to relax";
    case "slope":
      return "slope needs 2+ neighboring tiles to stitch a ramp";
    default:
      return "step too small to move an 8u grid step at this falloff — raise step or stamp nearer a tile middle";
  }
}
