// Minimal Wavefront OBJ reader: v/vt/vn + f (all index forms, fan-triangulated).
// Uses supplied normals when present, else flat-shades (non-indexed fallback).
import { ParsedModel } from "./types";

const MAX = 500_000;

export function parseObj(bytes: Uint8Array): ParsedModel {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  const pos: number[][] = [];
  const nor: number[][] = [];
  const faces: { vi: number[]; ni: number[] }[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === "v" && parts.length >= 4) {
      pos.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (parts[0] === "vn" && parts.length >= 4) {
      nor.push([parseFloat(parts[1]), parseFloat(parts[2]), parseFloat(parts[3])]);
    } else if (parts[0] === "f" && parts.length >= 4) {
      const vi: number[] = [];
      const ni: number[] = [];
      for (const tok of parts.slice(1)) {
        const [vs, , ns] = tok.split("/");
        const vii = parseInt(vs, 10);
        vi.push(vii < 0 ? pos.length + vii : vii - 1);
        ni.push(ns ? (parseInt(ns, 10) < 0 ? nor.length + parseInt(ns, 10) : parseInt(ns, 10) - 1) : -1);
      }
      // Fan-triangulate n-gons (cap corners against pathological lines).
      const n = Math.min(vi.length, 64);
      for (let k = 1; k + 1 < n; k++) {
        faces.push({ vi: [vi[0], vi[k], vi[k + 1]], ni: [ni[0], ni[k], ni[k + 1]] });
      }
    }
    if (pos.length > MAX) throw new Error("OBJ vert count out of range");
  }
  if (pos.length < 3) throw new Error("OBJ has no vertices");
  if (!faces.length) throw new Error("OBJ has no faces");
  const hasNormals = faces.some((f) => f.ni.every((x) => x >= 0 && x < nor.length));
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  if (hasNormals) {
    const keyOf = (vi: number, ni: number) => `${vi}/${ni}`;
    const seen = new Map<string, number>();
    for (const f of faces) {
      for (let k = 0; k < 3; k++) {
        const key = keyOf(f.vi[k], f.ni[k]);
        let idx = seen.get(key);
        if (idx === undefined) {
          const p = pos[f.vi[k]];
          const nn = f.ni[k] >= 0 && f.ni[k] < nor.length ? nor[f.ni[k]] : [0, 0, 1];
          if (!p) throw new Error("OBJ face references a missing vertex");
          idx = positions.length / 3;
          positions.push(p[0], p[1], p[2]);
          normals.push(nn[0], nn[1], nn[2]);
          seen.set(key, idx);
        }
        indices.push(idx);
      }
    }
  } else {
    for (const f of faces) {
      const a = pos[f.vi[0]], b = pos[f.vi[1]], c = pos[f.vi[2]];
      if (!a || !b || !c) throw new Error("OBJ face references a missing vertex");
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      const base = positions.length / 3;
      positions.push(...a, ...b, ...c);
      for (let k = 0; k < 3; k++) normals.push(nx, ny, nz);
      indices.push(base, base + 1, base + 2);
    }
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      if (positions[i + a] < min[a]) min[a] = positions[i + a];
      if (positions[i + a] > max[a]) max[a] = positions[i + a];
    }
  }
  return {
    format: "obj",
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    shaderNames: [],
    surfaces: [{ name: "mesh", triCount: faces.length, vertCount: positions.length / 3 }],
    bounds: { min, max },
  };
}
