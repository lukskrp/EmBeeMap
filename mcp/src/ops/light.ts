// Read-only light coverage estimate: sample walkable tops on a grid at eye
// height and rank the dimmest cells. This is a distance heuristic, NOT a
// radiosity compile: level = ambient + sum(I / (1 + (d/160)^2)) over point
// lights, with NO occlusion/shadowing. It finds pockets far from any light
// (unlit rooms, dead corners), not shadowed nooks. Always read the summary
// distribution (min/p10/median/max) alongside the below-threshold findings.
import type { V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";
import { walkTops, inPoly2D } from "./support";

export interface LightScanArgs {
  spacing?: number;
  eye?: number;
  dark?: number;
  minArea?: number;
  region?: { min: V3; max: V3 };
  limit?: number;
}

export interface DarkCell {
  at: V3;
  level: number;
  nearestLight: number | null;
  nearestBrush: number | null;
}

const FALL = 160;
const MAX_SAMPLES = 20000;

export function lightScanOp(proj: LoadedProject, a: LightScanArgs): Record<string, unknown> {
  const spacing = a.spacing ?? 128;
  if (!Number.isFinite(spacing) || spacing < 8 || spacing > 4096) {
    throw new CodedError("USAGE", `--spacing must be 8..4096 (got ${a.spacing})`);
  }
  const eye = a.eye ?? 64;
  if (!Number.isFinite(eye) || eye < 0 || eye > 1024) {
    throw new CodedError("USAGE", `--eye must be 0..1024 (got ${a.eye})`);
  }
  const minArea = a.minArea ?? 256;
  if (!Number.isFinite(minArea) || minArea < 0) {
    throw new CodedError("USAGE", `--min-area must be >= 0 (got ${a.minArea})`);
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
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  normalizeEditorArrays(proj.file);
  const ambient = Number(proj.file.mapDoc.worldspawn?.["ambient"] ?? 0) || 0;
  const lights: { at: V3; intensity: number }[] = [];
  for (const e of proj.file.mapDoc.entities) {
    if (e.classname !== "light") continue;
    const o: V3 = e.origin ?? [0, 0, 0];
    const intensity = Number(e.fields?.["light"] ?? 300) || 300;
    lights.push({ at: [...o] as V3, intensity });
  }
  const threshold = a.dark ?? (ambient > 0 ? ambient * 1.05 : 60);
  if (!Number.isFinite(threshold)) throw new CodedError("USAGE", "--dark must be a number");

  const inRegion = (p: V3): boolean => {
    if (!a.region) return true;
    const { min, max } = a.region;
    return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1] && p[2] >= min[2] && p[2] <= max[2];
  };
  const level = (p: V3): { level: number; nearest: number | null } => {
    let sum = ambient;
    let best = -1;
    let nearest: number | null = null;
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      const d = Math.hypot(p[0] - l.at[0], p[1] - l.at[1], p[2] - l.at[2]);
      sum += l.intensity / (1 + (d / FALL) * (d / FALL));
      if (best < 0 || d < best) {
        best = d;
        nearest = i;
      }
    }
    return { level: Math.round(sum * 10) / 10, nearest };
  };

  const cells: DarkCell[] = [];
  let samples = 0;
  const levels: number[] = [];
  let min = Infinity, max = -Infinity;
  const tops = walkTops(proj.file.mapDoc.worldBrushes).filter((t) => t.area >= minArea);
  for (const t of tops) {
    let bbMinX = Infinity, bbMinY = Infinity, bbMaxX = -Infinity, bbMaxY = -Infinity;
    for (const v of t.poly) {
      bbMinX = Math.min(bbMinX, v[0]);
      bbMinY = Math.min(bbMinY, v[1]);
      bbMaxX = Math.max(bbMaxX, v[0]);
      bbMaxY = Math.max(bbMaxY, v[1]);
    }
    for (let gx = bbMinX; gx <= bbMaxX + 1e-6; gx += spacing) {
      for (let gy = bbMinY; gy <= bbMaxY + 1e-6; gy += spacing) {
        if (!inPoly2D(gx, gy, t.poly)) continue;
        const p: V3 = [Math.round(gx * 10) / 10, Math.round(gy * 10) / 10, Math.round((t.z + eye) * 10) / 10];
        if (!inRegion(p)) continue;
        samples++;
        if (samples > MAX_SAMPLES) {
          throw new CodedError(
            "USAGE",
            `sample grid too dense (${samples} > ${MAX_SAMPLES}): raise --spacing or narrow --region`
          );
        }
        const { level: lv, nearest } = level(p);
        levels.push(lv);
        if (lv < min) min = lv;
        if (lv > max) max = lv;
        if (lv < threshold) cells.push({ at: p, level: lv, nearestLight: nearest, nearestBrush: t.brush });
      }
    }
  }
  cells.sort((x, y) => x.level - y.level);
  levels.sort((x, y) => x - y);
  const q = (f: number): number | null =>
    levels.length === 0 ? null : levels[Math.min(levels.length - 1, Math.floor(levels.length * f))];
  return {
    kind: "light-scan",
    spacing,
    eye,
    threshold: Math.round(threshold * 10) / 10,
    ambient,
    lights: lights.length,
    samples,
    min: levels.length ? min : null,
    p10: q(0.1),
    median: q(0.5),
    max: levels.length ? max : null,
    darkCells: cells.length,
    truncated: cells.length > limit,
    findings: cells.slice(0, limit),
  };
}
