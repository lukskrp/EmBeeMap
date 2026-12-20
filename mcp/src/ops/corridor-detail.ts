import { boxBrush } from "../../../src/lib/sample";
import type { Brush, BrushPlane, Patch, PatchVert } from "../../../src/types/entities";
import type { PlannedRun } from "./corridor-plan";

type Point = [number, number];
type Plane2 = [number, number, number];

/** Interior ceiling plane. All profile coordinates are relative to the floor. */
export const CEILING = 240;

export type ProfileName =
  | "rectangular" | "chamfered" | "vaulted"
  | "reinforced" | "industrial" | "arched";

export interface ProfileShape {
  /** Soffit polyline from the left wall to the right wall, y increasing. */
  points: Point[];
  /** Height where the profile meets the wall. */
  spring: number;
}

/**
 * Convex soffit polyline for one corridor profile. Segments are chords of the
 * intended curve; each chord becomes one convex roof brush. Points are always
 * ordered left to right so adjacent brushes share exact endpoint pairs.
 */
export function profileShape(profile: ProfileName, width: number, segments = 1): ProfileShape {
  const w = width / 2;
  const curve = (spring: number, rise: number): ProfileShape => {
    const n = Math.max(1, segments);
    return {
      spring,
      points: Array.from({ length: 2 * n + 1 }, (_, i) => {
        const t = (i - n) / n;
        return [w * t, spring + rise * Math.sqrt(Math.max(0, 1 - t * t))];
      }),
    };
  };
  switch (profile) {
    case "rectangular":
      return { points: [[-w, CEILING], [w, CEILING]], spring: CEILING };
    case "chamfered": {
      const c = Math.min(48, width / 6);
      return { points: [[-w, 192], [-w + c, CEILING], [w - c, CEILING], [w, 192]], spring: 192 };
    }
    case "reinforced": {
      const c = Math.min(40, width / 8);
      return {
        points: [[-w, 176], [-w + c, 208], [-w + 2 * c, CEILING],
          [w - 2 * c, CEILING], [w - c, 208], [w, 176]],
        spring: 176,
      };
    }
    case "industrial": {
      const c = Math.min(32, width / 10);
      return {
        points: [[-w, 144], [-w + c, 176], [-w + 2 * c, 208], [-w + 3 * c, 224],
          [w - 3 * c, 224], [w - 2 * c, 208], [w - c, 176], [w, 144]],
        spring: 144,
      };
    }
    case "vaulted":
      return curve(160, 64);
    case "arched":
      return curve(144, 80);
  }
}

/**
 * Extrude a CCW convex outline in the local (Y,Z) plane along X. Plane order
 * follows architecture.ts and boxBrush: the cross product of the second and
 * third points from the first points into the solid.
 */
function prism(outline: Point[], x0: number, x1: number,
  centreY: number, floorZ: number, texture: string): Brush {
  const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
  const layer = (x: number) => outline.map(([u, v]) => [x, centreY + u, floorZ + v] as Plane2);
  const a = layer(lo), b = layer(hi);
  const plane = (p1: Plane2, p2: Plane2, p3: Plane2): BrushPlane => ({
    p1: [...p1], p2: [...p2], p3: [...p3], texture,
    xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1,
  });
  const planes = [plane(a[0], a[1], a[2]), plane(b[0], b[2], b[1])];
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    planes.push(plane(a[i], b[i], a[j]));
  }
  return { planes };
}

/** Drop repeated corners, which a soffit touching the ceiling produces. */
function outline(points: Point[]): Point[] {
  const out = points.filter((p, i) => i === 0 || p[0] !== points[i - 1][0] || p[1] !== points[i - 1][1]);
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
}

/** Solid between the soffit and the ceiling for every non-flat chord. */
export function fillBrushes(shape: ProfileShape, x0: number, x1: number,
  centreY: number, floorZ: number, texture: string): Brush[] {
  const brushes: Brush[] = [];
  for (let i = 0; i + 1 < shape.points.length; i++) {
    const [y0, z0] = shape.points[i], [y1, z1] = shape.points[i + 1];
    if (z0 === z1) continue;
    const o = outline([[y0, z0], [y1, z1], [y1, CEILING], [y0, CEILING]]);
    if (o.length >= 3) brushes.push(prism(o, x0, x1, centreY, floorZ, texture));
  }
  return brushes;
}

/** Band hanging below the soffit, following the same chords. */
export function ribBrushes(shape: ProfileShape, x0: number, x1: number,
  centreY: number, floorZ: number, depth: number, texture: string): Brush[] {
  const brushes: Brush[] = [];
  for (let i = 0; i + 1 < shape.points.length; i++) {
    const [y0, z0] = shape.points[i], [y1, z1] = shape.points[i + 1];
    if (z0 === z1) continue;
    const o = outline([[y0, z0], [y0, z0 - depth], [y1, z1 - depth], [y1, z1]]);
    if (o.length >= 3) brushes.push(prism(o, x0, x1, centreY, floorZ, texture));
  }
  return brushes;
}

