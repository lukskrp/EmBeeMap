import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseMd3, projectMd3Model } from "../gameData/md3";
import { describeShaderStage, parseShaderPreview } from "../gameData/shaderPreview";
import { findClassIcon, findMd3Model, mimeTypeForPath } from "../gameData/iconPreview";
import { GameAssetIndex } from "../gameData/gameAssetIndex";

interface Md3SurfaceInput {
  name: string;
  shader?: string;
  positions: [number, number, number][];
  triangles: [number, number, number][];
}

function buildMd3(name: string, surfaces: Md3SurfaceInput[], frames = 1): Uint8Array {
  const enc = new TextEncoder();
  const frameSize = 56;
  let total = 108 + frames * frameSize;
  const surfaceOffsets: number[] = [];
  for (const surf of surfaces) {
    surfaceOffsets.push(total);
    total += 108 + (surf.shader ? 68 : 0)
      + surf.triangles.length * 12
      + surf.positions.length * 8 * frames;
  }
  const bytes = new Uint8Array(total);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, value: string, max: number) => {
    const data = enc.encode(value);
    bytes.set(data.subarray(0, max), offset);
  };
  const i32 = (o: number, v: number) => view.setInt32(o, v, true);
  const f32 = (o: number, v: number) => view.setFloat32(o, v, true);
  writeAscii(0, "IDP3", 4);
  i32(4, 15);
  writeAscii(8, name, 64);
  i32(72, 0);
  i32(76, frames);
  i32(80, 0);
  i32(84, surfaces.length);
  i32(88, 0);
  i32(92, 108);
  i32(96, 0);
  i32(100, 108 + frames * frameSize);
  i32(104, total);

  // Frame 0 bounds + name
  const positions = surfaces.flatMap(s => s.positions);
  const mins = [0, 1, 2].map(k => Math.min(...positions.map(p => p[k])));
  const maxs = [0, 1, 2].map(k => Math.max(...positions.map(p => p[k])));
  for (let k = 0; k < 3; k++) f32(108 + k * 4, mins[k]);
  for (let k = 0; k < 3; k++) f32(108 + 12 + k * 4, maxs[k]);
  writeAscii(108 + 36, "frame0", 16);

  surfaces.forEach((surf, si) => {
    const off = surfaceOffsets[si];
    writeAscii(off, "IDP3", 4);
    writeAscii(off + 4, surf.name, 64);
    i32(off + 68, 0);
    i32(off + 72, frames);
    i32(off + 76, surf.shader ? 1 : 0);
    i32(off + 80, surf.positions.length);
    i32(off + 84, surf.triangles.length);
    const ofsShaders = 108;
    const ofsTriangles = ofsShaders + (surf.shader ? 68 : 0);
    const ofsXyz = ofsTriangles + surf.triangles.length * 12;
    i32(off + 88, ofsTriangles);
    i32(off + 92, ofsShaders);
    i32(off + 96, 0);
    i32(off + 100, ofsXyz);
    i32(off + 104, ofsXyz + surf.positions.length * 8 * frames);
    if (surf.shader) writeAscii(off + ofsShaders, surf.shader, 64);
    surf.triangles.forEach((tri, ti) => {
      i32(off + ofsTriangles + ti * 12, tri[0]);
      i32(off + ofsTriangles + ti * 12 + 4, tri[1]);
      i32(off + ofsTriangles + ti * 12 + 8, tri[2]);
    });
    surf.positions.forEach((pos, vi) => {
      for (let frame = 0; frame < frames; frame++) {
        const p = off + ofsXyz + (frame * surf.positions.length + vi) * 8;
        view.setInt16(p, Math.round(pos[0] * 64), true);
        view.setInt16(p + 2, Math.round(pos[1] * 64), true);
        view.setInt16(p + 4, Math.round(pos[2] * 64), true);
        view.setInt16(p + 6, 0, true);
      }
    });
  });
  return bytes;
}

