// Imported-model parsing: raw geometry out, THREE objects in cache.ts.
// MD3/ASE/OBJ decode to real meshes; Ghoul2 .glm (proprietary skeletal format)
// and .mdr are indexed + placeable + packable but preview as labeled proxies.
export type ModelFormat = "md3" | "ase" | "obj" | "glm" | "mdr" | "skin" | "unknown";

/** Where the format lands in the Imported models section. */
export type ModelCategory = "static" | "ghoul2" | "meta" | "unsupported";

export interface ParsedModelSurface {
  name: string;
  triCount: number;
  vertCount: number;
}

export interface ParsedModel {
  format: ModelFormat;
  positions: Float32Array;
  normals: Float32Array;
  /** Triangle indices into positions (length is a multiple of 3). */
  indices: Uint32Array;
  /** Shader/material names referenced per surface (may be empty). */
  shaderNames: string[];
  surfaces: ParsedModelSurface[];
  bounds: { min: [number, number, number]; max: [number, number, number] };
  note?: string;
}

export class UnsupportedModelError extends Error {
  readonly format: ModelFormat;
  constructor(format: ModelFormat, message: string) {
    super(message);
    this.format = format;
  }
}
