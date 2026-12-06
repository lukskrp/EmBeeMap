// paint-faces: single-brush + bulk repaints, refusal on empty matches.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { paintFacesOp } from "../src/ops/paint";
import { brushBoxOp } from "../src/ops/box";
import { placeBrickOp } from "../src/ops/place";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("paint-faces", () => {
  it("repaints one brush by index", () => {
    const p = fixture();
    const before = p.file.mapDoc.worldBrushes[0].planes[0].texture;
    const s = paintFacesOp(p, { index: 0, to: "textures/embeemap_starter/sand" });
    expect(s).toMatchObject({ kind: "paint-faces" });
    expect(p.file.mapDoc.worldBrushes[0].planes.every((pl) => pl.texture === "textures/embeemap_starter/sand")).toBe(true);
    expect(before).not.toBe("textures/embeemap_starter/sand");
  });

  it("bulk repaints only matching faces", () => {
    const p = fixture();
    brushBoxOp(p, { min: [0, 0, 0], max: [64, 64, 16], texture: "textures/kenney/orange_floor", allowOverlap: true });
    const s = paintFacesOp(p, { from: "textures/kenney/orange_floor", to: "textures/embeemap_starter/sand" });
    expect((s["faces"] as number) > 0).toBe(true);
    for (const b of p.file.mapDoc.worldBrushes) {
      for (const pl of b.planes) expect(pl.texture).not.toBe("textures/kenney/orange_floor");
    }
  });

  it("paints only the top (+z) faces with --normal", () => {
    const p = fixture();
    const s = paintFacesOp(p, {
      index: 0, to: "textures/embeemap_starter/sand",
      from: p.file.mapDoc.worldBrushes[0].planes[0].texture,
      normal: [0, 0, 1],
    });
    expect(s["faces"]).toBe(1);
  });

  it("refuses bulk without --from and empty matches", () => {
    const p = fixture();
    expect(() => paintFacesOp(p, { to: "textures/embeemap_starter/sand" })).toThrow(CodedError);
    expect(() => paintFacesOp(p, { from: "textures/does_not_exist", to: "textures/embeemap_starter/sand" })).toThrow(CodedError);
  });

  it("bulk paints by factory state with --unpainted (skips repainted faces)", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [1024, 1024, 0], texture: "textures/embeemap_starter/sand", allowOverlap: true });
    const s = paintFacesOp(p, { unpainted: true, to: "textures/embeemap_starter/rock" }) as unknown as {
      brushes: number; faces: number; details: { brush: number; faces: number }[];
    };
    // Only the fixture slab (still factory orange) repaints; the sand-overridden drop is skipped.
    expect(s).toMatchObject({ brushes: 1, faces: 6 });
    expect(s.details).toEqual([{ brush: 0, faces: 6 }]);
    const repainted = p.file.mapDoc.worldBrushes[1].planes.every((pl) => pl.texture === "textures/embeemap_starter/sand");
    expect(repainted).toBe(true);
  });

  it("narrows bulk paint to a region", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [1024, 1024, 0], allowOverlap: true });
    const s = paintFacesOp(p, {
      from: "textures/kenney/orange_floor", to: "textures/embeemap_starter/sand",
      region: { min: [700, 700, -10], max: [1300, 1300, 100] },
    }) as unknown as { brushes: number; faces: number };
    expect(s).toMatchObject({ brushes: 1, faces: 6 });
    // Fixture slab outside the region keeps its paint.
    expect(p.file.mapDoc.worldBrushes[0].planes[0].texture).toBe("textures/kenney/orange_floor");
  });

  it("dry-runs through the MCP layer without writing", async () => {
    const { callTool } = await import("../src/tools");
    const { mkdtempSync, readFileSync } = await import("node:fs");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const dir = mkdtempSync(join(tmpdir(), "paint-dry-"));
    const src = join(here, "..", "testdata", "minimal-valid.embeemap.json");
    const proj = join(dir, "copy.embeemap.json");
    const { copyFileSync } = await import("node:fs");
    copyFileSync(src, proj);
    const env = callTool("paint_faces", {
      project: proj, to: "textures/embeemap_starter/sand",
      from: "textures/kenney/orange_floor", dryRun: true,
    }) as unknown as { ok: boolean; data: { dryRun: boolean; faces: number } };
    expect(env.ok).toBe(true);
    expect(env.data.dryRun).toBe(true);
    expect(env.data.faces).toBe(6);
    // Source file untouched.
    const after = JSON.parse(readFileSync(proj, "utf8"));
    const texs = new Set<string>();
    for (const b of after.mapDoc.worldBrushes) for (const pl of b.planes) texs.add(pl.texture);
    expect([...texs]).toEqual(["textures/kenney/orange_floor"]);
  });
});
