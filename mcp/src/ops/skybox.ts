// Skybox shell: 4 perimeter walls + a lid, enclosing a map so the game renders
// sky instead of the void flicker. Inner faces carry the sky shader, outer and
// edge faces are caulk (never visible, skipped by the renderer).
//
// Texture convention matches the rest of the project (full `textures/...` and
// `system/...` keys). The compiler staging step strips one leading `textures/`
// for this q3map2 build, turning `skies/yavin` into the correct BSP shader
// name `textures/skies/yavin` — verified against stock JA BSPs.
import type { Brush, BrushPlane } from "../../../src/types/entities";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";

export interface SkyboxArgs {
  /** Outer shell bounds. */
  min: [number, number, number];
  max: [number, number, number];
  /** Lid top. Walls run min[2]..lid, lid slab lid..lid+16. */
  lid: number;
  /** Full sky texture key, e.g. textures/skies/yavin. */
  sky?: string;
  wallThickness?: number;
}

type V3 = [number, number, number];

function plane(p1: V3, p2: V3, p3: V3, texture: string): BrushPlane {
  return { p1, p2, p3, texture, xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 };
}

/** One texture per outward face direction. */
export interface FaceTextures { px: string; nx: string; py: string; ny: string; pz: string; nz: string }

/**
 * Axis-aligned box with one texture per outward direction. Point orders are
 * identical to sample.ts boxBrush (whose maps render with correct facing).
 */
export function dirBox(min: V3, max: V3, t: FaceTextures): Brush {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  return {
    planes: [
      plane([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], t.nx),
      plane([x1, y0, z0], [x1, y1, z1], [x1, y1, z0], t.px),
      plane([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], t.ny),
      plane([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], t.py),
      plane([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], t.nz),
      plane([x0, y0, z1], [x0, y1, z1], [x1, y1, z1], t.pz),
    ],
  };
}

const CAULK = "system/caulk";

export function skyboxPlaceOp(proj: LoadedProject, a: SkyboxArgs): Record<string, unknown> {
  const sky = (a.sky ?? "textures/skies/yavin").trim();
  if (!sky) throw new CodedError("USAGE", "sky must be a shader key (e.g. textures/skies/yavin)");
  const T = a.wallThickness ?? 16;
  if (!(T >= 8)) throw new CodedError("USAGE", "wallThickness must be >= 8");
  const [x0, y0, z0] = a.min, [x1, y1] = a.max, lid = a.lid;
  if (!(x1 - x0 >= 64 && y1 - a.min[1] >= 64 && lid - z0 >= 64)) {
    throw new CodedError("USAGE", "skybox bounds too small (need >= 64u in x, y, and z)");
  }
  if (!(x0 < x1 && y0 < y1 && z0 < lid)) throw new CodedError("USAGE", "min must be below max in every axis");
  const walls = [
    // North (max y): inner face (-y) is sky.
    dirBox([x0, y1 - T, z0], [x1, y1, lid], { px: CAULK, nx: CAULK, py: CAULK, ny: sky, pz: CAULK, nz: CAULK }),
    // South: inner face (+y) is sky.
    dirBox([x0, y0, z0], [x1, y0 + T, lid], { px: CAULK, nx: CAULK, py: sky, ny: CAULK, pz: CAULK, nz: CAULK }),
    // West (min x): inner face (+x) is sky.
    dirBox([x0, y0 + T, z0], [x0 + T, y1 - T, lid], { px: sky, nx: CAULK, py: CAULK, ny: CAULK, pz: CAULK, nz: CAULK }),
    // East: inner face (-x) is sky.
    dirBox([x1 - T, y0 + T, z0], [x1, y1 - T, lid], { px: CAULK, nx: sky, py: CAULK, ny: CAULK, pz: CAULK, nz: CAULK }),
    // Lid: bottom face (-z) is sky.
    dirBox([x0, y0, lid], [x1, y1, lid + 16], { px: CAULK, nx: CAULK, py: CAULK, ny: CAULK, pz: CAULK, nz: sky }),
  ];
  const { tint, src } = normalizeEditorArrays(proj.file);
  for (const b of walls) {
    proj.file.mapDoc.worldBrushes.push(b);
    tint.push(null);
    src.push(null);
  }
  return {
    kind: "skybox", count: walls.length, sky,
    bounds: { min: a.min, max: [x1, y1, lid + 16] as V3 },
  };
}
