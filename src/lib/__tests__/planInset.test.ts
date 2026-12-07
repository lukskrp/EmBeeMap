// Phase 6: plan-inset rect math (bottom-right anchored, never negative).
import { describe, expect, it } from "vitest";
import { planInsetRect } from "../../components/Viewport";

describe("planInsetRect", () => {
  it("anchors bottom-right and clamps at tiny viewports", () => {
    expect(planInsetRect(1280, 800)).toEqual({ x: 1280 - 240 - 8, y: 44, w: 240, h: 240 });
    const tiny = planInsetRect(100, 100);
    expect(tiny.x).toBe(0);
    expect(tiny.w).toBe(240);
  });
});
