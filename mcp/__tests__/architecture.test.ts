import { describe, expect, it } from "vitest";
import { brushBBox, unionBBox, type V3 } from "../../src/lib/gizmo";
import { brushesOverlap } from "../../src/lib/overlap";
import type { Brush, BrushPlane } from "../../src/types/entities";
import { CodedError } from "../src/envelope";
import { architecture, ARCHITECTURE_KINDS } from "../src/ops/architecture";

const at = [0, 0, 0];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

// Evaluate the raw .map winding without the editor's auto-orientation.
function inward({ p1, p2, p3 }: BrushPlane) {
  const [a, b, c] = sub(p2, p1), [d, e, f] = sub(p3, p1);
  const n = [b * f - c * e, c * d - a * f, a * e - b * d];
  const len = Math.hypot(...n);
  return (v: V3) => sub(v, p1).reduce((sum, x, i) => sum + x * n[i], 0) / len;
}

function solid(brushes: Brush[], v: V3) {
  return brushes.some(b => b.planes.every(p => inward(p)(v) >= -1e-7));
}

describe("architecture", () => {
  it("distinguishes a touching arch seam from a wedge pushed into its neighbour", () => {
    const part = { kind: "arch", at, width: 336, height: 224, thickness: 32, segments: 12 };
    const arch = architecture(part);
    // Two jambs, then the crown starts at +Y and rises towards -Y.
    const shifted = architecture({ ...part, at: [0, 0, 2] });
    expect(brushesOverlap(arch[2], arch[3])).toBe(false);
    expect(brushesOverlap(shifted[2], arch[3])).toBe(true);
  });
  it.each(ARCHITECTURE_KINDS)("%s has deterministic, convex, inward-wound brushes", kind => {
    const part = { kind, at: [450, -392, 51], yaw: 28.5, texture: "test/metal" };
    const brushes = architecture(part);
    expect(brushes.length).toBeGreaterThan(0);
    expect(architecture(part)).toEqual(brushes);
    // A vault springs above its anchor; every other kind starts on it.
    expect(unionBBox(brushes)!.min[2]).toBe(51 + (kind === "vault" ? 160 : 0));
    for (const { planes } of brushes) {
      const points = planes.flatMap(p => [p.p1, p.p2, p.p3]);
      for (const p of planes) {
        expect(p.texture).toBe(part.texture);
        const distances = points.map(inward(p));
        expect(Math.min(...distances)).toBeGreaterThan(-1e-7);
        expect(Math.max(...distances)).toBeGreaterThan(0);
      }
    }
  });

  it("rises toward local +X and rotates about the bottom anchor", () => {
    const dims = { at: [10, 20, -8], length: 128, width: 64, height: 64, yaw: 90 };
    const stairs = architecture({ kind: "stairs", ...dims, steps: 4 });
    expect(stairs.map(b => brushBBox(b)!.max)).toEqual([
      [42, -12, 8], [42, 20, 24], [42, 52, 40], [42, 84, 56],
    ]);
    const ramp = architecture({ kind: "ramp", ...dims });
    expect(ramp[0].planes).toHaveLength(5);
    expect(unionBBox(ramp)).toEqual({ min: [-22, -44, -8], max: [42, 84, 56] });
    expect(solid(ramp, [10, 20, 24])).toBe(true);
    expect(solid(ramp, [10, 20, 25])).toBe(false);
    expect(solid(ramp, [10, -44, -7])).toBe(false);
    expect(solid(ramp, [10, 84, 56])).toBe(true);
  });

  it("uses an inscribed cylinder and a hollow CCW band with shared seams", () => {
    const dims = { at, radius: 96, height: 48, segments: 8 };
    const cylinder = architecture({ kind: "cylinder", ...dims });
    expect(cylinder).toHaveLength(1);
    expect(cylinder[0].planes).toHaveLength(10);
    expect(solid(cylinder, [0, 0, 32])).toBe(true);
    const ring = architecture({ kind: "ring", ...dims, thickness: 16 });
    expect(ring).toHaveLength(8);
    expect(unionBBox(ring)).toEqual(unionBBox(cylinder));
    expect(solid(ring, [0, 0, 32])).toBe(false);
    for (let i = 0; i < 360; i++) {
      const a = i * Math.PI / 180;
      expect(solid(ring, [84 * Math.cos(a), 84 * Math.sin(a), 32])).toBe(true);
    }
    const curve = architecture({ kind: "curve", ...dims, thickness: 16, start: 45, yaw: 45, angle: 90 });
    expect(solid(curve, [-60, 60, 10])).toBe(true);
    expect(solid(curve, [60, 60, 10])).toBe(false);
  });

  it("fits centered openings in both ends without cutting floor or ceiling", () => {
    const dims = { at, length: 256, width: 192, height: 160, thickness: 16 };
    const room = architecture({ kind: "room", ...dims });
    const hall = architecture({ kind: "corridor", ...dims });
    const doors = architecture({ kind: "room", ...dims, openingWidth: 96, openingHeight: 96 });
    for (const x of [-120, 120]) {
      expect(solid(room, [x, 0, 40])).toBe(true);
      expect(solid(hall, [x, 0, 40])).toBe(false);
      expect(solid(doors, [x, 0, 40])).toBe(false);
      expect(solid(doors, [x, 49, 40])).toBe(true);
      expect(solid(doors, [x, 0, 113])).toBe(true);
      expect(solid(doors, [x, 0, 15])).toBe(true);
      expect(solid(hall, [x, 0, 150])).toBe(true);
    }
  });

  it("leaves a passage below the arch and a well inside rising spiral treads", () => {
    const arch = architecture({ kind: "arch", at, width: 192, height: 224, thickness: 16, segments: 7 });
    expect(unionBBox(arch)).toEqual({ min: [-16, -96, 0], max: [16, 96, 224] });
    expect(solid(arch, [0, 0, 200])).toBe(false);
    expect(solid(arch, [0, 0, 216])).toBe(true);
    expect(solid(arch, [0, 88, 10])).toBe(true);
    const spiral = architecture({ kind: "spiral-stairs", at, steps: 4, radius: 96, width: 48, height: 64 });
    expect(spiral.map(b => brushBBox(b)!.max[2])).toEqual([16, 32, 48, 64]);
    expect(solid(spiral, [0, 0, 1])).toBe(false);
    expect(solid(spiral, [32, 32, 20])).toBe(false);
    expect(solid(spiral, [32, -32, 20])).toBe(true);
  });

  it("fills or bands an elliptical vault and stacks a column", () => {
    const dims = { at, length: 128, width: 320, height: 240, spring: 160, rise: 64, segments: 2 };
    const fill = architecture({ kind: "vault", ...dims });
    expect(fill).toHaveLength(4);
    expect(solid(fill, [0, 0, 235])).toBe(true);
    expect(solid(fill, [0, 0, 210])).toBe(false);
    expect(solid(fill, [0, 150, 160])).toBe(false);
    expect(solid(fill, [0, 150, 235])).toBe(true);
    const band = architecture({ kind: "vault", ...dims, thickness: 12 });
    expect(band).toHaveLength(4);
    expect(solid(band, [0, 0, 218])).toBe(true);
    expect(solid(band, [0, 0, 200])).toBe(false);
    expect(solid(band, [0, 0, 230])).toBe(false);
    const column = architecture({ kind: "column", at, width: 32, height: 192, base: 16, capital: 16 });
    expect(column).toHaveLength(3);
    expect(solid(column, [0, 0, 8])).toBe(true);
    expect(solid(column, [0, 0, 100])).toBe(true);
    expect(solid(column, [0, 0, 184])).toBe(true);
    expect(solid(column, [18, 0, 100])).toBe(false);
    const rotated = architecture({ kind: "vault", ...dims, yaw: 90 });
    const bounds = unionBBox(rotated)!;
    expect(bounds.max[0] - bounds.min[0]).toBeGreaterThan(300);
    expect(bounds.max[1] - bounds.min[1]).toBeCloseTo(128);
  });

  it("rejects malformed, excessive or degenerate parts as USAGE", () => {
    for (const part of [
      null, [], {}, { kind: "toString", at }, { kind: "stairs" },
      { kind: "stairs", at, steps: 2.5 }, { kind: "stairs", at, steps: 10000 },
      { kind: "ramp", at, yaw: Infinity }, { kind: "ramp", at, length: 0 },
      { kind: "bridge", at: [0, NaN, 0] }, { kind: "catwalk", at, width: "12" },
      { kind: "ramp", at, texture: "bad\n}" }, { kind: "ramp", at, steps: 4 },
      { kind: "cylinder", at, segments: 2 }, { kind: "cylinder", at: [32760, 0, 0] },
      { kind: "curve", at, angle: 0.00001 }, { kind: "ring", at, segments: 2 },
      { kind: "ring", at, radius: 32, thickness: 32 }, { kind: "curve", at, angle: 361 },
      { kind: "room", at, height: 32, thickness: 16 }, { kind: "corridor", at, openingWidth: 999 },
      { kind: "arch", at, height: 32 }, { kind: "spiral-stairs", at, steps: 0 },
    ]) {
      expect(() => architecture(part)).toThrowError(expect.objectContaining({ code: "USAGE" }));
      expect(() => architecture(part)).toThrowError(CodedError);
    }
  });
});
