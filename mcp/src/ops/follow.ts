// Dressing follower: stamp world-geometry dressing relative to existing
// anchors (default: lanterns under lights). Reads entities as input, writes
// world brushes only. Each anchor drops straight down: the drop point is the
// anchor XY plus offset, seated on the highest walkable top at/below the
// anchor. Anchors over void are skipped (reported, not fatal); overlap
// refusals per anchor are skipped unless --allow-overlaps.
import type { V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";
import { placeBrickOp } from "./place";
import { walkTops, inPoly2D } from "./support";

export interface DressingFollowArgs {
  brick: string;
  anchor?: string;
  region?: { min: V3; max: V3 };
  offset?: V3;
  texture?: string;
  yaw?: number;
  allowOverlap?: boolean;
  limit?: number;
}

export function dressingFollowOp(proj: LoadedProject, a: DressingFollowArgs): Record<string, unknown> {
  const brick = (a.brick ?? "").trim();
  if (!brick) throw new CodedError("USAGE", "brick is required");
  const anchor = (a.anchor ?? "light").trim().toLowerCase();
  if (!anchor) throw new CodedError("USAGE", "anchor must be a non-empty classname substring");
  if (a.region) {
    const { min, max } = a.region;
    if (!(min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2])) {
      throw new CodedError("USAGE", "--region min must be below max in every axis");
    }
    for (const v of [...min, ...max]) {
      if (!Number.isFinite(v)) throw new CodedError("USAGE", "--region must be six finite numbers");
    }
  }
  const offset = a.offset ?? [0, 0, 0];
  if (offset.some((n) => !Number.isFinite(n))) throw new CodedError("USAGE", "--offset must be three finite numbers");
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  normalizeEditorArrays(proj.file);
  const anchors = proj.file.mapDoc.entities
    .filter((e) => e.classname.toLowerCase().includes(anchor))
    .filter((e) => {
      if (!a.region || !e.origin) return true;
      const { min, max } = a.region;
      const o = e.origin;
      return o[0] >= min[0] && o[0] <= max[0] && o[1] >= min[1] && o[1] <= max[1] && o[2] >= min[2] && o[2] <= max[2];
    })
    .sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  const tops = walkTops(proj.file.mapDoc.worldBrushes);

  const placed: { anchor: string; at: V3 }[] = [];
  const skipped: { anchor: string; reason: string }[] = [];
  let considered = 0;
  for (const e of anchors) {
    if (considered >= limit) break;
    considered++;
    if (!e.origin) {
      skipped.push({ anchor: e.id, reason: "anchor has no origin" });
      continue;
    }
    const bx = e.origin[0] + offset[0];
    const by = e.origin[1] + offset[1];
    let support: number | null = null;
    for (const t of tops) {
      if (t.z > e.origin[2] + 1) continue;
      if (!inPoly2D(bx, by, t.poly)) continue;
      if (support === null || t.z > support) support = t.z;
    }
    if (support === null) {
      skipped.push({ anchor: e.id, reason: "no walkable surface below anchor" });
      continue;
    }
    const at: V3 = [Math.round(bx), Math.round(by), Math.round((support + offset[2]) * 10) / 10];
    try {
      placeBrickOp(proj, { brick, at, texture: a.texture, yaw: a.yaw, allowOverlap: a.allowOverlap === true });
      placed.push({ anchor: e.id, at });
    } catch (err) {
      if (err instanceof CodedError) {
        skipped.push({ anchor: e.id, reason: err.message });
      } else throw err;
    }
  }
  if (placed.length === 0 && skipped.length > 0) {
    throw new CodedError(
      "VALIDATION",
      `refused: no dressing placed (${skipped.length} anchors skipped: ${skipped.slice(0, 3).map((s) => s.reason).join("; ")})`
    );
  }
  return {
    kind: "dressing-follow",
    brick,
    anchor,
    anchors: considered,
    truncated: anchors.length > considered,
    placed: placed.length,
    skipped,
    details: placed,
  };
}
