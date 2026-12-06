// Read-only face query: census + "still has factory paint" search (pure op).
// Unpainted = the face still carries the default placeholder texture of the
// object that dropped it: the src-stamped brick's def textures (def.texture
// plus composite part textures, e.g. lantern gold pole + teal head), or —
// for older/manual geometry with no src stamp — the global placeholder set
// (every brick/glass def default). Repainted faces never match, no matter
// what they were. Normals are outward (orientedPlanes); area is Newell's
// method over the ordered face polygon.
import { BRICK_DEFS, brickDef } from "../../../src/lib/bricks";
import { GLASS_DEFS } from "../../../src/lib/glass";
import { orientedPlanes, facePolygon } from "../../../src/lib/paint";
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import type { Brush } from "../../../src/types/entities";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays, resolveBrushIndex } from "./common";

/** Every texture something in the Toolbox drops with when no paint is armed. */
export const GLOBAL_PLACEHOLDERS: string[] = (() => {
  const set = new Set<string>();
  for (const d of BRICK_DEFS) {
    set.add(d.texture);
    for (const p of d.parts ?? []) if (p.texture) set.add(p.texture);
  }
  for (const g of GLASS_DEFS) set.add(g.texture);
  return [...set].sort();
})();

export function brickTextures(id: string): string[] | null {
  let def;
  try {
    def = brickDef(id);
  } catch {
    return null; // unknown/ref removed from registry — fall back to global set
  }
  const set = new Set<string>([def.texture]);
  for (const p of def.parts ?? []) if (p.texture) set.add(p.texture);
  return [...set];
}

function norm3(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

/** Planar polygon area (Newell). Null when the face won't polygonize. */
function faceArea(brush: Brush, planeIndex: number): number | null {
  const poly = facePolygon(brush, planeIndex);
  if (!poly || poly.length < 3) return null;
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const area = Math.hypot(nx, ny, nz) / 2;
  return Number.isFinite(area) ? Math.round(area * 10) / 10 : null;
}

export interface FacesQueryArgs {
  from?: string;
  unpainted?: boolean;
  at?: V3;
  radius?: number;
  index?: number;
  normal?: V3;
  region?: { min: V3; max: V3 };
  groupBy?: "brush";
  limit?: number;
}

export interface FaceMatch {
  brush: number;
  face: number;
  normal: V3;
  texture: string;
  originBrick: string | null;
  placeholder: string | null;
  area: number | null;
  bbox: { min: V3; max: V3 } | null;
}

export function facesQueryOp(proj: LoadedProject, a: FacesQueryArgs): Record<string, unknown> {
  const from = a.from?.trim() || undefined;
  if (a.from !== undefined && !from) throw new CodedError("USAGE", "--from must be a shader key");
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
  if (a.groupBy !== undefined && a.groupBy !== "brush") {
    throw new CodedError("USAGE", `--group-by must be brush (got "${a.groupBy}")`);
  }
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  const { src } = normalizeEditorArrays(proj.file);

  // Global census (all world faces) — always full, never capped.
  const census: Record<string, number> = {};
  let totalFaces = 0;
  for (const b of brushes) {
    for (const p of b.planes) {
      census[p.texture] = (census[p.texture] ?? 0) + 1;
      totalFaces++;
    }
  }

  const matches: FaceMatch[] = [];
  let matchingFaces = 0;
  const brushSet = new Set<number>();
  const groups = new Map<number, {
    bbox: { min: V3; max: V3 } | null;
    originBrick: string | null;
    textures: Set<string>;
    faces: number;
    factoryFaces: number;
  }>();
  for (const bi of targets) {
    const b = brushes[bi];
    if (!b) continue;
    const entry = src[bi];
    const originSet = entry?.brick ? (brickTextures(entry.brick) ?? GLOBAL_PLACEHOLDERS) : GLOBAL_PLACEHOLDERS;
    const planes = orientedPlanes(b) as { n: V3; d: number }[];
    const bb = brushBBox(b);
    b.planes.forEach((p, pi) => {
      if (from !== undefined && p.texture !== from) return;
      const pl = planes[pi];
      if (n && pl.n[0] * n[0] + pl.n[1] * n[1] + pl.n[2] * n[2] < 0.999) return;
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
          // Degenerate polygon: fall back to the brush bbox (conservative include).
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
      const on: V3 = [Math.round(pl.n[0] * 100) / 100, Math.round(pl.n[1] * 100) / 100, Math.round(pl.n[2] * 100) / 100];
      let placeholder: string | null = null;
      if (a.unpainted) {
        if (!originSet.includes(p.texture)) return;
        placeholder = p.texture;
      } else if (originSet.includes(p.texture)) {
        placeholder = p.texture;
      }
      matchingFaces++;
      brushSet.add(bi);
      if (a.groupBy === "brush") {
        let g = groups.get(bi);
        if (!g) {
          g = {
            bbox: bb ? { min: [...bb.min] as V3, max: [...bb.max] as V3 } : null,
            originBrick: entry?.brick ?? null,
            textures: new Set<string>(),
            faces: 0,
            factoryFaces: 0,
          };
          groups.set(bi, g);
        }
        g.faces++;
        g.textures.add(p.texture);
        if (originSet.includes(p.texture)) g.factoryFaces++;
      }
      if (matches.length < limit) {
        matches.push({
          brush: bi,
          face: pi,
          normal: on,
          texture: p.texture,
          originBrick: entry?.brick ?? null,
          placeholder,
          area: faceArea(b, pi),
          bbox: bb ? { min: [...bb.min] as V3, max: [...bb.max] as V3 } : null,
        });
      }
    });
  }
  return {
    kind: "faces-query",
    totalFaces,
    matchingFaces,
    matchingBrushes: brushSet.size,
    truncated: matches.length < matchingFaces || (a.groupBy === "brush" && groups.size > limit),
    census,
    matches,
    groups: a.groupBy === "brush" ? [...groups.entries()]
      .sort(([x], [y]) => x - y)
      .slice(0, limit)
      .map(([brush, g]) => ({
        brush,
        bbox: g.bbox,
        at: g.bbox ? [
          Math.round(((g.bbox.min[0] + g.bbox.max[0]) / 2) * 10) / 10,
          Math.round(((g.bbox.min[1] + g.bbox.max[1]) / 2) * 10) / 10,
          Math.round(((g.bbox.min[2] + g.bbox.max[2]) / 2) * 10) / 10,
        ] as V3 : null,
        originBrick: g.originBrick,
        faces: g.faces,
        factoryFaces: g.factoryFaces,
        paintedFaces: g.faces - g.factoryFaces,
        textures: [...g.textures].sort(),
      })) : null,
    matchingGroups: a.groupBy === "brush" ? groups.size : null,
  };
}
