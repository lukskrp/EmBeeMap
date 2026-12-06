// Read-only brush query: inventory + safe selection preview for world brushes.
// The brush-level counterpart of faces-query: same origin model (src-stamped
// brick def textures, else the global placeholder set), same stable-locator
// guidance (bbox center re-resolves via --at; --index is for immediate use).
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays, resolveBrushIndex } from "./common";
import { GLOBAL_PLACEHOLDERS, brickTextures } from "./faces";

export interface BrushQueryArgs {
  at?: V3;
  radius?: number;
  index?: number;
  region?: { min: V3; max: V3 };
  texture?: string;
  origin?: string;
  unpainted?: boolean;
  minSize?: V3;
  maxSize?: V3;
  limit?: number;
}

export interface BrushMatch {
  brush: number;
  bbox: { min: V3; max: V3 };
  dims: V3;
  volume: number;
  faces: number;
  textures: string[];
  originBrick: string | null;
  factoryFaces: number;
  paintedFaces: number;
  /** Stable re-resolution point: bbox center (pass back as --at). */
  at: V3;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function brushQueryOp(proj: LoadedProject, a: BrushQueryArgs): Record<string, unknown> {
  const texture = a.texture?.trim() || undefined;
  if (a.texture !== undefined && !texture) throw new CodedError("USAGE", "--texture must be a shader key");
  const origin = a.origin?.trim() || undefined;
  if (a.origin !== undefined && !origin) throw new CodedError("USAGE", "--origin must be a brick id");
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
    targets = brushes.map((_, i) => i);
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
  for (const k of ["minSize", "maxSize"] as const) {
    const v = a[k];
    if (v && v.some((n) => !Number.isFinite(n) || n < 0)) {
      throw new CodedError("USAGE", `--${k === "minSize" ? "min-size" : "max-size"} must be three numbers >= 0`);
    }
  }
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  const { src } = normalizeEditorArrays(proj.file);

  const matches: BrushMatch[] = [];
  let matchingBrushes = 0;
  for (const bi of targets) {
    const b = brushes[bi];
    if (!b) continue;
    const bb = brushBBox(b);
    if (!bb) continue;
    // Region filter: inclusive bbox overlap (touching counts).
    if (a.region) {
      const { min, max } = a.region;
      const overlaps =
        bb.min[0] <= max[0] && bb.max[0] >= min[0] &&
        bb.min[1] <= max[1] && bb.max[1] >= min[1] &&
        bb.min[2] <= max[2] && bb.max[2] >= min[2];
      if (!overlaps) continue;
    }
    const dims: V3 = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
    if (a.minSize && !(dims[0] >= a.minSize[0] && dims[1] >= a.minSize[1] && dims[2] >= a.minSize[2])) continue;
    if (a.maxSize && !(dims[0] <= a.maxSize[0] && dims[1] <= a.maxSize[1] && dims[2] <= a.maxSize[2])) continue;
    const entry = src[bi];
    if (origin !== undefined && entry?.brick !== origin) continue;
    const originSet = entry?.brick ? (brickTextures(entry.brick) ?? GLOBAL_PLACEHOLDERS) : GLOBAL_PLACEHOLDERS;
    const texSet = new Set<string>();
    let factory = 0;
    for (const p of b.planes) {
      texSet.add(p.texture);
      if (originSet.includes(p.texture)) factory++;
    }
    if (texture !== undefined && !texSet.has(texture)) continue;
    if (a.unpainted && factory === 0) continue;
    matchingBrushes++;
    if (matches.length < limit) {
      matches.push({
        brush: bi,
        bbox: { min: [...bb.min] as V3, max: [...bb.max] as V3 },
        dims: [round1(dims[0]), round1(dims[1]), round1(dims[2])] as V3,
        volume: round1(dims[0] * dims[1] * dims[2]),
        faces: b.planes.length,
        textures: [...texSet].sort(),
        originBrick: entry?.brick ?? null,
        factoryFaces: factory,
        paintedFaces: b.planes.length - factory,
        at: [round1((bb.min[0] + bb.max[0]) / 2), round1((bb.min[1] + bb.max[1]) / 2), round1((bb.min[2] + bb.max[2]) / 2)] as V3,
      });
    }
  }
  return {
    kind: "brush-query",
    totalBrushes: brushes.length,
    matchingBrushes,
    truncated: matches.length < matchingBrushes,
    matches,
  };
}