describe("MD3 parser and projection", () => {
  const bytes = buildMd3("tri_test", [{
    name: "tri", shader: "models/test/shader",
    positions: [[1, 0, 0], [0, 2, 0], [0, 0, 3]],
    triangles: [[0, 1, 2]],
  }]);

  it("reads the first frame, shader and bounds", () => {
    const model = parseMd3(bytes);
    expect(model).toMatchObject({
      name: "tri_test", version: 15, frames: 1, tags: 0, totalVertices: 3, totalTriangles: 1,
    });
    expect(model.warnings).toEqual([]);
    expect(model.surfaces).toHaveLength(1);
    expect(model.surfaces[0]).toMatchObject({
      name: "tri", shader: "models/test/shader", numVerts: 3, numTriangles: 1,
      mins: [0, 0, 0], maxs: [1, 2, 3],
      triangles: [[0, 1, 2]],
    });
    expect(model.surfaces[0].positions).toEqual([[1, 0, 0], [0, 2, 0], [0, 0, 3]]);
  });

  it("rejects invalid or truncated MD3 files", () => {
    expect(() => parseMd3(new Uint8Array([1, 2, 3]))).toThrow(/too small/);
    const bad = bytes.slice();
    bad.set(new TextEncoder().encode("NOPE"), 0);
    expect(() => parseMd3(bad)).toThrow(/not an MD3/);
    const badTri = buildMd3("bad", [{
      name: "tri", positions: [[0, 0, 0], [1, 0, 0], [0, 1, 0]], triangles: [[0, 1, 9]],
    }]);
    expect(() => parseMd3(badTri)).toThrow(/missing vertex/);
  });

  it("warns when a surface exceeds 999 vertices or 1999 triangles", () => {
    const manyVerts: [number, number, number][] = Array.from({ length: 1000 }, (_, i) => [i / 100, 0, 0]);
    const manyTris: [number, number, number][] = Array.from({ length: 2000 }, () => [0, 0, 0]);
    const model = parseMd3(buildMd3("limits", [{
      name: "limits", positions: manyVerts, triangles: manyTris,
    }]));
    expect(model.warnings.join(" ")).toMatch(/1000 vertices exceeds 999/);
    expect(model.warnings.join(" ")).toMatch(/2000 triangles exceeds 1999/);
  });

  it("projects deterministically inside the viewport and reacts to rotation", () => {
    const model = parseMd3(bytes);
    const a = projectMd3Model(model, { yaw: 0, pitch: 0, width: 200, height: 100 });
    const b = projectMd3Model(model, { yaw: 0, pitch: 0, width: 200, height: 100 });
    expect(a).toEqual(b);
    expect(a.triangles).toHaveLength(1);
    for (const [x, y] of a.triangles[0].points) {
      expect(x).toBeGreaterThanOrEqual(8 - 1e-6);
      expect(x).toBeLessThanOrEqual(192 + 1e-6);
      expect(y).toBeGreaterThanOrEqual(8 - 1e-6);
      expect(y).toBeLessThanOrEqual(92 + 1e-6);
    }
    expect(a.triangles[0].shade).toBeGreaterThan(0);
    const rotated = projectMd3Model(model, { yaw: 45, pitch: 20, width: 200, height: 100 });
    expect(rotated.triangles[0].points).not.toEqual(a.triangles[0].points);
  });
});

