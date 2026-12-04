import { describe, expect, it } from "vitest";
import { createBoxBrush, facePolygon, findFacePlane, orientedPlanes, validateBox } from "../paint";

const box = () => createBoxBrush([-64, -64, 0], [64, 64, 128], "textures/yavin/wall01");

describe("paint", () => {
  it("creates axis-aligned 6-plane brushes, rejects slivers", () => {
    const b = box();
    expect(b.planes).toHaveLength(6);
    expect(b.planes.every((p) => p.texture === "textures/yavin/wall01")).toBe(true);
    expect(validateBox([-64, -64, 0], [64, 64, 128])).toBeNull();
    expect(validateBox([0, 0, 0], [0, 0, 0])).not.toBeNull();
    expect(validateBox([0, 0, 0], [4, 64, 64])).toMatch(/footprint/);
    expect(validateBox([0, 0, 0], [64, 64, 2])).toMatch(/flat/);
    expect(() => createBoxBrush([0, 0, 0], [0, 0, 0], "x")).toThrow();
    expect(() => createBoxBrush([-64, -64, 0], [64, 64, 128], "")).toThrow();
  });

  it("matches hover face normals to planes (outward)", () => {
    const b = box(); // planes: -x, +x, -y, +y, floor(-z), ceiling(+z)
    expect(findFacePlane(b, [1, 0, 0])).toBe(1);
    expect(findFacePlane(b, [-1, 0, 0])).toBe(0);
    expect(findFacePlane(b, [0, 1, 0])).toBe(3);
    expect(findFacePlane(b, [0, 0, 1])).toBe(5);
    expect(findFacePlane(b, [0, 0, -1])).toBe(4);
    expect(findFacePlane(b, [0.5, 0.5, 0.7])).toBe(-1);
  });

  it("orients all plane normals outward", () => {
    for (const pl of orientedPlanes(box())) {
      expect(pl.n[0] * pl.n[0] + pl.n[1] * pl.n[1] + pl.n[2] * pl.n[2]).toBeCloseTo(1);
    }
  });

  it("extracts ordered face polygons for highlight", () => {
    const poly = facePolygon(box(), 5); // ceiling
    expect(poly).not.toBeNull();
    expect(poly!.length).toBe(4);
    for (const v of poly!) expect(v[2]).toBeCloseTo(128, 0);
    expect(facePolygon(box(), 99)).toBeNull();
  });
});
