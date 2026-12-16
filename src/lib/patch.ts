// Patch (patchDef2) pure helpers: degeneracy audit + geometry ops.
// Patches are surfaces, not solids — these mirror the brush helper family
// (gizmo.ts) in spirit but never enter solid paths (overlap SAT, resize,
// terrain, rooms). Rotation convention matches gizmo.rotatePointZ exactly
// (duplicated here to avoid an import cycle: gizmo imports patchCentroid).
import type { Patch } from "../types/entities";

type V3 = [number, number, number];

/** Why a patch would be dropped at compile, or null when it is healthy. */
export function patchDegeneracy(p: Patch): string | null {
  const { width: w, height: h, verts } = p;
  if (w < 2 || h < 2) return "grid smaller than 2x2";
  if (verts.length !== w * h) return "control-vert count mismatch";
  const bb = patchBBox(p);
  const spans = [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]];
  const live = spans.filter((s) => s > 1e-6).length;
  if (live === 0) return "all control points coincide";
  if (live === 1) return "control points are collinear";
  const at = (r: number, c: number) => verts[r * h + c]!.xyz;
  const dup = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 1e-6;
  let zeroCells = 0;
  for (let r = 0; r < w - 1; r++) {
    for (let c = 0; c < h - 1; c++) {
      const a = at(r, c), b = at(r, c + 1), cc = at(r + 1, c), d = at(r + 1, c + 1);
      if (dup(a, b) || dup(cc, d) || dup(a, cc) || dup(b, d)) zeroCells++;
    }
  }
  if (zeroCells > 0) return `${zeroCells} zero-area cell${zeroCells === 1 ? "" : "s"} (duplicate consecutive control points)`;
  return null;
}

export function patchBBox(p: Patch): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of p.verts) {
    for (let a = 0; a < 3; a++) {
      if (v.xyz[a]! < min[a]!) min[a] = v.xyz[a]!;
      if (v.xyz[a]! > max[a]!) max[a] = v.xyz[a]!;
    }
  }
  if (!p.verts.length) return { min: [0, 0, 0], max: [0, 0, 0] };
  return { min, max };
}

/** Mean of control xyz (the gizmo anchor for patch-only entities). */
export function patchCentroid(p: Patch): V3 {
  if (!p.verts.length) return [0, 0, 0];
  const c: V3 = [0, 0, 0];
  for (const v of p.verts) { c[0] += v.xyz[0]; c[1] += v.xyz[1]; c[2] += v.xyz[2]; }
  const n = p.verts.length;
  return [c[0] / n, c[1] / n, c[2] / n];
}

export function clonePatch(p: Patch): Patch {
  return {
    width: p.width, height: p.height, shader: p.shader,
    verts: p.verts.map((v) => ({ xyz: [...v.xyz] as V3, uv: [...v.uv] as [number, number] })),
  };
}

export function translatePatch(p: Patch, delta: V3): Patch {
  return {
    width: p.width, height: p.height, shader: p.shader,
    verts: p.verts.map((v) => ({
      xyz: [v.xyz[0] + delta[0], v.xyz[1] + delta[1], v.xyz[2] + delta[2]] as V3,
      uv: [...v.uv] as [number, number],
    })),
  };
}

/** Yaw all control xyz about a Z pivot (same convention as gizmo.rotatePointZ); uv untouched. */
export function rotatePatchYaw(p: Patch, pivot: V3, yawDeg: number): Patch {
  if ((((yawDeg % 360) + 360) % 360) === 0) return p;
  const r = (yawDeg * Math.PI) / 180;
  const c = Math.cos(r), s = Math.sin(r);
  return {
    width: p.width, height: p.height, shader: p.shader,
    verts: p.verts.map((v) => {
      const x = v.xyz[0] - pivot[0], y = v.xyz[1] - pivot[1];
      return {
        xyz: [pivot[0] + x * c - y * s, pivot[1] + x * s + y * c, v.xyz[2]] as V3,
        uv: [...v.uv] as [number, number],
      };
    }),
  };
}

/**
 * Translate one control vertex by a delta. `joint` (Ctrl-drag) also moves
 * the patch's immediate row/column neighbours with a smooth falloff, so
 * dragging a single point doesn't tear the arch into a spike. Grid indices:
 * vert[r * height + c], width = outer rows. UVs are never touched.
 */
export function movePatchControlVert(p: Patch, vert: number, delta: V3, joint = false): Patch {
  if (vert < 0 || vert >= p.verts.length) return p;
  const r = Math.floor(vert / p.height), c = vert % p.height;
  const weight = (rr: number, cc: number): number => {
    if (!joint) return rr === r && cc === c ? 1 : 0;
    const d = Math.max(Math.abs(rr - r), Math.abs(cc - c));
    return d === 0 ? 1 : d === 1 ? 0.5 : 0;
  };
  return {
    width: p.width, height: p.height, shader: p.shader,
    verts: p.verts.map((v, i) => {
      const k = weight(Math.floor(i / p.height), i % p.height);
      if (k === 0) return v;
      return {
        xyz: [v.xyz[0] + k * delta[0], v.xyz[1] + k * delta[1], v.xyz[2] + k * delta[2]] as V3,
        uv: [...v.uv] as [number, number],
      };
    }),
  };
}
