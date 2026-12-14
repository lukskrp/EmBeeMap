// Ice surface property: generated slick shader + pixels, pure lib.
import { describe, expect, it } from "vitest";
import {
  ICE_BLUE, ICE_IMAGE_PATH, ICE_SHADER_FILE, ICE_TEXTURE,
  icePackFiles, iceShaderText, iceTga, isIceTexture, mapTextUsesIce, mapUsesIce,
} from "../ice";
import { parseShaderFile } from "../shader";
import { boxBrush } from "../sample";
// Side-effect import: registers builtin textures in the asset index, exactly
// as the running editor has them (E13 stays quiet on a truly empty index).
import { assetIndex } from "../assets";
void assetIndex;
import { createBoxBrush } from "../paint";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { validateProject } from "../validation";
import type { MapDoc } from "../../types/entities";

const blankDoc = (): MapDoc => ({
  mapName: "t",
  worldspawn: { classname: "worldspawn" },
  worldBrushes: [],
  entities: [],
  waypoints: { nodes: [] },
  cameraBookmarks: [],
});

describe("ice surface", () => {
  it("recognises the ice texture, case-insensitively", () => {
    expect(isIceTexture(ICE_TEXTURE)).toBe(true);
    expect(isIceTexture("Textures/EmBeeMap/Ice")).toBe(true);
    expect(isIceTexture("textures/embeemap_starter/snow")).toBe(false);
    expect(isIceTexture("")).toBe(false);
    expect(ICE_BLUE).toBe(0x9fd8ef);
  });

  it("generates a slick shader the engine + q3map2 accept", () => {
    const defs = parseShaderFile(iceShaderText());
    expect(defs).toHaveLength(1);
    expect(defs[0]!.name).toBe(ICE_TEXTURE);
    expect(defs[0]!.surfaceparms).toContain("slick");
    expect(iceShaderText()).toContain(ICE_IMAGE_PATH);
  });

  it("generates deterministic pale-blue TGA pixels", () => {
    const a = iceTga(), b = iceTga(64);
    expect(a.length).toBe(18 + 128 * 128 * 3);
    expect(a[2]).toBe(2); // uncompressed truecolor
    expect(a[16]).toBe(24);
    expect(a[12]).toBe(128);
    expect(b.length).toBe(18 + 64 * 64 * 3);
    // determinism: same bytes twice
    expect(Buffer.from(iceTga()).equals(Buffer.from(a))).toBe(true);
    // pale blue on average (B > R, all channels bright)
    let r = 0, g = 0, bl = 0;
    const n = 128 * 128;
    for (let i = 0; i < n; i++) { bl += a[18 + i * 3]!; g += a[18 + i * 3 + 1]!; r += a[18 + i * 3 + 2]!; }
    expect(bl / n).toBeGreaterThan(r / n);
    expect(r / n).toBeGreaterThan(140);
    expect(bl / n).toBeGreaterThan(190);
  });

  it("packs pixels + shader to engine-readable paths", () => {
    expect(icePackFiles().map((f) => f.path).sort()).toEqual(
      [ICE_IMAGE_PATH, ICE_SHADER_FILE].sort());
    expect(ICE_SHADER_FILE.startsWith("shaders/")).toBe(true);
  });

  it("detects ice in staged (prefix-less) map text for the compile stager", () => {
    expect(mapTextUsesIce(`( 0 0 0 ) ( 0 1 0 ) ( 1 1 0 ) embeemap/ice 0 0 0 1 1 0 0 0`)).toBe(true);
    expect(mapTextUsesIce(`"texture" "textures/embeemap/ice"`)).toBe(false); // editor form, not staged
    expect(mapTextUsesIce(`( 0 0 0 ) ( 0 1 0 ) ( 1 1 0 ) embeemap_starter/rock 0 0 0 1 1 0 0 0`)).toBe(false);
    expect(mapTextUsesIce(`( 0 0 0 ) ( 0 1 0 ) ( 1 1 0 ) textures/embeemap/icecream 0 0 0 1 1 0 0 0`)).toBe(false);
  });

  it("detects ice on world and entity faces", () => {
    const doc = blankDoc();
    expect(mapUsesIce(doc)).toBe(false);
    const b = boxBrush([0, 0, 0], [64, 64, 16], "textures/embeemap_starter/rock");
    doc.worldBrushes.push(b);
    expect(mapUsesIce(doc)).toBe(false);
    b.planes[5] = { ...b.planes[5]!, texture: ICE_TEXTURE };
    expect(mapUsesIce(doc)).toBe(true);
  });

  it("ice faces never raise E13 missing-texture (control still flags)", () => {
    const doc = createEmptyMap("icebox", "empty");
    doc.worldBrushes.push(createBoxBrush([0, 0, 0], [256, 256, 16], ICE_TEXTURE));
    const clean = validateProject(doc, createEmptySiege("icebox", "T1", "T2"));
    expect(clean.filter((i) => i.code === "E13" && i.message.includes("ice"))).toEqual([]);
    doc.worldBrushes.push(createBoxBrush([300, 0, 0], [332, 32, 32], "textures/gone/wall"));
    const flagged = validateProject(doc, createEmptySiege("icebox", "T1", "T2"));
    expect(flagged.some((i) => i.code === "E13" && i.message.includes("textures/gone/wall"))).toBe(true);
  });
});
