import { describe, expect, it } from "vitest";
import { brushBBox } from "../../src/lib/gizmo";
import { brushesOverlap } from "../../src/lib/overlap";
import { facility } from "../src/ops/facility";
import { generateMapOp } from "../src/ops/generation";
import { layoutOptions } from "../src/ops/layout-options";
import { planRun } from "../src/ops/corridor-plan";
import {
  CEILING, corridorDetails, fillBrushes, LIGHTING_STYLES, lightFixture,
  profileShape, ribBrushes, type ProfileName,
} from "../src/ops/corridor-detail";

const profiles: ProfileName[] = ["rectangular", "chamfered", "vaulted", "reinforced", "industrial", "arched"];
const classes = [
  { name: "narrow", shell: 192, clear: 128 },
  { name: "medium", shell: 320, clear: 224 },
  { name: "wide", shell: 496, clear: 384 },
];
const materials = { wall: "test/wall", ceiling: "test/ceil", accent: "test/accent" };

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
    const { brushes: details, report } = corridorDetails(planned, materials);
    expect(corridorDetails(planned, materials)).toEqual({ brushes: details, report });
    expect(details.length).toBeGreaterThan(0);
    expect(report.spans).toBe(3);
    expect(report.brushes).toBe(details.length);
    expect(report.budget.brushes).toBeLessThanOrEqual(report.budget.cap);
    expect(report.skipped).toEqual([]);
    expect(report.byFeature.fill).toBeGreaterThan(0);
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

  it("adds styled light patches in v2 but nothing to legacy v1", () => {
    for (const style of Object.keys(LIGHTING_STYLES) as (keyof typeof LIGHTING_STYLES)[]) {
      const patch = lightFixture(style, [100, 200, 0]);
      expect(patch.width).toBe(3);
      expect(patch.height).toBe(3);
      expect(patch.verts).toHaveLength(9);
      expect(patch.shader).toBe(LIGHTING_STYLES[style].fixture);
      const [p1, p2] = [patch.verts[0].xyz, patch.verts[1].xyz];
      const p3 = patch.verts[3].xyz;
      const n = [
        (p2[1] - p1[1]) * (p3[2] - p1[2]) - (p2[2] - p1[2]) * (p3[1] - p1[1]),
        (p2[2] - p1[2]) * (p3[0] - p1[0]) - (p2[0] - p1[0]) * (p3[2] - p1[2]),
        (p2[0] - p1[0]) * (p3[1] - p1[1]) - (p2[1] - p1[1]) * (p3[0] - p1[0]),
      ];
      expect(n[2]).toBeLessThan(0); // visible from below
    }
    const v2 = facility(layoutOptions({ preset: "reactor-complex", seed: 4821 }));
    expect(v2.doc.worldPatches).toHaveLength(12);
    const v1 = facility(layoutOptions({ version: 1, preset: "reactor-complex", seed: 4821 }));
    expect(v1.doc.worldPatches).toBeUndefined();
  });

  it("adds wall utilities only when requested and never in the clear strip", () => {
    const planned = (utilityDetail: string) => planRun(
      layoutOptions({ version: 2, preset: "reactor-complex", seed: 7, detailing: { utilityDetail } }),
      0, 0, [768, 0, 0], 1, 1024, false);
    const none = corridorDetails(planned("none"), materials);
    const low = corridorDetails(planned("low"), materials);
    const high = corridorDetails(planned("high"), materials);
    expect(low.brushes.length).toBeGreaterThan(none.brushes.length);
    expect(high.brushes.length).toBeGreaterThan(low.brushes.length);
    expect(none.report.byFeature.utility).toBe(0);
    expect(high.report.byFeature.utility).toBe(8);
    const run = planned("high");
    const section = run.sections.find(s => s.kind === "cargo")!;
    for (const brush of high.brushes) {
      const bounds = brushBBox(brush)!;
      expect(bounds.min[1]).toBeGreaterThanOrEqual(run.origin[1] - section.inside / 2 - 1e-7);
      expect(bounds.max[1]).toBeLessThanOrEqual(run.origin[1] + section.inside / 2 + 1e-7);
    }
  });

  it("repeats the same document and detail report for the same seed", () => {
    const args = { layout: { preset: "reactor-complex", seed: 4821 }, dryRun: true };
    expect(generateMapOp(args)).toEqual(generateMapOp(args));
  }, 20000);

  it("reserves stairs, ramps, lifts, shaft rims, spawns and the objective", () => {
    const result = generateMapOp({ layout: { preset: "reactor-complex", seed: 4821, layout: { rooms: 14 } }, dryRun: true });
    expect(result.ok).toBe(true);
    const data = result.data as { reservations: { exclusions: { kind: string }[] } };
    const kinds = new Set(data.reservations.exclusions.map(e => e.kind));
    for (const kind of ["stairs", "ramp", "lift-and-controls", "shaft-rim", "spawn", "objective-use"]) {
      expect(kinds).toContain(kind);
    }
  });

  it("supports short spans and rotated architecture parts", () => {
    const shape = profileShape("arched", 320, 3);
    const short = fillBrushes(shape, -4, 4, 0, 0, materials.wall);
    expect(short.length).toBe(shape.points.length - 1);
    expect(normalLengths(short).every(n => n > 1e-6)).toBe(true);
  });
});
