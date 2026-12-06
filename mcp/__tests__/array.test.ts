// array-place: stamp N copies along a vector, optionally gridded.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { arrayPlaceOp } from "../src/ops/array";
import { brushBBox } from "../../src/lib/gizmo";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("array-place", () => {
  it("stamps a line of crates with spacing", () => {
    const p = fixture();
    const n0 = p.file.mapDoc.worldBrushes.length;
    const d = arrayPlaceOp(p, {
      brick: "crate", at: [2048, 2048, 0], along: [128, 0, 0], count: 3, allowOverlap: true,
    }) as unknown as { requested: number; placed: number; skipped: unknown[]; details: { at: number[] }[] };
    expect(d).toMatchObject({ requested: 3, placed: 3 });
    expect(d.skipped).toHaveLength(0);
    expect(p.file.mapDoc.worldBrushes.length).toBe(n0 + 3);
    const xs = p.file.mapDoc.worldBrushes.slice(n0).map((b) => brushBBox(b)!.min[0]);
    expect(xs).toEqual([2016, 2144, 2272]);
  });

  it("grids rows and skips blocked copies", () => {
    const p = fixture();
    const d = arrayPlaceOp(p, {
      brick: "crate", at: [2048, 2048, 0], along: [512, 0, 0], count: 2,
      rows: 2, rowStep: [0, 512, 0], allowOverlap: true,
    }) as unknown as { requested: number; placed: number };
    expect(d).toMatchObject({ requested: 4, placed: 4 });
    // Tight spacing without allow-overlaps: the second copy collides.
    const p2 = fixture();
    const d2 = arrayPlaceOp(p2, {
      brick: "floor", at: [2048, 2048, 0], along: [64, 0, 0], count: 2,
    }) as unknown as { requested: number; placed: number; skipped: { reason: string }[] };
    expect(d2).toMatchObject({ requested: 2, placed: 1 });
    expect(d2.skipped).toHaveLength(1);
  });

  it("rejects bad counts", () => {
    const p = fixture();
    expect(() => arrayPlaceOp(p, { brick: "crate", at: [0, 0, 0], along: [1, 0, 0], count: 0 })).toThrow(CodedError);
    expect(() => arrayPlaceOp(p, { brick: "crate", at: [0, 0, 0], along: [1, 0, 0], count: 2, rows: 2 })).toThrow(CodedError);
  });
});
