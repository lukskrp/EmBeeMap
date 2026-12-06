// brush-query: inventory + selection preview over world brushes.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { brushQueryOp } from "../src/ops/brushes";
import { placeBrickOp } from "../src/ops/place";

const here = dirname(fileURLToPath(import.meta.url));
const fixture = () => loadProjectFile(join(here, "..", "testdata", "minimal-valid.embeemap.json"));

describe("brush-query", () => {
  it("inventories the single fixture brush with geometry + stable locator", () => {
    const p = fixture();
    const d = brushQueryOp(p, {}) as unknown as {
      totalBrushes: number; matchingBrushes: number; truncated: boolean;
      matches: { brush: number; dims: number[]; volume: number; faces: number; textures: string[]; originBrick: null; factoryFaces: number; paintedFaces: number; at: number[]; bbox: { min: number[]; max: number[] } }[];
    };
    expect(d.totalBrushes).toBe(1);
    expect(d.matchingBrushes).toBe(1);
    expect(d.truncated).toBe(false);
    const m = d.matches[0];
    expect(m.brush).toBe(0);
    expect(m.faces).toBe(6);
    expect(m.textures).toEqual(["textures/kenney/orange_floor"]);
    expect(m.originBrick).toBe(null);
    expect(m.factoryFaces).toBe(6);
    expect(m.paintedFaces).toBe(0);
    expect(m.volume).toBe(m.dims[0] * m.dims[1] * m.dims[2]);
    // stable locator = bbox center
    expect(m.at).toEqual([
      (m.bbox.min[0] + m.bbox.max[0]) / 2,
      (m.bbox.min[1] + m.bbox.max[1]) / 2,
      (m.bbox.min[2] + m.bbox.max[2]) / 2,
    ]);
  });

  it("filters by texture, region, and size", () => {
    const p = fixture();
    expect((brushQueryOp(p, { texture: "textures/kenney/orange_floor" }) as unknown as { matchingBrushes: number }).matchingBrushes).toBe(1);
    expect((brushQueryOp(p, { texture: "textures/does_not_exist" }) as unknown as { matchingBrushes: number }).matchingBrushes).toBe(0);
    expect((brushQueryOp(p, { region: { min: [10000, 10000, 10000], max: [10001, 10001, 10001] } }) as unknown as { matchingBrushes: number }).matchingBrushes).toBe(0);
    expect((brushQueryOp(p, { minSize: [100000, 100000, 100000] }) as unknown as { matchingBrushes: number }).matchingBrushes).toBe(0);
    expect((brushQueryOp(p, { maxSize: [1, 1, 1] }) as unknown as { matchingBrushes: number }).matchingBrushes).toBe(0);
  });

  it("flags src-less placeholder brushes as unpainted (global fallback)", () => {
    const p = fixture();
    const d = brushQueryOp(p, { unpainted: true }) as unknown as { matchingBrushes: number };
    expect(d.matchingBrushes).toBe(1);
  });

  it("tracks stamped origins and caps matches with limit", () => {
    const p = fixture();
    placeBrickOp(p, { brick: "floor", at: [1024, 1024, 0], allowOverlap: true });
    const byOrigin = brushQueryOp(p, { origin: "floor" }) as unknown as {
      matchingBrushes: number; matches: { originBrick: string }[];
    };
    expect(byOrigin.matchingBrushes).toBe(1);
    expect(byOrigin.matches[0].originBrick).toBe("floor");
    expect((brushQueryOp(p, { origin: "wall" }) as unknown as { matchingBrushes: number }).matchingBrushes).toBe(0);
    const capped = brushQueryOp(p, { limit: 1 }) as unknown as { matchingBrushes: number; matches: unknown[]; truncated: boolean };
    expect(capped.matchingBrushes).toBe(2);
    expect(capped.matches).toHaveLength(1);
    expect(capped.truncated).toBe(true);
  });

  it("rejects bad selectors", () => {
    const p = fixture();
    expect(() => brushQueryOp(p, { index: 99 })).toThrow();
    expect(() => brushQueryOp(p, { region: { min: [10, 0, 0], max: [0, 0, 0] } })).toThrow();
    expect(() => brushQueryOp(p, { limit: 0 })).toThrow();
  });
});
