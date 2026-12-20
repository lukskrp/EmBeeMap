// Patch tessellation for preview: bicubic Bezier over 3x3 control blocks
// for q3-native odd grids (3,5,9,…), Catmull-Rom fallback otherwise.
// Preview only — the engine tessellates the preserved control grid itself
// (default r_subdivisions=4 ⇒ S2-equivalent): its ~2.3u chord ghost on the
// measured 5x5/9x9 fixtures is engine-side; preview (S<=8, <=16384 tris) is
// within <=0.18u of the true curve. W112 uses a separate S=4 lattice; cap 16384.
import type { Patch } from "../types/entities";

export interface Tessellation {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  /** Lattice rows (iu dimension): vertex index = iu * nv + iv. */
  nu: number;
  /** Lattice columns (iv dimension). */
  nv: number;
}

/**
 * Optional tessellation density. `subdivision` = subdivisions per Bezier
 * 3x3 cell (Bezier path) or per control cell (Catmull-Rom path). Absent /
 * invalid (<= 0, NaN, non-finite) = the historical default density, so
 * existing callers are byte-identical. Still clamped by TRI_CAP.
 */
export interface TessellationOptions {
  subdivision?: number;
}

const TRI_CAP = 16384;

function bern3(t: number): [number, number, number] {
  const u = 1 - t;
  return [u * u, 2 * t * u, t * t];
}

function crWeights(s: number, n: number): { idx: number[]; w: number[] } {
  const seg = Math.max(0, Math.min(Math.floor(s), n - 2));
  const f = s - seg;
  const f2 = f * f, f3 = f2 * f;
  const w = [
    -0.5 * f3 + f2 - 0.5 * f,
    1.5 * f3 - 2.5 * f2 + 1,
    -1.5 * f3 + 2 * f2 + 0.5 * f,
    0.5 * f3 - 0.5 * f2,
  ];
  const idx = [seg - 1, seg, seg + 1, seg + 2].map((i) => Math.max(0, Math.min(n - 1, i)));
  return { idx, w };
}

export function tessellatePatch(p: Patch, opts?: TessellationOptions): Tessellation | null {
  const sub = opts?.subdivision;
  const hasSub = typeof sub === "number" && Number.isFinite(sub) && sub > 0;
  const { width: w, height: h, verts } = p;
  if (w < 2 || h < 2 || verts.length !== w * h) return null;
  const at = (r: number, c: number) => verts[r * h + c]!;

  const bezier = w >= 3 && h >= 3 && w % 2 === 1 && h % 2 === 1;
  let nu: number, nv: number;
  let bezierS = 8;
  const sample = (iu: number, iv: number, out: { xyz: number[]; uv: number[] }) => {
    if (bezier) {
      const cellsW = (w - 1) / 2, cellsH = (h - 1) / 2;
      const S = bezierS;
      const i = Math.min(Math.floor(iu / S), cellsW - 1), j = Math.min(Math.floor(iv / S), cellsH - 1);
      const fu = (iu - i * S) / S, fv = (iv - j * S) / S;
      const bu = bern3(fu), bv = bern3(fv);
      let x = 0, y = 0, z = 0, su = 0, sv = 0;
      for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
        const wt = bu[a]! * bv[b]!;
        const pv = at(2 * i + a, 2 * j + b);
        x += wt * pv.xyz[0]; y += wt * pv.xyz[1]; z += wt * pv.xyz[2];
        su += wt * pv.uv[0]; sv += wt * pv.uv[1];
      }
      out.xyz[0] = x; out.xyz[1] = y; out.xyz[2] = z; out.uv[0] = su; out.uv[1] = sv;
    } else {
      const su = (iu / (nu - 1)) * (w - 1), sv = (iv / (nv - 1)) * (h - 1);
      const cu = crWeights(su, w), cv = crWeights(sv, h);
      let x = 0, y = 0, z = 0, tu = 0, tv = 0;
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
        const wt = cu.w[a]! * cv.w[b]!;
        const pv = at(cu.idx[a]!, cv.idx[b]!);
        x += wt * pv.xyz[0]; y += wt * pv.xyz[1]; z += wt * pv.xyz[2];
        tu += wt * pv.uv[0]; tv += wt * pv.uv[1];
      }
      out.xyz[0] = x; out.xyz[1] = y; out.xyz[2] = z; out.uv[0] = tu; out.uv[1] = tv;
    }
  };

  if (bezier) {
    const cells = ((w - 1) / 2) * ((h - 1) / 2);
    const capS = Math.max(1, Math.min(8, Math.floor(Math.sqrt(TRI_CAP / (2 * Math.max(1, cells))))));
    // max(1, …) guards fractional 0<sub<1, whose floor would be 0.
    bezierS = hasSub ? Math.max(1, Math.min(Math.floor(sub!), capS)) : capS;
    nu = ((w - 1) / 2) * bezierS + 1;
    nv = ((h - 1) / 2) * bezierS + 1;
  } else {
    const div = hasSub ? Math.max(1, Math.floor(sub!)) : 4;
    nu = (w - 1) * div + 1;
    nv = (h - 1) * div + 1;
    // Tri cap on the fallback lattice too (degenerate huge grids).
    while (2 * (nu - 1) * (nv - 1) > TRI_CAP && nu > 2 && nv > 2) { nu = Math.ceil(nu / 2); nv = Math.ceil(nv / 2); }
  }

  const positions = new Float32Array(nu * nv * 3);
  const uvs = new Float32Array(nu * nv * 2);
  const tmp = { xyz: [0, 0, 0], uv: [0, 0] };
  for (let iu = 0; iu < nu; iu++) {
    for (let iv = 0; iv < nv; iv++) {
      sample(iu, iv, tmp);
      const o = (iu * nv + iv) * 3;
      positions[o] = tmp.xyz[0]!; positions[o + 1] = tmp.xyz[1]!; positions[o + 2] = tmp.xyz[2]!;
      uvs[(iu * nv + iv) * 2] = tmp.uv[0]!;
      uvs[(iu * nv + iv) * 2 + 1] = tmp.uv[1]!;
    }
  }
  const indices = new Uint32Array(2 * (nu - 1) * (nv - 1) * 3);
  let k = 0;
  for (let iu = 0; iu < nu - 1; iu++) {
    for (let iv = 0; iv < nv - 1; iv++) {
      const a = iu * nv + iv, b = (iu + 1) * nv + iv, c = (iu + 1) * nv + iv + 1, d = iu * nv + iv + 1;
      indices[k++] = a; indices[k++] = b; indices[k++] = d;
      indices[k++] = b; indices[k++] = c; indices[k++] = d;
    }
  }
  return { positions, uvs, indices, nu, nv };
}
