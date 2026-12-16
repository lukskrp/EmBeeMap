// F2 BSP reader: hand-built minimal RBSP buffers (no fixture files).
// Ground truth: qfiles.h struct sizes, verified against mymap.bsp in
// specs/bsp-spec.md (80-byte verts, 148-byte surfaces, RBSP v1).
import { describe, expect, it } from "vitest";
import { parseBsp } from "../bsp";
import { useProject } from "../../store";
import { createEmptyMap } from "../newmap";
import type { ProjectFile } from "../projectFile";

const TEST_ENTITIES = '{\n"classname" "worldspawn"\n}\n{\n"classname" "info_player_start"\n}\n';

/** Assemble a minimal RBSP: header + entities + shaders + verts + indexes + surfaces. */
function buildBsp(opts: {
  ident?: string; version?: number;
  entities?: string; shaders?: string[];
  verts?: number[][]; sts?: number[][]; normals?: number[][];
  indexes?: number[];
  faces?: Array<{ type: number; firstVert: number; numVerts: number; firstIndex: number; numIndexes: number; shaderIdx?: number; patchWidth?: number; patchHeight?: number }>;
  corruptLump?: number;
}): { bytes: Uint8Array; vertBase: number } {
  const enc = new TextEncoder();
  const ent = enc.encode(opts.entities ?? TEST_ENTITIES);
  const shaders = opts.shaders ?? ["textures/x/a", "noshader"];
  const shBytes = new Uint8Array(shaders.length * 72);
  shaders.forEach((s, i) => {
    const b = enc.encode(s);
    shBytes.set(b.subarray(0, Math.min(b.length, 63)), i * 72);
  });
  const verts = opts.verts ?? [[0, 0, 0], [64, 0, 0], [64, 64, 0], [0, 64, 0]];
  const vBytes = new Uint8Array(verts.length * 80);
  const vDv = new DataView(vBytes.buffer);
  verts.forEach((p, i) => { vDv.setFloat32(i * 80, p[0]!, true); vDv.setFloat32(i * 80 + 4, p[1]!, true); vDv.setFloat32(i * 80 + 8, p[2]!, true); });
  (opts.sts ?? []).forEach((st, i) => { vDv.setFloat32(i * 80 + 12, st[0]!, true); vDv.setFloat32(i * 80 + 16, st[1]!, true); });
  (opts.normals ?? []).forEach((n, i) => { vDv.setFloat32(i * 80 + 52, n[0]!, true); vDv.setFloat32(i * 80 + 56, n[1]!, true); vDv.setFloat32(i * 80 + 60, n[2]!, true); });
  const indexes = opts.indexes ?? [0, 1, 2, 0, 2, 3];
  const iBytes = new Uint8Array(indexes.length * 4);
  const iDv = new DataView(iBytes.buffer);
  indexes.forEach((v, i) => iDv.setInt32(i * 4, v, true));
  const faces = opts.faces ?? [{ type: 1, firstVert: 0, numVerts: 4, firstIndex: 0, numIndexes: 6 }];
  const sBytes = new Uint8Array(faces.length * 148);
  const sDv = new DataView(sBytes.buffer);
  faces.forEach((f, i) => {
    sDv.setInt32(i * 148, f.shaderIdx ?? 0, true);
    sDv.setInt32(i * 148 + 8, f.type, true);
    sDv.setInt32(i * 148 + 12, f.firstVert, true);
    sDv.setInt32(i * 148 + 16, f.numVerts, true);
    sDv.setInt32(i * 148 + 20, f.firstIndex, true);
    sDv.setInt32(i * 148 + 24, f.numIndexes, true);
    sDv.setInt32(i * 148 + 140, f.patchWidth ?? 0, true);
    sDv.setInt32(i * 148 + 144, f.patchHeight ?? 0, true);
  });
  // lump order: ENTITIES, SHADERS, PLANES, NODES, LEAFS, LEAFSURF, LEAFBRUSH,
  // MODELS, BRUSHES, BRUSHSIDES, DRAWVERTS, DRAWINDEXES, FOGS, SURFACES,
  // LIGHTMAPS, LIGHTGRID, VIS, LIGHTARRAY (empty lumps share one zero chunk)
  const lumps: Array<[number, number]> = [];
  let ofs = 8 + 18 * 8;
  const chunks = [ent, shBytes, new Uint8Array(0), vBytes, iBytes, sBytes];
  const lumpChunk = [0, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 4, 2, 5, 2, 2, 2, 2];
  const parts: Uint8Array[] = [];
  const vertBase = 8 + 144 + ent.length + shBytes.length;
  for (let li = 0; li < 18; li++) {
    const chunk = chunks[lumpChunk[li]!]!;
    lumps.push([ofs, chunk.length]);
    parts.push(chunk);
    ofs += chunk.length;
  }
  if (opts.corruptLump !== undefined) {
    lumps[opts.corruptLump] = [ofs + 99999, 40];
  }
  const total = ofs;
  const out = new Uint8Array(total);
  const id = opts.ident ?? "RBSP";
  for (let i = 0; i < 4; i++) out[i] = id.charCodeAt(i);
  new DataView(out.buffer).setInt32(4, opts.version ?? 1, true);
  const hd = new DataView(out.buffer, 8, 144);
  lumps.forEach(([o, l], i) => { hd.setInt32(i * 8, o, true); hd.setInt32(i * 8 + 4, l, true); });
  let p = 8 + 144;
  for (const c of parts) { out.set(c, p); p += c.length; }
  return { bytes: out, vertBase };
}

