// F2 BSP reference layer: RBSP v1 (JKA) lump walk + triangle soup.
// Verified against real output in specs/bsp-spec.md (ground truth:
// qfiles.h BSP_IDENT/BSP_VERSION + rd-vulkan tr_bsp.cpp). Pure +
// headless-safe: Uint8Array/DataView only, zero three.js — the viewport
// builds its own BufferGeometry from `mesh.positions`, and the MCP F4 op
// reads `census` without ever touching the DOM or GL.
export const BSP_IDENT = "RBSP";
export const BSP_VERSION = 1;
export const BSP_HEADER_LUMPS = 18;

/** qfiles.h struct sizes (JKA 4-lightmap layout — NOT stock-Q3 sizes). */
export const BSP_DRAWVERT_SIZE = 80;
export const BSP_SURFACE_SIZE = 148;
export const BSP_SHADER_SIZE = 72;
export const BSP_GRID_LIGHTMAP_SIZE = 49152; // 128*128*3
export const BSP_GRID_LIGHTGRID_SIZE = 30;

export const LUMP_ENTITIES = 0;
export const LUMP_SHADERS = 1;
export const LUMP_DRAWVERTS = 10;
export const LUMP_DRAWINDEXES = 11;
export const LUMP_SURFACES = 13;

/** Surface types that triangulate by index (planar + tri-soup). */
const INDEXED_SURFACE_TYPES = new Set([1, 3]);

export type BspErrorCode = "BAD_MAGIC" | "BAD_VERSION" | "TRUNCATED" | "BAD_LUMP";

export interface BspError {
  code: BspErrorCode;
  message: string;
}

/** F3 import intent shared by the header button and the palette (`bsp:import`). */
export const BSP_IMPORT_EVENT = "embeemap:bsp-import";

export interface BspCensus {
  ident: string;
  version: number;
  fileBytes: number;
  /** Top-level `{` blocks in the entity lump. */
  entities: number;
  shaderNames: string[];
  verts: number;
  indexes: number;
  faces: number;
  facesByType: Record<number, number>;
  /** Faces of types we don't triangulate (patch/flare/bad). */
  skippedFaces: number;
  bounds: { min: [number, number, number]; max: [number, number, number] } | null;
}

export interface BspMesh {
  /** Flat xyz triplets, 3 per triangle. */
  positions: Float32Array;
  triangles: number;
}

/**
 * One surface's vert window with baked albedo STs (Track U2 import UV
 * restoration). Positions/STs are in WINDOW order (not index-expanded).
 * `meanNormal` is the normalized mean of the window vert normals, or
 * null when degenerate — enough for the restorer's axis selection.
 */
export interface BspSurfaceUv {
  index: number;
  /** Raw int32 shader index @+0 (may be out of bounds — never fails parse). */
  shaderIdx: number;
  /** shaderNames[shaderIdx], or "" when out of bounds. */
  shaderName: string;
  type: number;
  firstVert: number;
  numVerts: number;
  firstIndex: number;
  numIndexes: number;
  /** Raw @+140/+144 (meaningful only for type 2 patch surfaces). */
  patchWidth: number;
  patchHeight: number;
  positions: Float32Array;
  sts: Float32Array;
  meanNormal: [number, number, number] | null;
}

export type BspParseResult =
  | { ok: true; census: BspCensus; mesh: BspMesh; entityText: string; surfaces: BspSurfaceUv[] }
  | { ok: false; error: BspError };

const fail = (code: BspErrorCode, message: string): BspParseResult => ({ ok: false, error: { code, message } });

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) {
    const c = bytes[start + i]!;
    out += c >= 32 && c < 127 ? String.fromCharCode(c) : c === 10 || c === 13 || c === 9 ? String.fromCharCode(c) : "?";
  }
  return out;
}

/**
 * Parse an RBSP v1 file into a census + renderable triangle soup.
 * Never throws: every malformed input becomes a coded error.
 * `opts.includeSurfaces` (default false) additionally extracts per-surface
 * vert windows with baked STs for import UV restoration — opt-in so the
 * viewport/ghost consumers pay no allocation. Failure semantics are
 * identical either way (see extraction notes inline).
 */