describe("shader preview parser", () => {
  it("parses the committed shader fixture", () => {
    const text = readFileSync(new URL("../../../mcp/testdata/gamedata/fixtures/shader/minimal.shader", import.meta.url), "utf8");
    const defs = parseShaderPreview(text);
    expect(defs).toHaveLength(1);
    expect(defs[0]).toMatchObject({
      name: "textures/test/minimal", surfaceparms: ["noimpact"], stages: [
        { index: 1, map: "$lightmap" },
        { index: 2, map: "textures/test/minimal.tga", blendFunc: "GL_SRC_ALPHA GL_ONE_MINUS_SRC_ALPHA" },
      ],
    });
  });

  it("captures shader directives and stage metadata", () => {
    const text = [
      "textures/demo/wall", "{",
      "\tqer_editorimage textures/demo/wall_editor.tga",
      "\tcull disable", "\tsort additive", "\tsurfaceparm additive", "\tsurfaceparm noshadow",
      "\t{", "\t\tmap textures/demo/wall.tga", "\t\tblendFunc GL_ONE GL_ONE",
      "\t\trgbGen wave sin 0 1 0 0.25", "\t\talphaGen const 0.5",
      "\t\ttcMod scroll 0.5 0.5", "\t\ttcMod scale 2 2", "\t\tdepthWrite", "\tdepthFunc equal", "\t}",
      "}",
      "textures/demo/plain", "{", "\tsurfaceparm nodraw", "}", "",
    ].join("\n");
    const defs = parseShaderPreview(text);
    expect(defs).toHaveLength(2);
    expect(defs[0].editorImage).toBe("textures/demo/wall_editor.tga");
    expect(defs[0].cull).toBe("disable");
    expect(defs[0].sort).toBe("additive");
    expect(defs[0].surfaceparms).toEqual(["additive", "noshadow"]);
    expect(defs[0].stages).toHaveLength(1);
    expect(defs[0].stages[0]).toMatchObject({
      index: 1, map: "textures/demo/wall.tga", blendFunc: "GL_ONE GL_ONE",
      rgbGen: "wave sin 0 1 0 0.25", alphaGen: "const 0.5",
      tcMod: ["scroll 0.5 0.5", "scale 2 2"], depthFunc: "equal",
    });
    expect(describeShaderStage(defs[0].stages[0])).toContain("Stage 1");
    expect(describeShaderStage(defs[0].stages[0])).toContain("blendFunc=GL_ONE GL_ONE");
    expect(defs[1]).toMatchObject({ name: "textures/demo/plain", surfaceparms: ["nodraw"], stages: [] });
  });
});

describe("preview asset resolution", () => {
  const index = new GameAssetIndex();
  index.addPath("models/players/test/mb2_icon_shiny.tga");
  index.addPath("models/players/test/model.md3");
  index.addPath("models/players/test/model_default.skin");
  index.addPath("models/players/other/model.glm");
  index.add("shader", "textures/test/icon", "shaders/test.shader", "base.pk3");

  it("resolves class icon references with or without an extension", () => {
    expect(findClassIcon(index, "models/players/test/mb2_icon_shiny")?.path)
      .toBe("models/players/test/mb2_icon_shiny.tga");
    expect(findClassIcon(index, "models/players/test/mb2_icon_shiny.tga")?.path)
      .toBe("models/players/test/mb2_icon_shiny.tga");
    expect(findClassIcon(index, "textures/test/icon")?.path).toBe("shaders/test.shader");
    expect(findClassIcon(index, "models/players/test/nope")).toBeNull();
    expect(findClassIcon(index, undefined)).toBeNull();
    expect(findClassIcon(null, "models/players/test/mb2_icon_shiny")).toBeNull();
  });

  it("resolves MD3 models by folder or exact path and ignores GLM", () => {
    expect(findMd3Model(index, "test")?.path).toBe("models/players/test/model.md3");
    expect(findMd3Model(index, "models/players/test/model.md3")?.path).toBe("models/players/test/model.md3");
    expect(findMd3Model(index, "other")).toBeNull();
    expect(findMd3Model(index, "models/players/other/model.glm")).toBeNull();
    expect(findMd3Model(index, "")).toBeNull();
  });

  it("maps preview extensions to MIME types", () => {
    expect(mimeTypeForPath("a.TGA")).toBe("image/x-tga");
    expect(mimeTypeForPath("a.jpg")).toBe("image/jpeg");
    expect(mimeTypeForPath("a.png")).toBe("image/png");
    expect(mimeTypeForPath("a.bin")).toBe("application/octet-stream");
  });
});
