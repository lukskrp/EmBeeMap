// paint-faces: single-brush + bulk repaints, refusal on empty matches.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { paintFacesOp } from "../src/ops/paint";
import { brushBoxOp } from "../src/ops/box";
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
});
