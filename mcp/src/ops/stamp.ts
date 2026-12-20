// Stamp ops: place a saved stamp fragment, or mirror world geometry in place.
// The fragment math lives in src/lib/stamps.ts (headless-safe); these ops only
// adapt it to projects: session index for --sel, editor-array parity, and the
// validate-delta gate owned by the caller (applyWrite / runMutating).
import type { LoadedProject } from "../project";
import type { EntityInstance } from "../../../src/types/entities";
import { brushBBox } from "../../../src/lib/gizmo";
import { buildStampPlacement, mirrorBrush, mirrorFragmentEntities } from "../../../src/lib/stamps";
import { CodedError } from "../envelope";
import { normalizeEditorArrays, resolveRegion } from "./common";

export function stampPlaceOp(
  proj: LoadedProject,
  a: { stamp: string; at: [number, number, number]; yaw?: number; allowOverlap: boolean }
): Record<string, unknown> {
  const def = proj.file.stamps?.[a.stamp];
  if (!def) {
    const known = Object.keys(proj.file.stamps ?? {});
    throw new CodedError("USAGE", `unknown stamp "${a.stamp}"${known.length ? ` (have: ${known.join(", ")})` : " (no stamps saved — save one in Place → Saved stamps)"}`);
  }
  const res = buildStampPlacement(
    proj.file.mapDoc,
    a.allowOverlap,
    {
      anchor: [...def.anchor],
      entities: def.entities.map((e) => ({ classname: e.classname, fields: { ...e.fields }, brushes: e.brushes })),
      worldBrushes: def.worldBrushes,
      src: [...def.src],
    },
    proj.file.mapDoc.entities,
    a.at,
    a.yaw ?? 0
  );
  if (!res.ok) {
    throw new CodedError("VALIDATION", "refused: stamp overlaps existing geometry (use allowOverlap to place anyway)");
  }
  const { tint, src } = normalizeEditorArrays(proj.file);
  for (const b of res.placement.worldBrushes) {
    proj.file.mapDoc.worldBrushes.push(b);
    tint.push(null);
    src.push({ brick: null, yaw: 0 });
  }
  // Provenance from the stamp (rotated stamps stay rigid on resize).
  for (let i = 0; i < res.placement.src.length; i++) {
    src[proj.file.mapDoc.worldBrushes.length - res.placement.src.length + i] = res.placement.src[i];
  }
  for (const e of res.placement.entities) proj.file.mapDoc.entities.push(e);
  return {
    kind: "stamp",
    stamp: a.stamp,
    entities: res.placement.entities.map((e) => e.id),
    brushes: res.placement.worldBrushes.length,
  };
}

function bboxOverlapsRegion(
  bb: { min: [number, number, number]; max: [number, number, number] },
  min: [number, number, number],
  max: [number, number, number]
): boolean {
  return bb.min[0] <= max[0] && bb.max[0] >= min[0] &&
    bb.min[1] <= max[1] && bb.max[1] >= min[1] &&
    bb.min[2] <= max[2] && bb.max[2] >= min[2];
}

function pointInRegion(p: [number, number, number], min: [number, number, number], max: [number, number, number]): boolean {
  return p[0] >= min[0] && p[0] <= max[0] && p[1] >= min[1] && p[1] <= max[1] && p[2] >= min[2] && p[2] <= max[2];
}

/**
 * Mirror world geometry in place across the region's center plane: world
 * brushes overlapping the region, point entities with origins inside it, and
 * brush-entity brushes overlapping it (origins stay put). Same ids, same links.
 */
export function mirrorBrushesOp(
  proj: LoadedProject,
  a: { region?: unknown; sel?: unknown; axis: unknown }
): Record<string, unknown> {
  if (a.axis !== "x" && a.axis !== "y") throw new CodedError("USAGE", "--axis must be x or y");
  const region = resolveRegion({ region: a.region, sel: a.sel }, proj.file);
  if (!region) throw new CodedError("USAGE", "mirror-brushes needs --region or --sel");
  const axis = a.axis;
  const ai = axis === "x" ? 0 : 1;
  const plane = Math.round((region.min[ai] + region.max[ai]) / 2);
  const doc = proj.file.mapDoc;
  let brushes = 0;
  doc.worldBrushes = doc.worldBrushes.map((b) => {
    const bb = brushBBox(b);
    if (bb && bboxOverlapsRegion(bb, region.min, region.max)) {
      brushes++;
      return mirrorBrush(b, axis, plane);
    }
    return b;
  });
  let entities = 0;
  let entityBrushes = 0;
  const mirrored = mirrorFragmentEntities(
    doc.entities.filter((e) => {
      if (e.brushes?.length) {
        return e.brushes.some((b) => {
          const bb = brushBBox(b);
          return bb ? bboxOverlapsRegion(bb, region.min, region.max) : false;
        });
      }
      return e.origin ? pointInRegion(e.origin, region.min, region.max) : false;
    }),
    a.axis,
    plane
  );
  const byId = new Map(mirrored.map((e) => [e.id, e] as const));
  doc.entities = doc.entities.map((e) => {
    const m = byId.get(e.id) as EntityInstance | undefined;
    if (!m) return e;
    entities++;
    entityBrushes += m.brushes?.length ?? 0;
    return m;
  });
  return {
    kind: "mirror-brushes",
    axis: a.axis,
    plane,
    brushes,
    entities,
    entityBrushes,
  };
}
