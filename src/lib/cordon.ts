// Cordon/region compile: carve a MapDoc down to a bbox for fast iteration.
// Rules (documented, deterministic):
// - worldspawn copied whole (sky/ambient/message preserved).
// - world brushes: kept as-is when fully inside; axis-aligned crossers are
//   clipped to the box (per-face textures preserved); non-axis-aligned
//   crossers are kept whole when their bbox center is inside, else dropped.
//   Slivers (<8u on any axis after clipping) are dropped, never degenerated.
// - entities: point entities with origins inside are kept as-is; brush entities
//   are kept whole (unclipped, so triggers stay intact) when any of their
//   brushes overlaps the region.
// - boundary faces show void in-game (no auto sky shell — this is a scratch
//   compile for geometry/lighting checks, never the release BSP).
import type { MapDoc } from "../types/entities";
import { brushBBox, type V3 } from "./gizmo";
import { clipBrushToBox, isAxisAlignedBrush } from "./clip";

export interface CordonBox { min: V3; max: V3 }

export interface CordonResult {
  mapDoc: MapDoc;
  worldKept: number;
  worldClipped: number;
  worldDropped: number;
  entities: number;
}

function overlaps(bb: { min: V3; max: V3 }, r: CordonBox): boolean {
  return bb.min[0] <= r.max[0] && bb.max[0] >= r.min[0] &&
    bb.min[1] <= r.max[1] && bb.max[1] >= r.min[1] &&
    bb.min[2] <= r.max[2] && bb.max[2] >= r.min[2];
}

function inside(bb: { min: V3; max: V3 }, r: CordonBox): boolean {
  return bb.min[0] >= r.min[0] && bb.max[0] <= r.max[0] &&
    bb.min[1] >= r.min[1] && bb.max[1] <= r.max[1] &&
    bb.min[2] >= r.min[2] && bb.max[2] <= r.max[2];
}

function centerInside(bb: { min: V3; max: V3 }, r: CordonBox): boolean {
  const c: V3 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
  return c[0] >= r.min[0] && c[0] <= r.max[0] && c[1] >= r.min[1] && c[1] <= r.max[1] && c[2] >= r.min[2] && c[2] <= r.max[2];
}

function pointInside(p: V3, r: CordonBox): boolean {
  return p[0] >= r.min[0] && p[0] <= r.max[0] && p[1] >= r.min[1] && p[1] <= r.max[1] && p[2] >= r.min[2] && p[2] <= r.max[2];
}

export function buildCordonDoc(doc: MapDoc, region: CordonBox): CordonResult {
  let worldKept = 0, worldClipped = 0, worldDropped = 0;
  const worldBrushes: MapDoc["worldBrushes"] = [];
  for (const b of doc.worldBrushes) {
    const bb = brushBBox(b);
    if (!bb || !overlaps(bb, region)) { worldDropped++; continue; }
    if (inside(bb, region)) { worldBrushes.push(b); worldKept++; continue; }
    if (isAxisAlignedBrush(b)) {
      const clipped = clipBrushToBox(b, [...region.min] as V3, [...region.max] as V3);
      if (clipped) { worldBrushes.push(clipped); worldClipped++; continue; }
      worldDropped++;
      continue;
    }
    if (centerInside(bb, region)) { worldBrushes.push(b); worldKept++; continue; }
    worldDropped++;
  }
  let entities = 0;
  const kept = doc.entities.filter((e) => {
    if (e.brushes?.length) {
      const hit = e.brushes.some((b) => {
        const bb = brushBBox(b);
        return bb ? overlaps(bb, region) : false;
      });
      if (hit) { entities++; return true; }
      return false;
    }
    if (e.origin && pointInside(e.origin, region)) { entities++; return true; }
    return false;
  });
  return {
    mapDoc: { ...doc, worldBrushes, entities: kept },
    worldKept, worldClipped, worldDropped, entities,
  };
}
