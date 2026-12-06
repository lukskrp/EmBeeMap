// Layout verbs for existing world brushes: align + distribute.
// Selection is declarative (region overlap, face texture, origin brick —
// at least one required; raw indices are never passed between calls) and
// moves translate brushes rigidly (yawed brushes move, never stretch),
// exactly like move-brush: moves never block on overlap.
import { brushBBox, translateBrush, type V3 } from "../../../src/lib/gizmo";
import type { Brush } from "../../../src/types/entities";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays, resolveBrushIndex } from "./common";

export interface BrushSelection {
  at?: V3;
  radius?: number;
  region?: { min: V3; max: V3 };
  texture?: string;
  origin?: string;
}

function resolveSelection(
  brushes: Brush[],
  src: ({ brick: string | null; yaw: number } | null)[],
  a: BrushSelection,
  verb: string
): number[] {
  if (a.at !== undefined) return [resolveBrushIndex(brushes, a.at, a.radius ?? 64)];
  if (a.region === undefined && a.texture === undefined && a.origin === undefined) {
    throw new CodedError("USAGE", `${verb} needs a selector: --region, --texture, or --origin (bulk moves without one are refused)`);
  }
  if (a.region) {
    const { min, max } = a.region;
    if (!(min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2])) {
      throw new CodedError("USAGE", "--region min must be below max in every axis");
    }
    for (const v of [...min, ...max]) {
      if (!Number.isFinite(v)) throw new CodedError("USAGE", "--region must be six finite numbers");
    }
  }
  const out: number[] = [];
  brushes.forEach((b, bi) => {
    const bb = brushBBox(b);
    if (!bb) return;
    if (a.region) {
      const { min, max } = a.region;
      const overlaps =
        bb.min[0] <= max[0] && bb.max[0] >= min[0] &&
        bb.min[1] <= max[1] && bb.max[1] >= min[1] &&
        bb.min[2] <= max[2] && bb.max[2] >= min[2];
      if (!overlaps) return;
    }
    if (a.texture !== undefined && !b.planes.some((p) => p.texture === a.texture)) return;
    if (a.origin !== undefined && src[bi]?.brick !== a.origin) return;
    out.push(bi);
  });
  if (out.length === 0) {
    throw new CodedError("VALIDATION", `refused: no brushes matched the ${verb} selector`);
  }
  return out.sort((x, y) => x - y);
}

function keyOf(bb: { min: V3; max: V3 }, axis: 0 | 1, edge: "min" | "max" | "center"): number {
  if (edge === "min") return axis === 0 ? bb.min[0] : bb.min[1];
  if (edge === "max") return axis === 0 ? bb.max[0] : bb.max[1];
  return axis === 0 ? (bb.min[0] + bb.max[0]) / 2 : (bb.min[1] + bb.max[1]) / 2;
}

export function alignBrushesOp(
  proj: LoadedProject,
  a: BrushSelection & { axis: "x" | "y"; edge: "min" | "max" | "center"; to?: number }
): Record<string, unknown> {
  const axis = a.axis === "x" ? 0 : a.axis === "y" ? 1 : (() => { throw new CodedError("USAGE", "--axis must be x or y"); })();
  if (a.edge !== "min" && a.edge !== "max" && a.edge !== "center") {
    throw new CodedError("USAGE", "--edge must be min, max, or center");
  }
  if (a.to !== undefined && !Number.isFinite(a.to)) throw new CodedError("USAGE", "--to must be a number");
  const { src } = normalizeEditorArrays(proj.file);
  const brushes = proj.file.mapDoc.worldBrushes;
  const targets = resolveSelection(brushes, src, a, "align");
  const keys = targets.map((bi) => {
    const bb = brushBBox(brushes[bi]);
    if (!bb) throw new CodedError("USAGE", `brush #${bi} has no bounds`);
    return keyOf(bb, axis as 0 | 1, a.edge as "min" | "max" | "center");
  });
  const target = a.to ?? (a.edge === "min" ? Math.min(...keys) : a.edge === "max" ? Math.max(...keys) : keys.reduce((s, k) => s + k, 0) / keys.length);
  const details: { brush: number; by: V3 }[] = [];
  let moved = 0;
  targets.forEach((bi, i) => {
    const d = Math.round((target - keys[i]) * 10) / 10;
    if (d !== 0) {
      const delta: V3 = axis === 0 ? [d, 0, 0] : [0, d, 0];
      proj.file.mapDoc.worldBrushes[bi] = translateBrush(brushes[bi], delta);
      moved++;
    }
    details.push({ brush: bi, by: axis === 0 ? [Math.round((target - keys[i]) * 10) / 10, 0, 0] : [0, Math.round((target - keys[i]) * 10) / 10, 0] });
  });
  return { kind: "align-brushes", axis: a.axis, edge: a.edge, to: Math.round(target * 10) / 10, brushes: targets.length, moved, details };
}

