// Generic axis-aligned box drop: world brush or brush-entity wrapper
// (trigger_hurt kill volumes, func_ statics, ...). Pure project-file op.
// Point orders match sample.ts boxBrush (correct facing in-game).
import type { Brush } from "../../../src/types/entities";
import { brushesOverlap } from "../../../src/lib/overlap";
import { buildPlacedEntity } from "../../../src/lib/palette";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";
import { dirBox, type FaceTextures } from "./skybox";

export interface BoxArgs {
  min: [number, number, number];
  max: [number, number, number];
  texture: string;
  faces?: Record<string, string>;
  /** Brush-entity wrapper, e.g. trigger_hurt. Omit for a world brush. */
  entity?: string;
  set?: Record<string, string>;
  targetname?: string;
  allowOverlap?: boolean;
}

const FACE_KEYS = ["px", "nx", "py", "ny", "pz", "nz"] as const;

export function brushBoxOp(proj: LoadedProject, a: BoxArgs): Record<string, unknown> {
  const [x0, y0, z0] = a.min, [x1, y1, z1] = a.max;
  if (!(x0 < x1 && y0 < y1 && z0 < z1)) throw new CodedError("USAGE", "min must be below max in every axis");
  if (!a.texture) throw new CodedError("USAGE", "texture is required");
  for (const k of Object.keys(a.faces ?? {})) {
    if (!(FACE_KEYS as readonly string[]).includes(k)) throw new CodedError("USAGE", `faces key must be one of px,nx,py,ny,pz,nz (got "${k}")`);
  }
  const t: FaceTextures = {
    px: a.faces?.["px"] ?? a.texture,
    nx: a.faces?.["nx"] ?? a.texture,
    py: a.faces?.["py"] ?? a.texture,
    ny: a.faces?.["ny"] ?? a.texture,
    pz: a.faces?.["pz"] ?? a.texture,
    nz: a.faces?.["nz"] ?? a.texture,
  };
  const box: Brush = dirBox([x0, y0, z0], [x1, y1, z1], t);
  const isTrigger = (a.entity ?? "").startsWith("trigger_");
  if (!a.entity || !isTrigger) {
    if (!a.allowOverlap) {
      if (proj.file.mapDoc.worldBrushes.some((o) => brushesOverlap(box, o))) {
        throw new CodedError("VALIDATION", "refused: box overlaps existing geometry (use --allow-overlaps to place anyway)");
      }
    }
  }
  if (!a.entity) {
    const { tint, src } = normalizeEditorArrays(proj.file);
    proj.file.mapDoc.worldBrushes.push(box);
    tint.push(null);
    src.push(null);
    return { kind: "brush-box", count: 1 };
  }
  const cx = Math.round((x0 + x1) / 2), cy = Math.round((y0 + y1) / 2), cz = Math.round((z0 + z1) / 2);
  const inst = buildPlacedEntity(a.entity, [cx, cy, cz], {
    ...(a.targetname ? { targetname: a.targetname } : {}),
    ...(a.set ?? {}),
  });
  inst.brushes = [box];
  proj.file.mapDoc.entities.push(inst);
  return { kind: "brush-box-entity", id: inst.id, classname: a.entity };
}