describe("bsp parse", () => {
  it("parses a minimal RBSP: census, tri soup, entity text", () => {
    const r = parseBsp(buildBsp({}).bytes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.census.entities).toBe(2);
    expect(r.census.shaderNames).toEqual(["textures/x/a", "noshader"]);
    expect(r.census.verts).toBe(4);
    expect(r.census.faces).toBe(1);
    expect(r.census.facesByType).toEqual({ 1: 1 });
    expect(r.census.skippedFaces).toBe(0);
    expect(r.mesh.triangles).toBe(2);
    expect([...r.mesh.positions]).toEqual([0, 0, 0, 64, 0, 0, 64, 64, 0, 0, 0, 0, 64, 64, 0, 0, 64, 0]);
    expect(r.census.bounds).toEqual({ min: [0, 0, 0], max: [64, 64, 0] });
    expect(r.entityText).toContain("worldspawn");
  });

  it("counts (not triangulates) patch/flare faces", () => {
    const r = parseBsp(buildBsp({ faces: [
      { type: 1, firstVert: 0, numVerts: 4, firstIndex: 0, numIndexes: 6 },
      { type: 2, firstVert: 0, numVerts: 0, firstIndex: 0, numIndexes: 0 },
    ] }).bytes);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.census.facesByType).toEqual({ 1: 1, 2: 1 });
    expect(r.census.skippedFaces).toBe(1);
    expect(r.mesh.triangles).toBe(2);
  });

  it("rejects bad magic, bad version, OOB lumps, empty entities", () => {
    expect(parseBsp(buildBsp({ ident: "IBSP" }).bytes)).toMatchObject({ ok: false, error: { code: "BAD_MAGIC" } });
    expect(parseBsp(buildBsp({ version: 46 }).bytes)).toMatchObject({ ok: false, error: { code: "BAD_VERSION" } });
    expect(parseBsp(buildBsp({ corruptLump: 0 }).bytes)).toMatchObject({ ok: false, error: { code: "BAD_LUMP" } });
    expect(parseBsp(buildBsp({ entities: "" }).bytes)).toMatchObject({ ok: false, error: { code: "BAD_LUMP" } });
    expect(parseBsp(buildBsp({ entities: "garbage" }).bytes)).toMatchObject({ ok: false, error: { code: "BAD_LUMP" } });
    expect(parseBsp(new Uint8Array(10))).toMatchObject({ ok: false, error: { code: "TRUNCATED" } });
  });

  it("rejects out-of-range indexes and non-finite verts", () => {
    expect(parseBsp(buildBsp({ indexes: [0, 1, 99, 0, 2, 3] }).bytes)).toMatchObject({ ok: false });
    const built = buildBsp({});
    new DataView(built.bytes.buffer).setUint32(built.vertBase, 0x7fc00000, true);
    expect(parseBsp(built.bytes)).toMatchObject({ ok: false });
  });

  it("extracts surface UV windows only when requested (additive, default off)", () => {
    const built = buildBsp({
      sts: [[0, 0], [2, 0], [2, 2], [0, 2]],
      normals: [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1]],
      faces: [{ type: 1, firstVert: 0, numVerts: 4, firstIndex: 0, numIndexes: 6, shaderIdx: 1 }],
    });
    const off = parseBsp(built.bytes);
    expect(off.ok).toBe(true);
    if (!off.ok) return;
    expect(off.surfaces).toEqual([]);
    const on = parseBsp(built.bytes, { includeSurfaces: true });
    expect(on.ok).toBe(true);
    if (!on.ok) return;
    expect(on.surfaces).toHaveLength(1);
    const s = on.surfaces[0]!;
    expect(s.shaderIdx).toBe(1);
    expect(s.shaderName).toBe("noshader");
    expect(s.type).toBe(1);
    expect([...s.sts]).toEqual([0, 0, 2, 0, 2, 2, 0, 2]);
    expect(s.meanNormal).toEqual([0, 0, 1]);
    // Mesh/census unchanged by the opt-in.
    expect(on.mesh.positions).toEqual(off.mesh.positions);
    expect(on.census).toEqual(off.census);
  });

  it("extracts patch control windows without triangulating them", () => {
    const built = buildBsp({
      verts: [[0, 0, 0], [32, 0, 16], [64, 0, 0], [0, 32, 16], [32, 32, 32], [64, 32, 16]],
      sts: [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5]],
      faces: [
        { type: 2, firstVert: 0, numVerts: 6, firstIndex: 0, numIndexes: 0, shaderIdx: 0, patchWidth: 3, patchHeight: 2 },
      ],
      indexes: [],
    });
    const r = parseBsp(built.bytes, { includeSurfaces: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.census.facesByType).toEqual({ 2: 1 });
    expect(r.census.skippedFaces).toBe(1);
    expect(r.surfaces).toHaveLength(1);
    expect(r.surfaces[0]).toMatchObject({ type: 2, patchWidth: 3, patchHeight: 2, numVerts: 6 });
    expect(r.surfaces[0]!.positions).toHaveLength(18);
  });

  it("tolerates OOB shaderIdx and bad STs when surfaces requested", () => {
    const built = buildBsp({
      faces: [{ type: 1, firstVert: 0, numVerts: 4, firstIndex: 0, numIndexes: 6, shaderIdx: 99 }],
    });
    // Poison one ST with NaN: parse must still succeed (record omitted).
    new DataView(built.bytes.buffer).setUint32(built.vertBase + 12, 0x7fc00000, true);
    const r = parseBsp(built.bytes, { includeSurfaces: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.surfaces).toEqual([]);
    expect(r.census.shaderNames).toEqual(["textures/x/a", "noshader"]);
  });
});

describe("bsp session wiring", () => {
  const blank = (name: string): ProjectFile => ({
    app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
    mapDoc: createEmptyMap(name, "empty"),
    siege: { mapName: name, teams: { team1: "A", team2: "B" }, blocks: {} },
    teamConfigs: {}, icarusScripts: [], presets: [],
  } as unknown as ProjectFile);

  it("holds session bytes, hides the layer by default, drops both on load", () => {
    const st = () => useProject.getState();
    st().loadProject(blank("bsp1"));
    expect(st().bspRef).toBeNull();
    expect(st().layers.bspref.visible).toBe(false);
    st().setBspRef({ name: "stock.bsp", data: new Uint8Array([1, 2, 3]) });
    expect(st().bspRef?.name).toBe("stock.bsp");
    st().setLayer("bspref", { visible: true });
    expect(st().layers.bspref.visible).toBe(true);
    // new project: bytes dropped, layer hidden again (unless explicitly saved visible)
    st().loadProject(blank("bsp2"));
    expect(st().bspRef).toBeNull();
    expect(st().layers.bspref.visible).toBe(false);
    st().loadProject(blank("bsp3"));
  });
});