export function distributeBrushesOp(
  proj: LoadedProject,
  a: BrushSelection & { axis: "x" | "y"; mode: "center" | "edge" }
): Record<string, unknown> {
  const axis = a.axis === "x" ? 0 : a.axis === "y" ? 1 : (() => { throw new CodedError("USAGE", "--axis must be x or y"); })();
  if (a.mode !== "center" && a.mode !== "edge") {
    throw new CodedError("USAGE", "--mode must be center or edge");
  }
  const { src } = normalizeEditorArrays(proj.file);
  const brushes = proj.file.mapDoc.worldBrushes;
  const targets = resolveSelection(brushes, src, a, "distribute");
  if (targets.length < 3) {
    throw new CodedError("VALIDATION", `refused: distribute needs at least 3 brushes (matched ${targets.length})`);
  }
  const items = targets.map((bi) => {
    const bb = brushBBox(brushes[bi]);
    if (!bb) throw new CodedError("USAGE", `brush #${bi} has no bounds`);
    return { bi, bb };
  }).sort((x, y) => {
    const cx = axis === 0 ? (x.bb.min[0] + x.bb.max[0]) / 2 : (x.bb.min[1] + x.bb.max[1]) / 2;
    const cy = axis === 0 ? (y.bb.min[0] + y.bb.max[0]) / 2 : (y.bb.min[1] + y.bb.max[1]) / 2;
    return cx - cy;
  });
  const first = items[0], last = items[items.length - 1];
  const details: { brush: number; by: V3 }[] = [];
  let moved = 0;
  if (a.mode === "center") {
    const c0 = axis === 0 ? (first.bb.min[0] + first.bb.max[0]) / 2 : (first.bb.min[1] + first.bb.max[1]) / 2;
    const c1 = axis === 0 ? (last.bb.min[0] + last.bb.max[0]) / 2 : (last.bb.min[1] + last.bb.max[1]) / 2;
    const step = (c1 - c0) / (items.length - 1);
    items.forEach((it, i) => {
      const c = axis === 0 ? (it.bb.min[0] + it.bb.max[0]) / 2 : (it.bb.min[1] + it.bb.max[1]) / 2;
      const d = Math.round((c0 + i * step - c) * 10) / 10;
      if (d !== 0) {
        const delta: V3 = axis === 0 ? [d, 0, 0] : [0, d, 0];
        proj.file.mapDoc.worldBrushes[it.bi] = translateBrush(brushes[it.bi], delta);
        moved++;
      }
      details.push({ brush: it.bi, by: axis === 0 ? [Math.round((c0 + i * step - c) * 10) / 10, 0, 0] : [0, Math.round((c0 + i * step - c) * 10) / 10, 0] });
    });
  } else {
    const lo = axis === 0 ? first.bb.min[0] : first.bb.min[1];
    const hi = axis === 0 ? last.bb.max[0] : last.bb.max[1];
    const sizes = items.map((it) => axis === 0 ? it.bb.max[0] - it.bb.min[0] : it.bb.max[1] - it.bb.min[1]);
    const total = sizes.reduce((s, n) => s + n, 0);
    const gap = (hi - lo - total) / (items.length - 1);
    let cursor = lo;
    items.forEach((it, i) => {
      const cur = axis === 0 ? it.bb.min[0] : it.bb.min[1];
      const d = Math.round((cursor - cur) * 10) / 10;
      if (d !== 0) {
        const delta: V3 = axis === 0 ? [d, 0, 0] : [0, d, 0];
        proj.file.mapDoc.worldBrushes[it.bi] = translateBrush(brushes[it.bi], delta);
        moved++;
      }
      details.push({ brush: it.bi, by: axis === 0 ? [d, 0, 0] : [0, d, 0] });
      cursor += sizes[i] + gap;
    });
  }
  return { kind: "distribute-brushes", axis: a.axis, mode: a.mode, brushes: targets.length, moved, details };
}
