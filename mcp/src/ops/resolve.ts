// overlap-resolve: shrink-to-touch auto-fix for W108 coplanar shimmer pairs.
// For each same-facing coplanar-overlapping face pair, the younger (higher
// brush index) brush is trimmed along the smallest overlap extent until the
// faces merely touch (opposite-normal contact never z-fights). Runs in rounds
// with a re-scan until clean or the round cap; leftovers (non-axis-aligned
// faces, degenerate results, nested brushes) are reported for manual fix.
// Pure project-file op — deterministic, reviewable, undoable via history.
import type { Brush } from "../../../src/types/entities";
import { findCoplanarPairs } from "../../../src/lib/overlap";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";

export interface ResolveArgs {
  maxRounds?: number;
  /** Fail (VALIDATION) instead of writing when leftovers remain. */
  strict?: boolean;
}

interface Box { min: [number, number, number]; max: [number, number, number] }

/** True when every face normal is axis-aligned (safe for coordinate moves). */
function isAxisAligned(brush: Brush): boolean {
  for (const pl of brush.planes) {
    const p = [pl.p1, pl.p2, pl.p3];
    let nx = 0, ny = 0, nz = 0;
    for (let i = 0; i < 3; i++) {
      const a = p[i], b = p[(i + 1) % 3];
      nx += (a[1] - b[1]) * (a[2] + b[2]);
      ny += (a[2] - b[2]) * (a[0] + b[0]);
      nz += (a[0] - b[0]) * (a[1] + b[1]);
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    if (Math.max(Math.abs(nx / len), Math.abs(ny / len), Math.abs(nz / len)) < 0.9999) return false;
  }
  return true;
}

function brushBox(brush: Brush): Box {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const pl of brush.planes) {
    for (const v of [pl.p1, pl.p2, pl.p3]) {
      if (v[0] < x0) x0 = v[0]; if (v[0] > x1) x1 = v[0];
      if (v[1] < y0) y0 = v[1]; if (v[1] > y1) y1 = v[1];
      if (v[2] < z0) z0 = v[2]; if (v[2] > z1) z1 = v[2];
    }
  }
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}

const AXES = [0, 1, 2] as const;

/** Move one face of an axis-aligned brush; returns false when it would degenerate. */
function shrinkFace(brush: Brush, axis: 0 | 1 | 2, face: "min" | "max", toValue: number): boolean {
  const bb = brushBox(brush);
  const lo = bb.min[axis], hi = bb.max[axis];
  const next = face === "min" ? [toValue, hi] : [lo, toValue];
  if (next[1] - next[0] < 8) return false;
  const edge = face === "min" ? lo : hi;
  for (const pl of brush.planes) {
    for (const v of [pl.p1, pl.p2, pl.p3]) {
      if (Math.abs(v[axis] - edge) < 1e-4) v[axis] = toValue;
    }
  }
  return true;
}

function overlapExtent(aMin: number, aMax: number, bMin: number, bMax: number): number {
  return Math.min(aMax, bMax) - Math.max(aMin, bMin);
}

export interface ResolveResult {
  rounds: number;
  fixed: number;
  leftover: { a: number; b: number; reason: string }[];
}

export function overlapResolveOp(proj: LoadedProject, a: ResolveArgs): Record<string, unknown> {
  const brushes = proj.file.mapDoc.worldBrushes;
  const { tint, src } = normalizeEditorArrays(proj.file);
  const maxRounds = a.maxRounds ?? 10;
  if (!(maxRounds >= 1 && maxRounds <= 50)) throw new CodedError("USAGE", "maxRounds must be 1..50");
  let fixed = 0;
  const seen = new Map<string, string>();
  const keyOf = (x: number, y: number) => (x < y ? `${x}:${y}` : `${y}:${x}`);
  let rounds = 0;
  for (rounds = 0; rounds < maxRounds; rounds++) {
    const pairs = findCoplanarPairs(brushes);
    if (pairs.length === 0) break;
    let progressed = false;
    for (const p of pairs) {
      if (p.a >= brushes.length || p.b >= brushes.length) continue;
      const younger = Math.max(p.a, p.b), older = Math.min(p.a, p.b);
      if (!isAxisAligned(brushes[younger]) || !isAxisAligned(brushes[older])) {
        const k = keyOf(p.a, p.b);
        if (!seen.has(k)) seen.set(k, "non-axis-aligned brush (yawed) — move or delete by hand");
        continue;
      }
      const yb = brushBox(brushes[younger]), ob = brushBox(brushes[older]);
      // Fully nested brush: 100% hidden, safe to delete (either direction).
      const yInO = AXES.every((ax) => yb.min[ax] >= ob.min[ax] - 1e-4 && yb.max[ax] <= ob.max[ax] + 1e-4);
      const oInY = AXES.every((ax) => ob.min[ax] >= yb.min[ax] - 1e-4 && ob.max[ax] <= yb.max[ax] + 1e-4);
      if (yInO || oInY) {
        const drop = yInO ? younger : older;
        brushes.splice(drop, 1);
        tint.splice(drop, 1);
        src.splice(drop, 1);
        fixed++;
        progressed = true;
        break; // indices shifted — rescan
      }
      // Shrink along the smallest in-plane overlap extent. The flagged faces
      // share one plane; trim the younger brush on an in-plane axis.
      const exts = AXES.map((ax) => ({ ax, w: overlapExtent(yb.min[ax], yb.max[ax], ob.min[ax], ob.max[ax]) }));
      exts.sort((m, z) => m.w - z.w);
      let done = false, reason = "no axis-aligned face to trim";
      for (const { ax, w } of exts) {
        if (w <= 1e-4) continue;
        const yMin = yb.min[ax], yMax = yb.max[ax], oMin = ob.min[ax], oMax = ob.max[ax];
        // Candidate target: pull the younger face that lies strictly inside
        // the older brush out to the older boundary (touching, never
        // crossing). Smallest move first.
        const cands: { face: "min" | "max"; to: number; dist: number }[] = [];
        if (yMin > oMin && yMin < oMax) cands.push({ face: "min", to: oMax, dist: oMax - yMin });
        if (yMax > oMin && yMax < oMax) cands.push({ face: "max", to: oMin, dist: yMax - oMin });
        cands.sort((m, z) => m.dist - z.dist);
        for (const c of cands) {
          if (shrinkFace(brushes[younger], ax, c.face, c.to)) { done = true; break; }
          reason = "trim would degenerate the brush (<8u)";
        }
        if (done) break;
        // Fall back: try shrinking the older brush the same way.
        if (oMin > yMin && oMin < yMax && shrinkFace(brushes[older], ax, "min", yMax)) { done = true; break; }
        if (oMax > yMin && oMax < yMax && shrinkFace(brushes[older], ax, "max", yMin)) { done = true; break; }
      }
      if (done) { fixed++; progressed = true; }
      else if (!seen.has(keyOf(p.a, p.b))) seen.set(keyOf(p.a, p.b), reason);
    }
    if (!progressed) break;
  }
  // Re-validate leftovers against final geometry so fixed-as-side-effect
  // pairs don't linger in the report.
  const leftover: ResolveResult["leftover"] = [];
  for (const p of findCoplanarPairs(brushes)) {
    const k = keyOf(p.a, p.b);
    leftover.push({ a: p.a, b: p.b, reason: seen.get(k) ?? "still overlapping after max rounds" });
  }
  if (a.strict && leftover.length > 0) {
    throw new CodedError("VALIDATION", `overlap-resolve: ${leftover.length} pair(s) need manual fix`);
  }
  return { kind: "overlap-resolve", rounds: rounds + 1, fixed, leftover };
}
