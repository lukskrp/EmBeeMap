import { describe, expect, it } from "vitest";
import { brushesOverlap, isTriggerBrush, overlapsAny } from "../overlap";
import { createBoxBrush } from "../paint";
import { brushBBox, rotateBrushYaw } from "../gizmo";
import type { Brush } from "../../types/entities";

const box = (min: [number, number, number], max: [number, number, number], tex = "x"): Brush =>
  createBoxBrush(min, max, tex);

describe("placement overlap", () => {
  it("touching faces stack fine; penetration blocks", () => {
    const floor = box([0, 0, 0], [512, 512, 16]);
    // stacked exactly on top: faces touch, zero penetration
    expect(brushesOverlap(floor, box([0, 0, 16], [512, 512, 32]))).toBe(false);
    // side by side, touching
    expect(brushesOverlap(floor, box([512, 0, 0], [1024, 512, 16]))).toBe(false);
    // 8-unit overlap
    expect(brushesOverlap(floor, box([504, 0, 0], [1016, 512, 16]))).toBe(true);
    // identical volume
    expect(brushesOverlap(floor, box([0, 0, 0], [512, 512, 16]))).toBe(true);
    // same footprint, separated in z
    expect(brushesOverlap(floor, box([0, 0, 64], [512, 512, 80]))).toBe(false);
    // same z, disjoint in xy
    expect(brushesOverlap(floor, box([600, 600, 0], [700, 700, 16]))).toBe(false);
  });

  it("is exact for yawed brushes (no AABB false positives)", () => {
    const wall = box([0, -8, 0], [512, 16, 256]);
    // same wall yawed 30° about its center: volumes cross
    const tilted = rotateBrushYaw(wall, [256, 0, 0], 30);
    expect(brushesOverlap(wall, tilted)).toBe(true);
    // two parallel 30° bars 300 apart: AABBs overlap heavily, volumes are far apart
    const a = rotateBrushYaw(box([0, -8, 0], [512, 16, 256]), [256, 0, 0], 30);
    const b = rotateBrushYaw(box([300, -8, 0], [812, 16, 256]), [556, 0, 0], 30);
    const ab = brushBBox(a)!, bb = brushBBox(b)!;
    expect(Math.min(ab.max[0], bb.max[0]) - Math.max(ab.min[0], bb.min[0])).toBeGreaterThan(100); // AABBs overlap a lot
    expect(brushesOverlap(a, b)).toBe(false); // ...but the bars never touch
    // same pair 270 closer: perpendicular gap 15 < 16 wide, so they touch
    const c = rotateBrushYaw(box([30, -8, 0], [542, 16, 256]), [286, 0, 0], 30);
    expect(brushesOverlap(a, c)).toBe(true);
  });

  it("ignores trigger volumes on either side", () => {
    const solid = box([0, 0, 0], [64, 64, 64]);
    const trig = box([32, 32, 0], [96, 96, 64], "system/trigger");
    expect(isTriggerBrush(trig)).toBe(true);
    expect(isTriggerBrush(solid)).toBe(false);
    expect(brushesOverlap(solid, trig)).toBe(false);
    expect(brushesOverlap(trig, solid)).toBe(false);
    expect(overlapsAny(trig, [solid])).toBe(false);
  });

  it("overlapsAny scans a list", () => {
    const room = [box([-512, -512, -16], [512, 512, 0]), box([-528, -528, 256], [528, 528, 272])];
    expect(overlapsAny(box([0, 0, 0], [64, 64, 64]), room)).toBe(false); // sits on the floor
    expect(overlapsAny(box([0, 0, -32], [64, 64, 64]), room)).toBe(true); // sunk into it
  });
});
