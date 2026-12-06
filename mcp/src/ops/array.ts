// Array stamper: N copies of a brick along a vector, optionally repeated in
// rows for a 2D grid. Same placement rules as a Toolbox drop (contact snap +
// overlap block unless --allow-overlaps); per-copy refusals are skipped and
// reported, not fatal, so a half-blocked run still places what fits.
import type { V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { placeBrickOp } from "./place";

export interface ArrayPlaceArgs {
  brick: string;
  at: V3;
  along: V3;
  count: number;
  rows?: number;
  rowStep?: V3;
  texture?: string;
  yaw?: number;
  allowOverlap?: boolean;
  limit?: number;
}

export function arrayPlaceOp(proj: LoadedProject, a: ArrayPlaceArgs): Record<string, unknown> {
  const brick = (a.brick ?? "").trim();
  if (!brick) throw new CodedError("USAGE", "brick is required");
  if (!a.at || a.at.some((n) => !Number.isFinite(n))) throw new CodedError("USAGE", "--at must be three finite numbers");
  if (!a.along || a.along.some((n) => !Number.isFinite(n))) throw new CodedError("USAGE", "--along must be three finite numbers");
  if (!Number.isInteger(a.count) || a.count < 1 || a.count > 500) {
    throw new CodedError("USAGE", `--count must be 1..500 (got ${a.count})`);
  }
  const rows = a.rows ?? 1;
  if (!Number.isInteger(rows) || rows < 1 || rows > 500) {
    throw new CodedError("USAGE", `--rows must be 1..500 (got ${a.rows})`);
  }
  if (rows > 1 && (!a.rowStep || a.rowStep.some((n) => !Number.isFinite(n)))) {
    throw new CodedError("USAGE", "--row-step is required when --rows > 1");
  }
  const rowStep = a.rowStep ?? [0, 0, 0];
  const total = a.count * rows;
  if (total > 1000) throw new CodedError("USAGE", `array too big: count x rows = ${total} (max 1000)`);
  const limit = a.limit ?? 1000;
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) {
    throw new CodedError("USAGE", `--limit must be 1..1000 (got ${a.limit})`);
  }
  const placed: { at: V3; bbox: { min: V3; max: V3 } | null }[] = [];
  const skipped: { at: V3; reason: string }[] = [];
  let requested = 0;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < a.count; i++) {
      if (requested >= limit) break;
      requested++;
      const at: V3 = [
        Math.round((a.at[0] + i * a.along[0] + j * rowStep[0]) * 10) / 10,
        Math.round((a.at[1] + i * a.along[1] + j * rowStep[1]) * 10) / 10,
        Math.round((a.at[2] + i * a.along[2] + j * rowStep[2]) * 10) / 10,
      ];
      try {
        const s = placeBrickOp(proj, { brick, at, texture: a.texture, yaw: a.yaw, allowOverlap: a.allowOverlap === true });
        const bb = (s["bbox"] ?? null) as { min: V3; max: V3 } | null;
        placed.push({ at, bbox: bb });
      } catch (err) {
        if (err instanceof CodedError) {
          skipped.push({ at, reason: err.message });
        } else throw err;
      }
    }
  }
  if (placed.length === 0) {
    throw new CodedError(
      "VALIDATION",
      `refused: no copies placed (${skipped.length} skipped: ${skipped.slice(0, 3).map((s) => s.reason).join("; ")})`
    );
  }
  return {
    kind: "array-place",
    brick,
    requested,
    truncated: total > requested,
    placed: placed.length,
    skipped,
    details: placed,
  };
}