export function parseBsp(data: Uint8Array, opts?: { includeSurfaces?: boolean }): BspParseResult {
  if (data.length < 8 + BSP_HEADER_LUMPS * 8) {
    return fail("TRUNCATED", `file is ${data.length} bytes, shorter than the 152-byte header`);
  }
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const ident = String.fromCharCode(data[0]!, data[1]!, data[2]!, data[3]!);
  if (ident !== BSP_IDENT) return fail("BAD_MAGIC", `not a JKA BSP (magic ${JSON.stringify(ident)}, want "RBSP")`);
  const version = dv.getInt32(4, true);
  if (version !== BSP_VERSION) return fail("BAD_VERSION", `unsupported BSP version ${version} (want 1)`);
  interface Lump { ofs: number; len: number }
  const lumps: Lump[] = [];
  for (let i = 0; i < BSP_HEADER_LUMPS; i++) {
    const ofs = dv.getInt32(8 + i * 8, true);
    const len = dv.getInt32(8 + i * 8 + 4, true);
    if (ofs < 0 || len < 0 || ofs + len > data.length) {
      return fail("BAD_LUMP", `lump ${i} out of bounds (ofs ${ofs}, len ${len}, file ${data.length})`);
    }
    lumps.push({ ofs, len });
  }
  const at = (i: number): Lump => lumps[i]!;
  const lumpBytes = (i: number): Uint8Array => data.subarray(at(i).ofs, at(i).ofs + at(i).len);

  // Entities: quake text, must open with a block.
  const entBytes = lumpBytes(LUMP_ENTITIES);
  if (!entBytes.length) return fail("BAD_LUMP", "entity lump is empty (a game BSP always has worldspawn)");
  const entityText = ascii(entBytes, 0, entBytes.length);
  if (!/^\s*\{/.test(entityText)) return fail("BAD_LUMP", "entity lump does not start with a '{' block");
  let entities = 0;
  for (const line of entityText.split("\n")) if (/^\s*\{/.test(line)) entities++;

  // Shaders: char[64] + 2×int32.
  const shBytes = lumpBytes(LUMP_SHADERS);
  if (shBytes.length % BSP_SHADER_SIZE !== 0) {
    return fail("BAD_LUMP", `shader lump length ${shBytes.length} is not a multiple of ${BSP_SHADER_SIZE}`);
  }
  const shaderNames: string[] = [];
  for (let o = 0; o + BSP_SHADER_SIZE <= shBytes.length; o += BSP_SHADER_SIZE) {
    let name = "";
    for (let k = 0; k < 64; k++) {
      const c = shBytes[o + k]!;
      if (c === 0) break;
      name += c >= 32 && c < 127 ? String.fromCharCode(c) : "?";
    }
    shaderNames.push(name);
  }

  // DrawVerts: JKA 80-byte layout (NOT stock-Q3 44).
  const vBytes = lumpBytes(LUMP_DRAWVERTS);
  if (vBytes.length % BSP_DRAWVERT_SIZE !== 0) {
    return fail("BAD_LUMP", `drawverts lump length ${vBytes.length} is not a multiple of ${BSP_DRAWVERT_SIZE}`);
  }
  const nVert = vBytes.length / BSP_DRAWVERT_SIZE;
  if (nVert > 0x80000) return fail("BAD_LUMP", `drawvert count ${nVert} exceeds sanity cap`);

  // DrawIndexes: int32 each, in [0, nVert).
  const iBytes = lumpBytes(LUMP_DRAWINDEXES);
  if (iBytes.length % 4 !== 0) return fail("BAD_LUMP", `drawindex lump length ${iBytes.length} is not a multiple of 4`);
  const iDv = new DataView(data.buffer, data.byteOffset + at(LUMP_DRAWINDEXES).ofs, iBytes.length);
  const nIndex = iBytes.length / 4;
  for (let i = 0; i < nIndex; i++) {
    const v = iDv.getInt32(i * 4, true);
    if (v < 0 || v >= nVert) return fail("BAD_LUMP", `drawindex ${i} points at vert ${v} (have ${nVert})`);
  }

  // Surfaces: JKA 148-byte layout (NOT stock-Q3 104). Triangulate planar + tri-soup.
  const sBytes = lumpBytes(LUMP_SURFACES);
  if (sBytes.length % BSP_SURFACE_SIZE !== 0) {
    return fail("BAD_LUMP", `surface lump length ${sBytes.length} is not a multiple of ${BSP_SURFACE_SIZE}`);
  }
  const nSurf = sBytes.length / BSP_SURFACE_SIZE;
  const sDv = new DataView(data.buffer, data.byteOffset + at(LUMP_SURFACES).ofs, sBytes.length);
  const vDv = new DataView(data.buffer, data.byteOffset + at(LUMP_DRAWVERTS).ofs, vBytes.length);
  const facesByType: Record<number, number> = {};
  let skippedFaces = 0;
  const tris: number[] = [];
  const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  const pushVert = (vi: number): boolean => {
    const o = vi * BSP_DRAWVERT_SIZE;
    for (let a = 0; a < 3; a++) {
      const v = vDv.getFloat32(o + a * 4, true);
      if (!Number.isFinite(v)) return false;
      tris.push(v);
      if (v < bounds[a]!) bounds[a] = v;
      if (v > bounds[a + 3]!) bounds[a + 3] = v;
    }
    return true;
  };
  const includeSurfaces = opts?.includeSurfaces === true;
  const surfaces: BspSurfaceUv[] = [];
  // Additive extraction for import UV restoration (opts.includeSurfaces).
  // Never fails the parse: invalid windows / non-finite STs simply omit
  // the record (indexed types already failed above on bad xyz/windows;
  // ST-only damage must not newly fail parses that succeed today).
  const extractSurface = (s: number): BspSurfaceUv | null => {
    const o = s * BSP_SURFACE_SIZE;
    const shaderIdx = sDv.getInt32(o, true);
    const type = sDv.getInt32(o + 8, true);
    const firstVert = sDv.getInt32(o + 12, true);
    const numVerts = sDv.getInt32(o + 16, true);
    const firstIndex = sDv.getInt32(o + 20, true);
    const numIndexes = sDv.getInt32(o + 24, true);
    if (firstVert < 0 || numVerts < 0 || firstVert + numVerts > nVert) return null;
    if (firstIndex < 0 || numIndexes < 0 || firstIndex + numIndexes > nIndex) return null;
    const positions = new Float32Array(numVerts * 3);
    const sts = new Float32Array(numVerts * 2);
    let nx = 0, ny = 0, nz = 0, badNormal = false;
    for (let k = 0; k < numVerts; k++) {
      const vo = (firstVert + k) * BSP_DRAWVERT_SIZE;
      const x = vDv.getFloat32(vo, true), y = vDv.getFloat32(vo + 4, true), z = vDv.getFloat32(vo + 8, true);
      const s0 = vDv.getFloat32(vo + 12, true), s1 = vDv.getFloat32(vo + 16, true);
      if (![x, y, z, s0, s1].every(Number.isFinite)) return null;
      positions[k * 3] = x; positions[k * 3 + 1] = y; positions[k * 3 + 2] = z;
      sts[k * 2] = s0; sts[k * 2 + 1] = s1;
      const nnx = vDv.getFloat32(vo + 52, true), nny = vDv.getFloat32(vo + 56, true), nnz = vDv.getFloat32(vo + 60, true);
      if (Number.isFinite(nnx) && Number.isFinite(nny) && Number.isFinite(nnz)) { nx += nnx; ny += nny; nz += nnz; }
      else badNormal = true;
    }
    let meanNormal: [number, number, number] | null = null;
    if (!badNormal) {
      const len2 = nx * nx + ny * ny + nz * nz;
      if (Number.isFinite(len2) && len2 >= 1e-18) {
        const len = Math.sqrt(len2);
        meanNormal = [nx / len, ny / len, nz / len];
      }
    }
    return {
      index: s, shaderIdx,
      shaderName: shaderIdx >= 0 && shaderIdx < shaderNames.length ? shaderNames[shaderIdx]! : "",
      type, firstVert, numVerts, firstIndex, numIndexes,
      patchWidth: sDv.getInt32(o + 140, true), patchHeight: sDv.getInt32(o + 144, true),
      positions, sts, meanNormal,
    };
  };
  for (let s = 0; s < nSurf; s++) {
    const o = s * BSP_SURFACE_SIZE;
    const type = sDv.getInt32(o + 8, true);
    facesByType[type] = (facesByType[type] ?? 0) + 1;
    if (!INDEXED_SURFACE_TYPES.has(type)) {
      skippedFaces++;
      if (includeSurfaces) {
        const rec = extractSurface(s);
        if (rec) surfaces.push(rec);
      }
      continue;
    }
    const firstVert = sDv.getInt32(o + 12, true);
    const numVerts = sDv.getInt32(o + 16, true);
    const firstIndex = sDv.getInt32(o + 20, true);
    const numIndexes = sDv.getInt32(o + 24, true);
    if (firstVert < 0 || numVerts < 0 || firstVert + numVerts > nVert) {
      return fail("BAD_LUMP", `surface ${s} vert window [${firstVert}, ${firstVert + numVerts}) exceeds ${nVert} verts`);
    }
    if (firstIndex < 0 || numIndexes < 0 || firstIndex + numIndexes > nIndex) {
      return fail("BAD_LUMP", `surface ${s} index window out of range`);
    }
    for (let k = 0; k + 2 < numIndexes; k += 3) {
      for (let j = 0; j < 3; j++) {
        const vi = firstVert + iDv.getInt32((firstIndex + k + j) * 4, true);
        if (!pushVert(vi)) return fail("BAD_LUMP", `surface ${s} has a non-finite vertex`);
      }
    }
    if (includeSurfaces) {
      const rec = extractSurface(s);
      if (rec) surfaces.push(rec);
    }
  }
  return {
    ok: true,
    census: {
      ident, version, fileBytes: data.length,
      entities, shaderNames,
      verts: nVert, indexes: nIndex, faces: nSurf,
      facesByType, skippedFaces,
      bounds: tris.length ? {
        min: [bounds[0]!, bounds[1]!, bounds[2]!] as [number, number, number],
        max: [bounds[3]!, bounds[4]!, bounds[5]!] as [number, number, number],
      } : null,
    },
    mesh: { positions: new Float32Array(tris), triangles: tris.length / 9 },
    entityText,
    surfaces,
  };
}
