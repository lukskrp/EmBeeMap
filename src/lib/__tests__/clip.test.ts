import { describe, expect, it } from "vitest";
import { createBoxBrush } from "../paint";
import { cutBrushPieces, cutRectFromDraft, isAxisAlignedBrush } from "../clip";
import { rotateBrushYaw } from "../gizmo";

const box = (min: [number, number, number], max: [number, number, number]) =>
  createBoxBrush(min, max, "textures/yavin/wall01");

const snap8 = (v: number) => Math.round(v / 8) * 8;

describe("rectangle through-cut", () => {
  it("rejects rotated brushes", () => {
    const wall = box([0, -8, 0], [512, 16, 256]);
    expect(isAxisAlignedBrush(wall)).toBe(true);
    const tilted = rotateBrushYaw(wall, [256, 0, 0], 30);
    expect(isAxisAlignedBrush(tilted)).toBe(false);
    const rect = cutRectFromDraft("xy", [0, 0, 0], [128, 128, 0], snap8)!;
    expect(cutBrushPieces(tilted, rect, "in")).toEqual([]);
  });

  it("inclusive keeps only the rect", () => {
    const floor = box([0, 0, 0], [512, 512, 16]);
    const rect = cutRectFromDraft("xy", [128, 128, 0], [384, 384, 0], snap8)!;
    expect(rect).not.toBeNull();
    const out = cutBrushPieces(floor, rect, "in");
    expect(out).toHaveLength(1);
    // cropped to 256x256, full thickness preserved
    const bb = (() => {
      let lo: number[] = [1e9, 1e9, 1e9], hi: number[] = [-1e9, -1e9, -1e9];
      for (const p of out[0].planes) for (const v of [p.p1, p.p2, p.p3]) {
        for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], v[a]); hi[a] = Math.max(hi[a], v[a]); }
      }
      return { lo, hi };
    })();
    expect(bb.lo[0]).toBeCloseTo(128);
    expect(bb.hi[0]).toBeCloseTo(384);
    expect(bb.lo[2]).toBeCloseTo(0);
    expect(bb.hi[2]).toBeCloseTo(16);
  });

  it("exclusive punches a hole into side strips", () => {
    const wall = box([0, -8, 0], [512, 8, 256]);
    const rect = cutRectFromDraft("xz", [192, 0, 64], [320, 0, 192], snap8)!;
    const out = cutBrushPieces(wall, rect, "out");
    // left + right + bottom + top = 4 strips around a window hole
    expect(out.length).toBe(4);
    for (const b of out) expect(b.planes).toHaveLength(6);
  });

  it("exclusive covering the whole face is blocked", () => {
    const floor = box([0, 0, 0], [512, 512, 16]);
    const rect = cutRectFromDraft("xy", [0, 0, 0], [512, 512, 0], snap8)!;
    expect(cutBrushPieces(floor, rect, "out")).toEqual([]);
  });

  it("degenerate rects are null", () => {
    expect(cutRectFromDraft("xy", [0, 0, 0], [1, 64, 0], snap8)).toBeNull();
    expect(cutRectFromDraft("xz", [0, 0, 0], [64, 0, 2], snap8)).toBeNull();
  });
});
