import { describe, expect, it } from "vitest";
import { parseShaderFile } from "../shader";

const SAMPLE = `
// comment
textures/yavin/wall01
{
    qer_editorimage textures/yavin/wall01_ed
    surfaceparm nomarks
    {
        map textures/yavin/wall01
        rgbGen identity
    }
    {
        map $lightmap
    }
}

common/caulk
{
    surfaceparm nodraw
    surfaceparm nolightmap
}
`;

describe("parseShaderFile", () => {
  it("extracts editorimage, surfaceparms and stage maps", () => {
    const [wall] = parseShaderFile(SAMPLE);
    expect(wall.name).toBe("textures/yavin/wall01");
    expect(wall.editorImage).toBe("textures/yavin/wall01_ed");
    expect(wall.surfaceparms).toContain("nomarks");
    expect(wall.stages.map((s) => s.map)).toEqual(["textures/yavin/wall01", "$lightmap"]);
    expect(wall.tool).toBe(false);
  });

  it("flags nodraw/common shaders as tools", () => {
    const shaders = parseShaderFile(SAMPLE);
    expect(shaders[1].tool).toBe(true);
    expect(shaders[1].noDraw).toBe(true);
  });

  it("skips table blocks without crashing", () => {
    expect(() => parseShaderFile("table foo { { map x } }\ntextures/a\n{\n}\n")).not.toThrow();
  });
});
