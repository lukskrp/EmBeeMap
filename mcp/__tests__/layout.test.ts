// align + distribute: rigid arrangement of existing world brushes.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { alignBrushesOp, distributeBrushesOp } from "../src/ops/layout";
import { placeBrickOp } from "../src/ops/place";
import { brushBBox } from "../../src/lib/gizmo";
import { callTool } from "../src/tools";
import { mkdtempSync, copyFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

const minX = (p: ReturnType<typeof loadProjectFile>, bi: number): number => brushBBox(p.file.mapDoc.worldBrushes[bi])!.min[0];
const centerX = (p: ReturnType<typeof loadProjectFile>, bi: number): number => {
  const bb = brushBBox(p.file.mapDoc.worldBrushes[bi])!;
  return (bb.min[0] + bb.max[0]) / 2;
};

describe("layout verbs", () => {
  it("aligns min edges along x", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "crate", at: [2048, 2048, 0], allowOverlap: true });
    placeBrickOp(p, { brick: "crate", at: [2300, 2048, 0], allowOverlap: true });
    placeBrickOp(p, { brick: "crate", at: [2600, 2048, 0], allowOverlap: true });
    const d = alignBrushesOp(p, {
      region: { min: [1900, 1900, -10], max: [2800, 2200, 100] }, axis: "x", edge: "min",
    }) as unknown as { brushes: number; moved: number };
    expect(d).toMatchObject({ brushes: 3, moved: 2 });
    expect(minX(p, 1)).toBe(minX(p, 2));
    expect(minX(p, 2)).toBe(minX(p, 3));
  });

  it("refuses without a selector and distributes centers evenly", () => {
    const p = fixture();
    expect(() => alignBrushesOp(p, { axis: "x", edge: "min" })).toThrow(CodedError);
    placeBrickOp(p, { brick: "crate", at: [2048, 2048, 0], allowOverlap: true });
    placeBrickOp(p, { brick: "crate", at: [2200, 2048, 0], allowOverlap: true });
    placeBrickOp(p, { brick: "crate", at: [2500, 2048, 0], allowOverlap: true });
    const d = distributeBrushesOp(p, {
      region: { min: [1900, 1900, -10], max: [2800, 2200, 100] }, axis: "x", mode: "center",
    }) as unknown as { brushes: number; moved: number };
    expect(d).toMatchObject({ brushes: 3, moved: 1 });
    const c = [centerX(p, 1), centerX(p, 2), centerX(p, 3)];
    expect(c[1] - c[0]).toBeCloseTo(c[2] - c[1], 5);
    expect(() => distributeBrushesOp(p, { origin: "wall", axis: "x", mode: "center" })).toThrow(CodedError);
  });

  it("dry-runs align through the MCP layer without writing", () => {
    const dir = mkdtempSync(join(tmpdir(), "align-dry-"));
    const proj = join(dir, "copy.embeemap.json");
    copyFileSync(join(here, "..", "testdata", "minimal-valid.embeemap.json"), proj);
    expect(callTool("brick_place", { project: proj, brick: "crate", at: [2048, 2048, 0], allowOverlaps: true, out: proj }) as unknown as { ok: boolean }).toMatchObject({ ok: true });
    expect(callTool("brick_place", { project: proj, brick: "crate", at: [2300, 2048, 0], allowOverlaps: true, out: proj }) as unknown as { ok: boolean }).toMatchObject({ ok: true });
    const before = readFileSync(proj, "utf8");
    const env = callTool("align_brushes", {
      project: proj, axis: "x", edge: "min",
      region: [1900, 1900, -10, 2800, 2200, 100], dryRun: true,
    }) as unknown as { ok: boolean; data: { dryRun: boolean; moved: number } };
    expect(env.ok).toBe(true);
    expect(env.data.dryRun).toBe(true);
    expect(env.data.moved).toBe(1);
    expect(readFileSync(proj, "utf8")).toBe(before);
  });
});
