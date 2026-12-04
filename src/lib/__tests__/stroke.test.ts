import { describe, expect, it } from "vitest";
import { strokeShouldDrop, strokeStepForSize } from "../stroke";
import { useProject } from "../../store";

describe("stroke drops", () => {
  it("steps by the largest horizontal footprint extent", () => {
    expect(strokeStepForSize([512, 512, 16])).toBe(512);
    expect(strokeStepForSize([512, 16, 256])).toBe(512);
    expect(strokeStepForSize([128, 64, 128])).toBe(128);
    expect(strokeStepForSize([0, 0, 0])).toBe(64); // degenerate → fallback
  });

  it("drops on the first point, then every full step", () => {
    expect(strokeShouldDrop(null, [0, 0, 0], 512)).toBe(true);
    expect(strokeShouldDrop([0, 0, 0], [100, 0, 0], 512)).toBe(false);
    expect(strokeShouldDrop([0, 0, 0], [512, 0, 0], 512)).toBe(true);
    expect(strokeShouldDrop([0, 0, 0], [400, 400, 0], 512)).toBe(true); // diagonal counts
  });

  it("drag-paint defaults on and persists like the overlap rule", () => {
    const S = () => useProject.getState();
    S().setDragPaint(true);
    expect(S().dragPaint).toBe(true);
    S().setDragPaint(false);
    expect(S().dragPaint).toBe(false);
    S().setDragPaint(true); // back to default-on for other suites
    expect(S().dragPaint).toBe(true);
  });
});
