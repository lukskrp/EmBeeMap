import { describe, expect, it } from "vitest";
import { brushBBox } from "../../src/lib/gizmo";
import { brushesOverlap } from "../../src/lib/overlap";
import { generateMapOp } from "../src/ops/generation";
import { layoutOptions } from "../src/ops/layout-options";
import { planRun } from "../src/ops/corridor-plan";
import {
  CEILING, corridorDetails, fillBrushes, profileShape, ribBrushes, type ProfileName,
} from "../src/ops/corridor-detail";

const profiles: ProfileName[] = ["rectangular", "chamfered", "vaulted", "reinforced", "industrial", "arched"];
const classes = [
  { name: "narrow", shell: 192, clear: 128 },
  { name: "medium", shell: 320, clear: 224 },
  { name: "wide", shell: 496, clear: 384 },
];
const materials = { wall: "test/wall", accent: "test/accent" };

function run(profile: ProfileName, level = "decorated") {
  const o = layoutOptions({
    version: 2, preset: "reactor-complex", seed: 7,
    detailing: { corridorProfile: profile, level },
  });
  return planRun(o, 0, 0, [768, 0, 0], 1, 1024, false);
}

function normalLengths(brushes: ReturnType<typeof fillBrushes>) {
  return brushes.flatMap(b => b.planes.map(({ p1, p2, p3 }) => {
    const a = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
    const c = [p3[0] - p1[0], p3[1] - p1[1], p3[2] - p1[2]];
    const n = [a[1] * c[2] - a[2] * c[1], a[2] * c[0] - a[0] * c[2], a[0] * c[1] - a[1] * c[0]];
    return Math.hypot(...n);
  }));
}

describe("corridor detailing", () => {
  it.each(profiles.flatMap(profile => classes.map(c => [profile, c] as const)))(
    "%s keeps headroom across a %s corridor", (profile, { shell, clear }) => {
      for (const segments of [1, 2, 3]) {
        const shape = profileShape(profile, shell, segments);
        expect(shape.points[0][0]).toBe(-shell / 2);
        expect(shape.points.at(-1)![0]).toBe(shell / 2);
        for (let i = 1; i < shape.points.length; i++) {
          expect(shape.points[i][0]).toBeGreaterThan(shape.points[i - 1][0]);
        }
        for (const [y, z] of shape.points) {
          expect(z).toBeGreaterThanOrEqual(shape.spring);
          expect(z).toBeLessThanOrEqual(CEILING);
          if (y === 0) expect(z).toBeGreaterThanOrEqual(160);
          if (Math.abs(y) <= clear / 2) expect(z).toBeGreaterThanOrEqual(128);
        }
        const fill = fillBrushes(shape, 0, 128, 0, 0, materials.wall);
        expect(normalLengths(fill).every(n => n > 1e-6)).toBe(true);
        for (const brush of fill) {
          const bounds = brushBBox(brush)!;
          expect(bounds.min[1]).toBeGreaterThanOrEqual(-shell / 2 - 1e-7);
          expect(bounds.max[1]).toBeLessThanOrEqual(shell / 2 + 1e-7);
          expect(bounds.max[2]).toBeLessThanOrEqual(CEILING + 1e-7);
        }
      }
    });

  it("keeps ribs outside the fill and adjacent facets touching", () => {
    const shape = profileShape("vaulted", 320, 2);
    const fill = fillBrushes(shape, 0, 128, 0, 0, materials.wall);
    const rib = ribBrushes(shape, 64, 80, 0, 0, 12, materials.accent);
    expect(fill.length).toBe(4);
    expect(rib.length).toBe(4);
    for (const a of fill) for (const b of fill) if (a !== b) expect(brushesOverlap(a, b)).toBe(false);
    for (const a of fill) for (const b of rib) expect(brushesOverlap(a, b)).toBe(false);
  });

  it("is deterministic and stays between the door and spawn bulkheads", () => {
    const planned = run("vaulted");
    const details = corridorDetails(planned, materials);
    expect(corridorDetails(planned, materials)).toEqual(details);
    expect(details.length).toBeGreaterThan(0);
    for (const brush of details) {
      const bounds = brushBBox(brush)!;
      // Hub door occupies [-16,16]; the spawn frame is at length (+-8).
      expect(bounds.min[0]).toBeGreaterThanOrEqual(planned.origin[0] + 16);
      expect(bounds.max[0]).toBeLessThanOrEqual(planned.origin[0] + planned.length - 8);
    }
  });

  it.each(profiles)("generates a valid %s reactor", profile => {
    const result = generateMapOp({
      layout: { detailing: { corridorProfile: profile } },
      dryRun: true,
    });
    expect(result.ok, result.error ?? undefined).toBe(true);
    const data = result.data as {
      diagnostics: { errors: string[]; routesClear: number };
    };
    expect(data.diagnostics.errors).toEqual([]);
    expect(data.diagnostics.routesClear).toBeGreaterThan(0);
  });

  it("builds no roof brushes for a plain rectangular profile", () => {
    const shape = profileShape("rectangular", 320);
    expect(fillBrushes(shape, 0, 128, 0, 0, materials.wall)).toEqual([]);
    expect(ribBrushes(shape, 0, 16, 0, 0, 12, materials.accent)).toEqual([]);
  });

  it("supports short spans and rotated architecture parts", () => {
    const shape = profileShape("arched", 320, 3);
    const short = fillBrushes(shape, -4, 4, 0, 0, materials.wall);
    expect(short.length).toBe(shape.points.length - 1);
    expect(normalLengths(short).every(n => n > 1e-6)).toBe(true);
  });
});
