import { describe, expect, it } from "vitest";
import { computeFit, interiorFrame, panOffset, polarToCart, rtsFrame, RTS_MAX_POLAR, RTS_POLAR } from "../cameraRig";
import type { Brush, BrushPlane } from "../../types/entities";

type V3 = [number, number, number];
const P = (x: number, y: number, z: number): V3 => [x, y, z];
const box = (min: V3, max: V3): Brush => {
  const plane = (a: V3, b: V3, c: V3): BrushPlane => ({
    p1: a, p2: b, p3: c, texture: "x", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1
  });
  return {
    planes: [
      plane(min, P(min[0], max[1], min[2]), P(min[0], max[1], max[2])),
      plane(max, P(max[0], min[1], max[2]), P(max[0], min[1], min[2]))
    ]
  };
};

describe("camera rig", () => {
  it("converts polar to cartesian on known axes", () => {
    expect(polarToCart(0, 0, 100, [0, 0, 0])).toEqual([0, 0, 100]); // overhead
    const h = polarToCart(0, Math.PI / 2, 100, [0, 0, 0]);
    expect(h[0]).toBeCloseTo(100);
    expect(h[1]).toBeCloseTo(0, 10);
    expect(h[2]).toBeCloseTo(0, 10);
    const south = polarToCart(-Math.PI / 2, Math.PI / 4, Math.SQRT2 * 50, [10, 20, 30]);
    expect(south[0]).toBeCloseTo(10);
    expect(south[1]).toBeCloseTo(-30);
    expect(south[2]).toBeCloseTo(80);
  });

  it("frames the map center with a covering distance", () => {
    const fit = computeFit({ worldBrushes: [box([-512, -512, 0], [512, 512, 256])], entities: [] });
    expect(fit.center).toEqual([0, 0, 128]);
    // RTS preset sits exactly at the covering distance…
    const rts = rtsFrame(fit);
    expect(rts.target).toEqual([0, 0, 128]);
    expect(Math.hypot(rts.pos[0], rts.pos[1], rts.pos[2] - 128)).toBeCloseTo(fit.dist);
    // …legacy interior keeps its span-relative three-quarter offset verbatim.
    const inner = interiorFrame(fit);
    expect(inner.target).toEqual([0, 0, 128]);
    expect(inner.pos).toEqual([1024 * 0.30, -1024 * 0.33, 128 + 256 * 0.20]);
  });

  it("RTS default looks down from the south within tilt limits", () => {
    const fit = computeFit({ worldBrushes: [], entities: [] });
    const { pos, target } = rtsFrame(fit);
    expect(pos[1]).toBeLessThan(target[1]); // south side
    expect(pos[2]).toBeGreaterThan(target[2]); // above
    const polar = Math.acos((pos[2] - target[2]) / Math.hypot(pos[0] - target[0], pos[1] - target[1], pos[2] - target[2]));
    expect(polar).toBeCloseTo(RTS_POLAR);
    expect(RTS_POLAR).toBeLessThan(RTS_MAX_POLAR);
  });

  it("falls back to an empty-room fit with no geometry", () => {
    const fit = computeFit({ worldBrushes: [], entities: [] });
    expect(fit.dist).toBe(1200);
    expect(rtsFrame(fit).target).toEqual([0, 0, 60]);
  });

  it("pans camera-relative on the ground plane (arrows)", () => {
    const none = new Set<string>();
    expect(panOffset([0, -100, 50], none, 1000, 0.016, false)).toEqual([0, 0, 0]);
    // looking north (-Y): Up keeps going north, Right goes screen-right (-X)
    const up = panOffset([0, -100, 50], new Set(["ArrowUp"]), 1000, 0.5, false);
    expect(up).toEqual([0, -600, 0]); // max(64, 1200) * 0.5
    const right = panOffset([0, -100, 50], new Set(["ArrowRight"]), 1000, 0.5, false);
    expect(right).toEqual([-600, 0, 0]);
    // looking east (+X): Up goes east, Right goes screen-right (-Y)
    expect(panOffset([100, 0, 50], new Set(["ArrowUp"]), 1000, 0.5, false)).toEqual([600, 0, 0]);
    expect(panOffset([100, 0, 50], new Set(["ArrowRight"]), 1000, 0.5, false)).toEqual([0, -600, 0]);
    // diagonals normalize (no sqrt(2) sprint)
    const diag = panOffset([0, -100, 0], new Set(["ArrowUp", "ArrowRight"]), 100, 1, false);
    expect(Math.hypot(diag[0], diag[1])).toBeCloseTo(120); // max(64, 120) * 1
    // Shift triples it; close zoom floors the speed
    expect(panOffset([0, -100, 0], new Set(["ArrowUp"]), 1000, 0.5, true)).toEqual([0, -1800, 0]);
    expect(panOffset([0, -100, 0], new Set(["ArrowUp"]), 10, 1, false)).toEqual([0, -64, 0]);
    // degenerate forward (straight down) never moves
    expect(panOffset([0, 0, -100], new Set(["ArrowUp"]), 1000, 0.5, false)).toEqual([0, 0, 0]);
  });
});
