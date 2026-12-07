// Best-effort ASCII Scene Export (*.ASE, 3ds Max) reader: first mesh only.
// Parses *MESH_VERTEX / *MESH_FACE + *MATERIAL_NAME entries; flat-shades faces.
// Throws on missing mesh data; caps sizes against pathological files.
import { ParsedModel } from "./types";

const MAX_VERTS = 200_000;
const MAX_FACES = 200_000;

function num(re: RegExp, text: string, what: string): number {
  const m = text.match(re);
  if (!m) throw new Error(`ASE has no ${what}`);
  return parseInt(m[1], 10);
}

export function parseAse(bytes: Uint8Array): ParsedModel {
  const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  if (!text.includes("*3DSMAX_ASCIIEXPORT") && !text.includes("*MESH_VERTEX")) {
    throw new Error("not an ASE file (no 3ds Max ASCII export markers)");
  }
  const nVerts = num(/\*MESH_NUMVERTEX\s+(\d+)/, text, "*MESH_NUMVERTEX");
  const nFaces = num(/\*MESH_NUMFACES\s+(\d+)/, text, "*MESH_NUMFACES");
  if (nVerts < 3 || nVerts > MAX_VERTS) throw new Error(`ASE vert count ${nVerts} out of range`);
  if (nFaces < 1 || nFaces > MAX_FACES) throw new Error(`ASE face count ${nFaces} out of range`);
  const verts = new Map<number, [number, number, number]>();
  const vRe = /\*MESH_VERTEX\s+(\d+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g;
  let m: RegExpExecArray | null;
  while ((m = vRe.exec(text)) !== null) {
    verts.set(parseInt(m[1], 10), [parseFloat(m[2]), parseFloat(m[3]), parseFloat(m[4])]);
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const fRe = /\*MESH_FACE\s+(\d+):\s+A:\s*(\d+)\s+B:\s*(\d+)\s+C:\s*(\d+)/g;
  let faces = 0;
  // Non-indexed with flat normals: ASE winding is reused per face.
  while ((m = fRe.exec(text)) !== null) {
    const a = verts.get(parseInt(m[2], 10));
    const b = verts.get(parseInt(m[3], 10));
    const c = verts.get(parseInt(m[4], 10));
    if (!a || !b || !c) throw new Error(`ASE face ${m[1]} references a missing vertex`);
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) normals.push(nx, ny, nz);
    indices.push(base, base + 1, base + 2);
    faces++;
  }
  if (!faces) throw new Error("ASE has no parseable faces");
  const shaderNames: string[] = [];
  const matRe = /\*MATERIAL_NAME\s+"([^"]*)"/g;
  while ((m = matRe.exec(text)) !== null) {
    if (m[1] && !shaderNames.includes(m[1])) shaderNames.push(m[1]);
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
    format: "ase",
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    shaderNames,
    surfaces: [{ name: "mesh", triCount: faces, vertCount: positions.length / 3 }],
    bounds: { min, max },
    note: "ASE preview uses authored axes (flat-shaded)",
  };
}
