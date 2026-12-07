// Imported-model parsers: synthetic fixtures, no .pk3 needed.
import { describe, expect, it } from "vitest";
import { parseMd3 } from "../models/md3";
import { parseAse } from "../models/ase";
import { parseObj } from "../models/obj";
import { probeSkeletal } from "../models/glm";
import { modelCategoryOf, modelFormatOf, modelHasMeshPreview, parseModelBytes, UnsupportedModelError } from "../models/index";

/** One-surface, one-triangle MD3: header(108) + surface(108+12+68+24+24). */
function miniMd3(): Uint8Array {
  const total = 108 + 236;
  const buf = new Uint8Array(total);
  const v = new DataView(buf.buffer);
  const str = (off: number, s: string, len: number) => {
    for (let i = 0; i < Math.min(s.length, len); i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  str(0, "IDP3", 4);
  v.setInt32(4, 15, true);
  str(8, "test", 64);
  v.setInt32(12, 1, true); // frames
  v.setInt32(16, 0, true); // tags
  v.setInt32(20, 1, true); // surfaces
  v.setInt32(100, 108, true);
  v.setInt32(104, total, true);
  const s = 108;
  str(s, "IDP3", 4);
  str(s + 4, "surf", 64);
  v.setInt32(s + 72, 1, true); // numFrames
  v.setInt32(s + 76, 1, true); // numShaders
  v.setInt32(s + 80, 3, true); // numVerts
  v.setInt32(s + 84, 1, true); // numTris
  v.setInt32(s + 88, 108, true); // ofsTris
  v.setInt32(s + 92, 120, true); // ofsShaders
  v.setInt32(s + 96, 188, true); // ofsSt
  v.setInt32(s + 100, 212, true); // ofsXyz
  v.setInt32(s + 104, 236, true); // ofsEnd
  // triangle (0,1,2)
  v.setInt32(s + 108, 0, true);
  v.setInt32(s + 112, 1, true);
  v.setInt32(s + 116, 2, true);
  str(s + 120, "textures/test/wall", 64);
  // 3 verts: (0,0,0) (64,0,0) (0,64,0) in 1/64 units -> (0,0,0),(1,0,0),(0,1,0)
  const xyz = [[0, 0, 0], [64, 0, 0], [0, 64, 0]];
  xyz.forEach(([x, y, z], i) => {
    const p = s + 212 + i * 8;
    v.setInt16(p, x, true);
    v.setInt16(p + 2, y, true);
    v.setInt16(p + 4, z, true);
    v.setUint8(p + 6, 0);
    v.setUint8(p + 7, 0);
  });
  return buf;
}

describe("md3 parser", () => {
  it("decodes a one-triangle MD3 at frame 0", () => {
    const m = parseMd3(miniMd3());
    expect(m.format).toBe("md3");
    expect(m.indices).toEqual(new Uint32Array([0, 1, 2]));
    expect([...m.positions]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(m.normals).toHaveLength(9);
    expect(m.shaderNames).toEqual(["textures/test/wall"]);
    expect(m.surfaces).toEqual([{ name: "surf", triCount: 1, vertCount: 3 }]);
    expect(m.bounds.min[0]).toBe(0);
    expect(m.bounds.max[0]).toBe(1);
  });
  it("rejects bad magic and truncation without throwing foreign errors", () => {
    expect(() => parseMd3(new Uint8Array(200))).toThrow();
    const bad = miniMd3();
    bad.set([0, 0, 0, 0], 0);
    expect(() => parseMd3(bad)).toThrow(UnsupportedModelError);
  });
});

describe("ase parser", () => {
  it("reads verts/faces/materials, flat-shades", () => {
    const text = `*3DSMAX_ASCIIEXPORT 200
*MESH {
*MESH_NUMVERTEX 3
*MESH_NUMFACES 1
*MESH_VERTEX_LIST {
*MESH_VERTEX 0 0.0 0.0 0.0
*MESH_VERTEX 1 1.0 0.0 0.0
*MESH_VERTEX 2 0.0 1.0 0.0
}
*MESH_FACE_LIST {
*MESH_FACE 0: A: 0 B: 1 C: 2 AB: 1 BC: 1 CA: 1 *MESH_SMOOTHING 1 *MESH_MTLID 0
}
}
*MATERIAL_LIST { *MATERIAL 0 { *MATERIAL_NAME "brick" } }`;
    const m = parseAse(new TextEncoder().encode(text));
    expect(m.format).toBe("ase");
    expect(m.indices).toEqual(new Uint32Array([0, 1, 2]));
    expect(m.shaderNames).toEqual(["brick"]);
    // +Z face normal
    expect(m.normals[2]).toBeCloseTo(1);
  });
});

describe("obj parser", () => {
  it("reads a triangle with explicit normals", () => {
    const text = `v 0 0 0\nv 2 0 0\nv 0 2 0\nvn 0 0 1\nf 1//1 2//1 3//1\n`;
    const m = parseObj(new TextEncoder().encode(text));
    expect(m.indices).toEqual(new Uint32Array([0, 1, 2]));
    expect([...m.positions]).toEqual([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    expect([...m.normals]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  });
  it("flat-shades when normals are absent, fans n-gons", () => {
    const text = `v 0 0 0\nv 1 0 0\nv 1 1 0\nv 0 1 0\nf 1 2 3 4\n`;
    const m = parseObj(new TextEncoder().encode(text));
    expect(m.indices.length).toBe(6); // 2 tris
  });
});

describe("glm probe", () => {
  it("never throws; reports identity best-effort", () => {
    const p = probeSkeletal("glm", "models/players/x/model.glm", new Uint8Array([1, 2, 3]));
    expect(p.format).toBe("glm");
    expect(p.note).toContain("proxy");
    const g = probeSkeletal("glm", "models/a.glm", new Uint8Array([0x47, 0x4c, 0x4d, 0x00, ...new Array(2000).fill(7)]));
    expect(g.identity).toContain("GLM");
  });
});

describe("format dispatch", () => {
  it("classifies by extension", () => {
    expect(modelFormatOf("models/a/b.MD3")).toBe("md3");
    expect(modelFormatOf("models/a/b.glm")).toBe("glm");
    expect(modelFormatOf("models/a/b.skin")).toBe("skin");
    expect(modelFormatOf("models/a/b.txt")).toBe("unknown");
    expect(modelCategoryOf("models/a/b.md3")).toBe("static");
    expect(modelCategoryOf("models/a/b.ase")).toBe("static");
    expect(modelCategoryOf("models/a/b.obj")).toBe("static");
    expect(modelCategoryOf("models/a/b.glm")).toBe("ghoul2");
    expect(modelCategoryOf("models/a/b.skin")).toBe("meta");
    expect(modelCategoryOf("models/a/b.mdr")).toBe("unsupported");
    expect(modelHasMeshPreview("models/a/b.md3")).toBe(true);
    expect(modelHasMeshPreview("models/a/b.glm")).toBe(false);
  });
  it("dispatches md3 bytes, proxies glm", () => {
    expect(parseModelBytes("models/a/b.md3", miniMd3()).format).toBe("md3");
    expect(() => parseModelBytes("models/a/b.glm", new Uint8Array(64))).toThrow(UnsupportedModelError);
    expect(() => parseModelBytes("models/a/b.txt", new Uint8Array(64))).toThrow(UnsupportedModelError);
  });
});
