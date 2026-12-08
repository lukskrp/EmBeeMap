import { describe, expect, it } from "vitest";
import {
  brushBBox, brushCentroid, brushHasVolume, cloneBrush, entityAnchor, lockedResizeTotals, moveEntities, resizeBrushes,
  rotateBrushYaw, selectionCenter, snapPoint, snapValue, translateBrush, translatePoint, unionBBox
} from "../gizmo";
import { boxBrush } from "../sample";
import type { EntityInstance } from "../../types/entities";

const ent = (id: string, origin?: [number, number, number], brushes?: ReturnType<typeof boxBrush>): EntityInstance => ({
  id, classname: "light",
  origin, fields: { classname: "light", ...(origin ? { origin: `${origin[0]} ${origin[1]} ${origin[2]}` } : {}) },
  ...(brushes ? { brushes: [brushes] } : {})
});

describe("gizmo math", () => {
  it("snaps to the grid, passes through when disabled", () => {
    expect(snapValue(11)).toBe(8);
    expect(snapValue(13)).toBe(16);
    expect(snapValue(-5)).toBe(-8);
    expect(snapValue(11, 8, false)).toBe(11);
    expect(snapPoint([11, 13, 5])).toEqual([8, 16, 8]);
  });

  it("translates points and brushes without mutating", () => {
    expect(translatePoint([1, 2, 3], [10, 0, -2])).toEqual([11, 2, 1]);
    const b = boxBrush([0, 0, 0], [64, 64, 64], "textures/x");
    const moved = translateBrush(b, [8, 0, 0]);
    expect(moved.planes[0].p1[0]).toBe(8);
    expect(b.planes[0].p1[0]).toBe(0); // input untouched
    expect(translateBrush(b, [0, 0, 0])).toBe(b); // zero delta fast path
  });

  it("yaws brushes about a pivot, preserving volume", () => {
    const wall = boxBrush([0, -8, 0], [512, 8, 256], "wall");
    const spun = rotateBrushYaw(wall, [256, 0, 0], 90);
    const bb = brushBBox(spun)!;
    // float dust on the rotated axis — everything else is exact integers
    expect(bb.min[0]).toBeCloseTo(248, 9);
    expect(bb.max[0]).toBeCloseTo(264, 9);
    expect([bb.min[1], bb.min[2], bb.max[1], bb.max[2]]).toEqual([-256, 0, 256, 256]);
    // 30° keeps a real volume (no collapse), 0/360 are identity
    const tilted = rotateBrushYaw(wall, [256, 0, 0], 30);
    expect(brushHasVolume(tilted)).toBe(true);
    expect(rotateBrushYaw(wall, [0, 0, 0], 0)).toBe(wall);
    expect(rotateBrushYaw(wall, [0, 0, 0], 360)).toBe(wall);
    // z is untouched by yaw
    expect(brushBBox(tilted)?.min[2]).toBe(0);
    expect(brushBBox(tilted)?.max[2]).toBe(256);
  });

  it("clones brushes deeply", () => {
    const b = boxBrush([0, 0, 0], [64, 64, 64], "textures/x");
    const c = cloneBrush(b);
    expect(c).toEqual(b);
    expect(c.planes[0].p1).not.toBe(b.planes[0].p1);
    expect(c.planes[0]).not.toBe(b.planes[0]);
    c.planes[0].p1[0] = 999;
    expect(b.planes[0].p1[0]).toBe(0);
  });

  it("bounds brushes and unions", () => {
    const b = boxBrush([0, 0, 0], [64, 32, 16], "x");
    expect(brushBBox(b)).toEqual({ min: [0, 0, 0], max: [64, 32, 16] });
    expect(unionBBox([b, boxBrush([100, 0, 0], [200, 8, 8], "x")])).toEqual({ min: [0, 0, 0], max: [200, 32, 16] });
    expect(unionBBox([])).toBeNull();
  });

  it("expands a room preserving wall thickness, stretching slabs", () => {
    const floor = boxBrush([-528, -528, -16], [528, 528, 0], "floor");
    const wallX = boxBrush([512, -528, 0], [528, 528, 256], "wall");
    const inner = boxBrush([-64, -64, 0], [64, 64, 128], "trigger");
    const sel = { min: [-528, -528, -16] as [number, number, number], max: [528, 528, 256] as [number, number, number] };
    const out = resizeBrushes([floor, wallX, inner], sel, 0, 528, 64);
    // wall translated rigidly (16 thick kept)
    expect(brushBBox(out[1])).toEqual({ min: [576, -528, 0], max: [592, 528, 256] });
    // floor stretched (min face stays, max face moves)
    expect(brushBBox(out[0])?.min).toEqual([-528, -528, -16]);
    expect(brushBBox(out[0])?.max).toEqual([592, 528, 0]);
    // interior box untouched
    expect(out[2]).toBe(inner);
  });

  it("translates thin ceiling upward, leaves the floor alone", () => {
    const floor = boxBrush([-528, -528, -16], [528, 528, 0], "floor");
    const ceil = boxBrush([-528, -528, 256], [528, 528, 272], "ceil");
    const sel = { min: [-528, -528, -16] as [number, number, number], max: [528, 528, 272] as [number, number, number] };
    const out = resizeBrushes([floor, ceil], sel, 2, 272, 64);
    expect(brushBBox(out[1])).toEqual({ min: [-528, -528, 320], max: [528, 528, 336] });
    expect(out[0]).toBe(floor);
  });

  it("rejects degenerate shrinks and no-ops zero deltas", () => {
    const b = boxBrush([0, 0, 0], [64, 64, 64], "x");
    const sel = { min: [0, 0, 0] as [number, number, number], max: [64, 64, 64] as [number, number, number] };
    expect(resizeBrushes([b], sel, 0, 0, 0)).toEqual([b]); // zero delta: untouched
    const slab = boxBrush([0, 0, 0], [512, 512, 16], "floor");
    const ssel = { min: [0, 0, 0] as [number, number, number], max: [512, 512, 16] as [number, number, number] };
    const shrunk = resizeBrushes([slab], ssel, 0, 512, -1000);
    expect(shrunk[0]).toBe(slab); // rejected: max face dragged past min face
    expect(resizeBrushes([b], sel, 1, 999, 8)).toEqual([b]); // face matches nothing
  });

  it("moves point entities (origin array + fields string stay in sync)", () => {    const es = [ent("a", [0, 0, 64]), ent("b", [100, 0, 64])];
    const out = moveEntities(es, ["a"], [8, 16, 0]);
    expect(out[0].origin).toEqual([8, 16, 64]);
    expect(out[0].fields["origin"]).toBe("8 16 64");
    expect(out[1].origin).toEqual([100, 0, 64]); // untouched
    expect(es[0].origin).toEqual([0, 0, 64]); // input untouched
  });

  it("moves brush entities by shifting every brush", () => {
    const es = [ent("t", undefined, boxBrush([0, 0, 0], [64, 64, 64], "system/trigger"))];
    const out = moveEntities(es, ["t"], [0, 0, 32]);
    expect(out[0].brushes![0].planes[0].p1[2]).toBe(32);
  });

  it("zero delta and unknown ids are no-ops", () => {
    const es = [ent("a", [0, 0, 0])];
    expect(moveEntities(es, ["a"], [0, 0, 0])).toBe(es);
    expect(moveEntities(es, ["zzz"], [8, 0, 0])).toBe(es);
  });

  it("anchors brush entities at their centroid, centers selections", () => {
    expect(brushCentroid(boxBrush([0, 0, 0], [64, 64, 64], "x"))).toEqual([32, 32, 32]);
    expect(entityAnchor(ent("p", [10, 20, 30]))).toEqual([10, 20, 30]);
    expect(entityAnchor(ent("t", undefined, boxBrush([0, 0, 0], [64, 64, 64], "x")))).toEqual([32, 32, 32]);
    const es = [ent("a", [0, 0, 0]), ent("b", [100, 0, 0])];
    expect(selectionCenter(es, ["a", "b"])).toEqual([50, 0, 0]);
    expect(selectionCenter(es, ["zzz"])).toBeNull();
  });

  it("dominant-axis lock keeps single-side drags on one axis", () => {
    // mostly-X drag with Y/Z bleed: only X survives, X stays locked
    expect(lockedResizeTotals([40, 8, -8], null, false)).toEqual({ totals: [40, 0, 0], locked: 0 });
    // Shift frees all three axes and clears the lock
    expect(lockedResizeTotals([40, 8, -8], 0, true)).toEqual({ totals: [40, 8, -8], locked: null });
    // no motion yet: nothing locked, nothing moves
    expect(lockedResizeTotals([0, 0, 0], null, false)).toEqual({ totals: [0, 0, 0], locked: null });
    // ties prefer X, then the lock holds across moves
    const first = lockedResizeTotals([0, 24, -24], null, false);
    expect(first.locked).toBe(1);
    expect(lockedResizeTotals([8, 24, 40], first.locked, false)).toEqual({ totals: [0, 24, 0], locked: 1 });
  });
});
