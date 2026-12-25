// Minimal MD3 reader + orthographic first-frame projection for the Game Data
// preview. Reads little-endian MD3 (IDP3 v15) bytes without external libraries.

export interface Md3Surface {
  name: string;
  shader?: string;
  flags: number;
  numFrames: number;
  numShaders: number;
  numVerts: number;
  numTriangles: number;
  positions: [number, number, number][];
  triangles: [number, number, number][];
  mins: [number, number, number];
  maxs: [number, number, number];
  warnings: string[];
}

export interface Md3Model {
  name: string;
  version: number;
  flags: number;
  frames: number;
  tags: number;
  surfaces: Md3Surface[];
  mins: [number, number, number];
  maxs: [number, number, number];
  totalVertices: number;
  totalTriangles: number;
  warnings: string[];
}

function readString(bytes: Uint8Array, offset: number, length: number): string {
  let end = offset;
  const max = Math.min(bytes.length, offset + length);
  while (end < max && bytes[end] !== 0) end++;
  return new TextDecoder("latin1").decode(bytes.subarray(offset, end));
}

function readI32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getInt32(0, true);
}

function readF32(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 4).getFloat32(0, true);
}

function readI16(bytes: Uint8Array, offset: number): number {
  return new DataView(bytes.buffer, bytes.byteOffset + offset, 2).getInt16(0, true);
}

function boundsOf(positions: [number, number, number][]): {
  mins: [number, number, number]; maxs: [number, number, number];
} {
  if (positions.length === 0) return { mins: [0, 0, 0], maxs: [0, 0, 0] };
  const mins: [number, number, number] = [Infinity, Infinity, Infinity];
  const maxs: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of positions) {
    for (let i = 0; i < 3; i++) {
      if (p[i] < mins[i]) mins[i] = p[i];
      if (p[i] > maxs[i]) maxs[i] = p[i];
    }
  }
  return { mins, maxs };
}

const MAX_VERTICES = 1_000_000;
const MAX_TRIANGLES = 2_000_000;
const MAX_SURFACES = 4096;

/** Parse the first frame of an MD3 model and report per-surface game limits. */
export function parseMd3(bytes: Uint8Array): Md3Model {
  if (bytes.length < 108) throw new Error("MD3 too small");
  const magic = readString(bytes, 0, 4);
  if (magic !== "IDP3") throw new Error(`not an MD3 file (magic "${magic}")`);
  const version = readI32(bytes, 4);
  if (version !== 15) throw new Error(`unsupported MD3 version ${version} (want 15)`);
  const name = readString(bytes, 8, 64) || "unnamed";
  const flags = readI32(bytes, 72);
  const frames = readI32(bytes, 76);
  const tags = readI32(bytes, 80);
  const numSurfaces = readI32(bytes, 84);
  const ofsFrames = readI32(bytes, 92);
  const ofsSurfaces = readI32(bytes, 100);
  if (frames < 0 || tags < 0 || numSurfaces < 0 || numSurfaces > MAX_SURFACES) {
    throw new Error("MD3 header has invalid counts");
  }
  let mins: [number, number, number] = [0, 0, 0];
  let maxs: [number, number, number] = [0, 0, 0];
  if (frames > 0 && ofsFrames >= 0 && ofsFrames + 56 <= bytes.length) {
    mins = [readF32(bytes, ofsFrames), readF32(bytes, ofsFrames + 4), readF32(bytes, ofsFrames + 8)];
    maxs = [readF32(bytes, ofsFrames + 12), readF32(bytes, ofsFrames + 16), readF32(bytes, ofsFrames + 20)];
  }
  const surfaces: Md3Surface[] = [];
  const warnings: string[] = [];
  let offset = ofsSurfaces;
  for (let s = 0; s < numSurfaces; s++) {
    if (offset < 0 || offset + 108 > bytes.length) throw new Error(`MD3 surface ${s} header out of bounds`);
    const surfName = readString(bytes, offset + 4, 64);
    const surfFlags = readI32(bytes, offset + 68);
    const surfFrames = readI32(bytes, offset + 72);
    const numShaders = readI32(bytes, offset + 76);
    const numVerts = readI32(bytes, offset + 80);
    const numTriangles = readI32(bytes, offset + 84);
    const ofsTriangles = readI32(bytes, offset + 88);
    const ofsShaders = readI32(bytes, offset + 92);
    const ofsXyzNormals = readI32(bytes, offset + 100);
    const ofsEnd = readI32(bytes, offset + 104);
    if (numVerts < 0 || numVerts > MAX_VERTICES || numTriangles < 0 || numTriangles > MAX_TRIANGLES
      || numShaders < 0 || surfFrames < 0) {
      throw new Error(`MD3 surface ${s} has invalid counts`);
    }
    let shader: string | undefined;
    if (numShaders > 0 && ofsShaders >= 0 && offset + ofsShaders + 64 <= bytes.length) {
      const raw = readString(bytes, offset + ofsShaders, 64);
      if (raw) shader = raw;
    }
    const positions: [number, number, number][] = [];
    const xyzStart = offset + ofsXyzNormals;
    if (numVerts > 0 && (ofsXyzNormals < 0 || xyzStart + numVerts * 8 > bytes.length)) {
      throw new Error(`MD3 surface ${s} vertices out of bounds`);
    }
    // First frame only: xyz are int16 scaled by 1/64 in MD3; each record is
    // four int16 values (x, y, z, normal) = 8 bytes.
    for (let v = 0; v < numVerts; v++) {
      const p = xyzStart + v * 8;
      positions.push([readI16(bytes, p) / 64, readI16(bytes, p + 2) / 64, readI16(bytes, p + 4) / 64]);
    }
    const trisStart = offset + ofsTriangles;
    if (numTriangles > 0 && (ofsTriangles < 0 || trisStart + numTriangles * 12 > bytes.length)) {
      throw new Error(`MD3 surface ${s} triangles out of bounds`);
    }
    const triangles: [number, number, number][] = [];
    for (let t = 0; t < numTriangles; t++) {
      const p = trisStart + t * 12;
      const a = readI32(bytes, p), b = readI32(bytes, p + 4), c = readI32(bytes, p + 8);
      if (a < 0 || b < 0 || c < 0 || a >= numVerts || b >= numVerts || c >= numVerts) {
        throw new Error(`MD3 surface ${s} triangle ${t} references a missing vertex`);
      }
      triangles.push([a, b, c]);
    }
    const bounds = boundsOf(positions);
    const surfaceWarnings: string[] = [];
    if (numVerts > 999) surfaceWarnings.push(`surface "${surfName}": ${numVerts} vertices exceeds 999`);
    if (numTriangles > 1999) surfaceWarnings.push(`surface "${surfName}": ${numTriangles} triangles exceeds 1999`);
    warnings.push(...surfaceWarnings);
    surfaces.push({
      name: surfName || `surface ${s}`, ...(shader ? { shader } : {}),
      flags: surfFlags, numFrames: surfFrames, numShaders, numVerts, numTriangles,
      positions, triangles, mins: bounds.mins, maxs: bounds.maxs, warnings: surfaceWarnings,
    });
    if (ofsEnd <= 0) throw new Error(`MD3 surface ${s} has invalid ofsEnd`);
    offset += ofsEnd;
  }
  const totalVertices = surfaces.reduce((n, s) => n + s.numVerts, 0);
  const totalTriangles = surfaces.reduce((n, s) => n + s.numTriangles, 0);
  return {
    name, version, flags, frames, tags, surfaces, mins, maxs,
    totalVertices, totalTriangles, warnings,
  };
}