export interface DetailMaterials {
  wall: string;
  ceiling: string;
  accent: string;
}

/** Per-style light entity values and the visible ceiling fixture texture. */
export const LIGHTING_STYLES = {
  neutral: { color: "0.8 0.9 1", intensity: 750, fixture: "textures/kenney/light_ceil" },
  industrial: { color: "1 0.72 0.42", intensity: 650, fixture: "textures/kenney/orange_window" },
  emergency: { color: "1 0.3 0.22", intensity: 500, fixture: "textures/kenney/red_wall" },
  ceremonial: { color: "1 0.85 0.55", intensity: 900, fixture: "textures/kenney/light_window" },
} as const;
export type LightingStyle = keyof typeof LIGHTING_STYLES;

/**
 * Recessed 64u glowing ceiling strip. A flat 3x3 patch faces down: it renders
 * but stays out of brush/solid checks, so it cannot narrow a vault section.
 */
export function lightFixture(style: LightingStyle, at: [number, number, number]): Patch {
  const [x, y, z] = at;
  const verts: PatchVert[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    verts.push({
      xyz: [x - 32 + c * 32, y + 8 - r * 8, z + 208],
      uv: [c / 2, r / 2],
    });
  }
  return { width: 3, height: 3, shader: LIGHTING_STYLES[style].fixture, verts };
}

const ribDepth = { none: 0, low: 8, medium: 12, high: 16 };

/**
 * Phase 3 structural detailing for one generated wing: continuous roof fill
 * over habitable spans, a rib at each span centre and pilasters in the
 * central bay (or every span when ornate). Door, neck and spawn slices stay
 * flat so profiles terminate against existing bulkheads.
 */
export function corridorDetails(run: PlannedRun, materials: DetailMaterials): Brush[] {
  const { level, corridorProfile, pillars, ceilingRibs } = run.detail;
  if (level === "blockout") return [];
  const brushes: Brush[] = [];
  const segments = level === "ornate" ? 2 : 1;
  for (const section of run.sections) {
    if (section.kind !== "run" && section.kind !== "cargo" && section.kind !== "water") continue;
    const a = run.origin[0] + run.sign * section.start;
    const b = run.origin[0] + run.sign * section.end;
    const x0 = Math.min(a, b), x1 = Math.max(a, b);
    const centre = (x0 + x1) / 2, y = run.origin[1], z = run.origin[2];
    const shape = profileShape(corridorProfile as ProfileName, section.inside, segments);
    brushes.push(...fillBrushes(shape, x0, x1, y, z, materials.ceiling));
    const depth = ribDepth[ceilingRibs];
    if (level !== "standard" && depth > 0) {
      brushes.push(...ribBrushes(shape, centre - 8, centre + 8, y, z, depth, materials.accent));
    }
    const central = section.kind === "cargo" || section.kind === "water";
    const utility = run.detail.utilityDetail;
    if (utility !== "none" && central) {
      const sides = utility === "low" ? [1] : [-1, 1];
      const levels = utility === "high" ? 2 : 1;
      for (const side of sides) {
        const wall = y + side * section.inside / 2;
        const inset = wall - side * 12;
        for (let k = 0; k < levels; k++) {
          const low = z + shape.spring - 16 - 16 * k;
          for (const [a, b] of [[x0, centre - 16], [centre + 16, x1]]) {
            if (b - a < 8) continue;
            brushes.push(boxBrush([a, Math.min(wall, inset), low],
              [b, Math.max(wall, inset), low + 8], materials.accent));
          }
        }
      }
    }
    if (pillars !== "none" && (level === "ornate" || central)) {
      const sides = pillars === "paired" ? [-1, 1] : [((run.seeds.supports + section.start) & 1) ? 1 : -1];
      const reserve = (section.inside - run.clearWidth) / 2;
      const depth = Math.max(12, Math.min(24, reserve - 8));
      const h = Math.max(16, shape.spring - Math.max(8, ribDepth[ceilingRibs]));
      for (const side of sides) {
        const wall = y + side * section.inside / 2;
        const inner = wall - side * depth;
        brushes.push(boxBrush([centre - 12, Math.min(wall, inner), z],
          [centre + 12, Math.max(wall, inner), z + h - 8], materials.wall));
        brushes.push(boxBrush([centre - 16, Math.min(wall, inner - side * 4), z + h - 8],
          [centre + 16, Math.max(wall, inner - side * 4), z + h], materials.accent));
      }
    }
  }
  return brushes;
}
