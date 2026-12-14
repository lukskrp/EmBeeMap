// F4 bsp-scan: headless census of a compiled map (no q3map2, no Tauri,
// no project file). Pure lib/bsp.ts over bytes; read-only. The agent loop is:
// bsp-scan a stock .bsp to learn its shape, playtest-copy the project, walk
// it, playtest-score the screenshots — convert itself stays UI-side.
import { readFileSync, statSync } from "node:fs";
import { basename } from "node:path";
import { parseBsp } from "../../../src/lib/bsp";
import { CodedError } from "../envelope";

export interface BspScanArgs {
  bsp: string;
}

export function bspScanOp(a: BspScanArgs): Record<string, unknown> {
  if (typeof a.bsp !== "string" || !a.bsp) throw new CodedError("USAGE", "bsp is required (path to a .bsp file)");
  let data: Uint8Array;
  try {
    const st = statSync(a.bsp);
    if (!st.isFile()) throw new Error("not a file");
    data = new Uint8Array(readFileSync(a.bsp));
  } catch {
    throw new CodedError("IO", `cannot read .bsp file: ${a.bsp}`);
  }
  const r = parseBsp(data);
  if (!r.ok) throw new CodedError("IO", `unreadable BSP ${a.bsp}: [${r.error.code}] ${r.error.message}`);
  return {
    kind: "bsp-scan",
    file: a.bsp,
    map: basename(a.bsp).replace(/\.bsp$/i, ""),
    ident: r.census.ident,
    version: r.census.version,
    fileBytes: r.census.fileBytes,
    entities: r.census.entities,
    shaders: r.census.shaderNames,
    verts: r.census.verts,
    indexes: r.census.indexes,
    faces: r.census.faces,
    facesByType: r.census.facesByType,
    skippedFaces: r.census.skippedFaces,
    bounds: r.census.bounds,
    triangles: r.mesh.triangles,
  };
}
