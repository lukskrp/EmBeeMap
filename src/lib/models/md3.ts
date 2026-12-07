// Minimal Quake3 MD3 reader: header + surfaces, frame 0 only.
// Well-documented format (IDP3 v15): triangles, per-surface shaders, texcoords,
// xyz (int16, 1/64 scale) + normal (lat/lng byte pair). Throws on any malformation.
import { ParsedModel, UnsupportedModelError } from "./types";

function ascii(view: DataView, off: number, len: number): string {
  let s = "";
  for (let i = 0; i < len; i++) {
    const c = view.getUint8(off + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s;
}

function decodeNormal(lat: number, lng: number): [number, number, number] {
  const latR = (lat * 2 * Math.PI) / 255;
  const lngR = (lng * 2 * Math.PI) / 255;
  return [Math.cos(latR) * Math.sin(lngR), Math.sin(latR) * Math.sin(lngR), Math.cos(lngR)];
}

export function parseMd3(bytes: Uint8Array): ParsedModel {
  if (bytes.length < 108) throw new Error(`MD3 too short (${bytes.length} bytes)`);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (ascii(v, 0, 4) !== "IDP3") throw new UnsupportedModelError("md3", "not an MD3 (bad magic)");
  const version = v.getInt32(4, true);
  if (version !== 15) throw new Error(`unsupported MD3 version ${version} (want 15)`);
  const numFrames = v.getInt32(12, true);
  const numSurfaces = v.getInt32(20, true);
  const ofsSurfaces = v.getInt32(100, true);
  const ofsEof = v.getInt32(104, true);
  if (numFrames < 1) throw new Error("MD3 has no frames");
  if (numSurfaces < 1 || numSurfaces > 64) throw new Error(`MD3 surface count ${numSurfaces} out of range`);
  if (ofsSurfaces < 108 || ofsSurfaces > bytes.length) throw new Error("MD3 surface offset out of range");
  if (ofsEof > bytes.length) throw new Error("MD3 truncated (eof past buffer)");

  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const shaderNames: string[] = [];
  const surfaces: ParsedModel["surfaces"] = [];
  let base = 0;
  let off = ofsSurfaces;
  for (let s = 0; s < numSurfaces; s++) {
    if (off + 108 > bytes.length) throw new Error(`MD3 surface ${s} header truncated`);
    if (ascii(v, off, 4) !== "IDP3") throw new Error(`MD3 surface ${s} bad magic`);
    const name = ascii(v, off + 4, 64) || `surface${s}`;
    const numShaders = v.getInt32(off + 76, true);
    const numVerts = v.getInt32(off + 80, true);
    const numTris = v.getInt32(off + 84, true);
    const ofsTris = v.getInt32(off + 88, true);
    const ofsShaders = v.getInt32(off + 92, true);
    const ofsXyz = v.getInt32(off + 100, true);
    const ofsEnd = v.getInt32(off + 104, true);
    if (numVerts < 0 || numVerts > 1 << 20) throw new Error(`MD3 surface ${s}: vert count ${numVerts} out of range`);
    if (numTris < 0 || numTris > 1 << 21) throw new Error(`MD3 surface ${s}: tri count ${numTris} out of range`);
    if (numShaders < 0 || numShaders > 256) throw new Error(`MD3 surface ${s}: shader count ${numShaders} out of range`);
    if (ofsEnd <= 0 || off + ofsEnd > bytes.length) throw new Error(`MD3 surface ${s} truncated`);
    const triAbs = off + ofsTris;
    const shAbs = off + ofsShaders;
    const xyzAbs = off + ofsXyz;
    for (let t = 0; t < numTris; t++) {
      const p = triAbs + t * 12;
      if (p + 12 > bytes.length) throw new Error(`MD3 surface ${s} triangle ${t} truncated`);
      const a = v.getInt32(p, true), b = v.getInt32(p + 4, true), c = v.getInt32(p + 8, true);
      if (a < 0 || b < 0 || c < 0 || a >= numVerts || b >= numVerts || c >= numVerts) {
        throw new Error(`MD3 surface ${s} triangle ${t} has out-of-range indices`);
      }
      indices.push(base + a, base + b, base + c);
    }
    for (let sh = 0; sh < numShaders; sh++) {
      const nm = ascii(v, shAbs + sh * 68, 64);
      if (nm && !shaderNames.includes(nm)) shaderNames.push(nm);
    }
    // Frame 0 verts: 8 bytes each (3x int16 xyz + lat + lng + 2 pad? No:
    // xyz (6 bytes) + normal lat/lng (2 bytes) = 8 bytes exactly).
    for (let i = 0; i < numVerts; i++) {
      const p = xyzAbs + i * 8;
      if (p + 8 > bytes.length) throw new Error(`MD3 surface ${s} vert ${i} truncated`);
      positions.push(v.getInt16(p, true) / 64, v.getInt16(p + 2, true) / 64, v.getInt16(p + 4, true) / 64);
      const [nx, ny, nz] = decodeNormal(v.getUint8(p + 6), v.getUint8(p + 7));
      normals.push(nx, ny, nz);
    }
    surfaces.push({ name, triCount: numTris, vertCount: numVerts });
    base += numVerts;
    off += ofsEnd;
  }
  if (!positions.length || !indices.length) throw new Error("MD3 has no renderable geometry");
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      if (positions[i + a] < min[a]) min[a] = positions[i + a];
      if (positions[i + a] > max[a]) max[a] = positions[i + a];
    }
  }
  return {
    format: "md3",
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
    shaderNames,
    surfaces,
    bounds: { min, max },
  };
}