export interface ProjectedMd3Triangle {
  points: [number, number][];
  depth: number;
  shade: number;
  surface: number;
}

export interface ProjectedMd3 {
  width: number;
  height: number;
  triangles: ProjectedMd3Triangle[];
}

/**
 * Orthographic first-frame projection.
 * yaw rotates around Z, pitch tilts around X, then the model is fitted into
 * the requested viewport with a 8px margin.
 */
export function projectMd3Model(
  model: Md3Model,
  options: { yaw?: number; pitch?: number; width?: number; height?: number } = {},
): ProjectedMd3 {
  const width = options.width ?? 360;
  const height = options.height ?? 240;
  const yaw = (options.yaw ?? 35) * Math.PI / 180;
  const pitch = (options.pitch ?? 20) * Math.PI / 180;
  const cx = (model.mins[0] + model.maxs[0]) / 2;
  const cy = (model.mins[1] + model.maxs[1]) / 2;
  const cz = (model.mins[2] + model.maxs[2]) / 2;
  const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
  const cosP = Math.cos(pitch), sinP = Math.sin(pitch);
  const projectPoint = (p: [number, number, number]): [number, number, number] => {
    const x = p[0] - cx, y = p[1] - cy, z = p[2] - cz;
    const x1 = x * cosY - y * sinY;
    const y1 = x * sinY + y * cosY;
    const z1 = z;
    const y2 = y1 * cosP - z1 * sinP;
    const z2 = y1 * sinP + z1 * cosP;
    return [x1, y2, z2];
  };
  const rawTris: { pts: [number, number, number][]; surface: number }[] = [];
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  model.surfaces.forEach((surface, surfaceIndex) => {
    for (const [a, b, c] of surface.triangles) {
      const pts = [surface.positions[a], surface.positions[b], surface.positions[c]].map(projectPoint);
      for (const p of pts) {
        if (p[0] < minX) minX = p[0];
        if (p[0] > maxX) maxX = p[0];
        if (p[2] < minY) minY = p[2];
        if (p[2] > maxY) maxY = p[2];
      }
      rawTris.push({ pts, surface: surfaceIndex });
    }
  });
  if (rawTris.length === 0) return { width, height, triangles: [] };
  const spanX = Math.max(1e-6, maxX - minX);
  const spanY = Math.max(1e-6, maxY - minY);
  const scale = Math.min((width - 16) / spanX, (height - 16) / spanY);
  const offsetX = (width - spanX * scale) / 2 - minX * scale;
  const offsetY = (height - spanY * scale) / 2 - minY * scale;
  const light: [number, number, number] = [0.35, -0.55, 0.75];
  const lightLen = Math.hypot(...light);
  const triangles: ProjectedMd3Triangle[] = rawTris.map(({ pts, surface }) => {
    const [p0, p1, p2] = pts;
    const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const len = Math.hypot(...n) || 1;
    const shade = Math.max(0.25, Math.abs((n[0] * light[0] + n[1] * light[1] + n[2] * light[2]) / (len * lightLen)));
    return {
      points: pts.map(p => [p[0] * scale + offsetX, p[2] * scale + offsetY] as [number, number]),
      depth: (p0[1] + p1[1] + p2[1]) / 3,
      shade,
      surface,
    };
  });
  triangles.sort((a, b) => b.depth - a.depth);
  return { width, height, triangles };
}
