// RTS camera rig (Phase A): polar framing math for the top-down default view.
// polar = angle from +Z (0 = directly overhead, PI/2 = horizon).
// The viewport keeps OrbitControls; this only computes where Reset/initial put it.
import type { Brush } from "../types/entities";

export type V3 = [number, number, number];
export type CamMode = "rts" | "interior";

export interface Fit {
  center: V3;
  dist: number;
  span: V3;
}

/** RTS tilt: 55° off vertical — map reads as a layout, walls still have presence. */
export const RTS_POLAR = 0.96;
/** Never orbit below the horizon in RTS mode (radians from +Z). */
export const RTS_MAX_POLAR = 1.35;

/** Frame the whole map: bbox over brush corners + entity origins. */
export function computeFit(mapDoc: { worldBrushes: Brush[]; worldPatches?: { verts: { xyz: V3 }[] }[]; entities: { origin?: V3; brushes?: Brush[]; patches?: { verts: { xyz: V3 }[] }[] }[] }): Fit {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const eat = (p: V3) => {
    minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); minZ = Math.min(minZ, p[2]);
    maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); maxZ = Math.max(maxZ, p[2]);
  };
  for (const b of mapDoc.worldBrushes) for (const p of b.planes) { eat(p.p1); eat(p.p2); eat(p.p3); }
  for (const p of mapDoc.worldPatches ?? []) for (const v of p.verts) eat(v.xyz);
  for (const e of mapDoc.entities) {
    if (e.origin) eat(e.origin);
    for (const b of e.brushes ?? []) for (const p of b.planes) { eat(p.p1); eat(p.p2); eat(p.p3); }
    for (const p of e.patches ?? []) for (const v of p.verts) eat(v.xyz);
  }
  if (!isFinite(minX)) return { center: [0, 0, 60], dist: 1200, span: [512, 512, 256] };
  const center: V3 = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
  const span: V3 = [Math.max(maxX - minX, 1), Math.max(maxY - minY, 1), Math.max(maxZ - minZ, 1)];
  const radius = Math.hypot(span[0], span[1], span[2]) / 2;
  return { center, dist: Math.max(radius * 2.1, 400), span };
}

/** Polar (azimuth around Z, polar off +Z, distance) to world position. */
export function polarToCart(azimuth: number, polar: number, distance: number, target: V3): V3 {
  return [
    target[0] + distance * Math.sin(polar) * Math.cos(azimuth),
    target[1] + distance * Math.sin(polar) * Math.sin(azimuth),
    target[2] + distance * Math.cos(polar)
  ];
}

/** RTS default: high above the map center, tilted, looking down from the south. */
export function rtsFrame(fit: Fit): { pos: V3; target: V3 } {
  return { pos: polarToCart(-Math.PI / 2, RTS_POLAR, fit.dist, fit.center), target: [...fit.center] as V3 };
}

/** Legacy interior three-quarter view: mappers work INSIDE the map. */
export function interiorFrame(fit: Fit): { pos: V3; target: V3 } {
  return {
    pos: [
      fit.center[0] + fit.span[0] * 0.30,
      fit.center[1] - fit.span[1] * 0.33,
      fit.center[2] + fit.span[2] * 0.20
    ],
    target: [...fit.center] as V3
  };
}

/**
 * Arrow-key pan offset (edit mode): camera-relative slide on the ground plane,
 * applied to BOTH camera position and orbit target. `forward` is the
 * camera→target vector (any length, z tolerated); `keys` holds held
 * `KeyboardEvent.key` values. Speed scales with zoom distance so it feels the
 * same close up and far away; Shift triples it. Zero vector when idle.
 */
export function panOffset(forward: V3, keys: ReadonlySet<string>, dist: number, dt: number, fast: boolean): V3 {
  const fx = forward[0], fy = forward[1];
  const len = Math.hypot(fx, fy);
  if (len < 1e-6 || keys.size === 0) return [0, 0, 0];
  const nx = fx / len, ny = fy / len;
  // Screen-right for a Z-up camera looking along (nx, ny).
  const rx = ny, ry = -nx;
  let dx = 0, dy = 0;
  if (keys.has("ArrowUp")) { dx += nx; dy += ny; }
  if (keys.has("ArrowDown")) { dx -= nx; dy -= ny; }
  if (keys.has("ArrowRight")) { dx += rx; dy += ry; }
  if (keys.has("ArrowLeft")) { dx -= rx; dy -= ry; }
  const m = Math.hypot(dx, dy);
  if (m < 1e-9) return [0, 0, 0];
  const step = Math.max(64, dist * 1.2) * (fast ? 3 : 1) * Math.max(0, dt);
  return [(dx / m) * step, (dy / m) * step, 0];
}

const KEY = "emmeemap.camMode";

/** Live orbit pose, tapped by the viewport render loop (~6Hz). Null until the
 * 3D view mounts once — bookmark saves fall back to the default framing. */
let livePose: { pos: V3; target: V3 } | null = null;

/** Viewport render loop calls this with the current camera + orbit target. */
export function reportCameraPose(pos: V3, target: V3): void {
  livePose = { pos: [...pos] as V3, target: [...target] as V3 };
}

/** Last reported pose (a copy), or null when the viewport never mounted. */
export function currentCameraPose(): { pos: V3; target: V3 } | null {
  return livePose ? { pos: [...livePose.pos] as V3, target: [...livePose.target] as V3 } : null;
}

/** View preference (NOT project state — same framing every map you open). */
export function loadCamMode(): CamMode {
  try {
    return localStorage.getItem(KEY) === "interior" ? "interior" : "rts";
  } catch {
    return "rts";
  }
}

export function saveCamMode(mode: CamMode): void {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* private mode etc. — framing just won't persist */
  }
}
