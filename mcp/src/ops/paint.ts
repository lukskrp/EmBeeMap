// Face painting: retarget brush-face textures (pure project-file op).
// Single-brush mode (index or at-point, optionally one face or one outward
// normal) mirrors the editor Face tool; bulk mode (no brush selector)
// repaints every matching face, e.g. placeholder tops to beach sand.
// Declarative bulk filters (--from, --unpainted, --normal, --region) compose
// so agents paint from query output instead of index lists. World brushes
// only in v1 (trigger/system faces are never bulk-matched unless explicitly
// named via --from).
import { orientedPlanes, facePolygon } from "../../../src/lib/paint";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays, resolveBrushIndex } from "./common";
import { GLOBAL_PLACEHOLDERS, brickTextures } from "./faces";
import { brushBBox, type V3 } from "../../../src/lib/gizmo";

export interface PaintArgs {
  to: string;
  from?: string;
  unpainted?: boolean;
  index?: number;
  at?: V3;
  radius?: number;
  face?: number;
  normal?: V3;
  region?: { min: V3; max: V3 };
}

function norm3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function paintFacesOp(proj: LoadedProject, a: PaintArgs): Record<string, unknown> {
  const to = (a.to ?? "").trim();
  if (!to || /\s/.test(to)) throw new CodedError("USAGE", "--to must be a single shader key (e.g. textures/embeemap_starter/sand)");
  const from = a.from?.trim() || undefined;
  if (from !== undefined && (from === "" || /\s/.test(from))) {
    throw new CodedError("USAGE", "--from must be a single shader key");
  }
  const brushes = proj.file.mapDoc.worldBrushes;
  let targets: number[];
  if (a.index !== undefined) {
    if (!Number.isInteger(a.index) || a.index < 0 || a.index >= brushes.length) {
      throw new CodedError("USAGE", `--index out of range (0..${brushes.length - 1}, got ${a.index})`);
    }
    targets = [a.index];
  } else if (a.at !== undefined) {
    targets = [resolveBrushIndex(brushes, a.at, a.radius ?? 64)];
  } else {
    // Bulk mode: require --from or --unpainted so a bare call can never
    // repaint the map. Region/normal narrow further.
    if (!from && !a.unpainted) throw new CodedError("USAGE", "bulk paint needs --from <shader> and/or --unpainted (single-brush: pass --index or --at)");
    targets = brushes.map((_, i) => i);
  }
  if (a.face !== undefined && (a.normal !== undefined)) {
    throw new CodedError("USAGE", "use one of --face or --normal, not both");
  }
  if (a.face !== undefined && (!Number.isInteger(a.face) || a.face < 0)) {
    throw new CodedError("USAGE", `--face must be a plane index >= 0 (got ${a.face})`);
  }
  const n = a.normal !== undefined ? norm3(a.normal) : null;
  if (n && !Number.isFinite(n[0] + n[1] + n[2])) throw new CodedError("USAGE", "--normal must be three finite numbers");
  if (a.region) {
    const { min, max } = a.region;
    if (!(min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2])) {
      throw new CodedError("USAGE", "--region min must be below max in every axis");
    }
    for (const v of [...min, ...max]) {
      if (!Number.isFinite(v)) throw new CodedError("USAGE", "--region must be six finite numbers");
    }
  }
  const { src } = normalizeEditorArrays(proj.file);
  let brushesTouched = 0;
  let facesPainted = 0;
  const details: { brush: number; faces: number }[] = [];
  for (const bi of targets) {
    const b = brushes[bi];
    if (!b) continue;
    const entry = src[bi];
    const originSet = entry?.brick ? (brickTextures(entry.brick) ?? GLOBAL_PLACEHOLDERS) : GLOBAL_PLACEHOLDERS;
    let planes: { n: V3; d: number }[] | null = null;
    if (n) planes = orientedPlanes(b) as { n: V3; d: number }[];
    const bb = a.region ? brushBBox(b) : null;
    let touched = 0;
    b.planes.forEach((p, pi) => {
      if (a.face !== undefined && pi !== a.face) return;
      if (planes && n) {
        const pl = planes[pi];
        const d = pl.n[0] * n[0] + pl.n[1] * n[1] + pl.n[2] * n[2];
        if (d < 0.999) return;
      }
      if (from !== undefined && p.texture !== from) return;
      if (a.unpainted && !originSet.includes(p.texture)) return;
      if (a.region) {
        const { min, max } = a.region;
        const poly = facePolygon(b, pi);
        let fmin: V3, fmax: V3;
        if (poly && poly.length >= 3) {
          fmin = [Infinity, Infinity, Infinity];
          fmax = [-Infinity, -Infinity, -Infinity];
          for (const v of poly) {
            fmin = [Math.min(fmin[0], v[0]), Math.min(fmin[1], v[1]), Math.min(fmin[2], v[2])];
            fmax = [Math.max(fmax[0], v[0]), Math.max(fmax[1], v[1]), Math.max(fmax[2], v[2])];
          }
        } else if (bb) {
          fmin = [...bb.min] as V3;
          fmax = [...bb.max] as V3;
        } else {
          return;
        }
        const overlaps =
          fmin[0] <= max[0] && fmax[0] >= min[0] &&
          fmin[1] <= max[1] && fmax[1] >= min[1] &&
          fmin[2] <= max[2] && fmax[2] >= min[2];
        if (!overlaps) return;
      }
      if (p.texture !== to) {
        p.texture = to;
        touched++;
      }
    });
    if (touched > 0) {
      brushesTouched++;
      facesPainted += touched;
      if (details.length < 200) details.push({ brush: bi, faces: touched });
    }
  }
  if (facesPainted === 0) {
    throw new CodedError("VALIDATION", "refused: no faces matched (check --from/--unpainted/--face/--normal/--region and the brush selector)");
  }
  return { kind: "paint-faces", brushes: brushesTouched, faces: facesPainted, from: from ?? null, unpainted: a.unpainted === true, to, details, truncated: details.length < brushesTouched };
}
