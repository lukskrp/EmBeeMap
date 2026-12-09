import { describe, expect, it } from "vitest";
import { availableSkies, isKnownSky, skyFromDescription, skyPackFiles, skyShaderText, skyTga } from "../sky";
import { skyShaderName } from "../../types/sky";
import { validateProject } from "../validation";
import { createEmptySiege } from "../../types/siege";
import type { EntityInstance } from "../../types/entities";

describe("generated skies", () => {
  it("maps descriptions to deterministic recipes with distinct themes", () => {
    const night = skyFromDescription("dark space with stars and a moon");
    const again = skyFromDescription("dark space with stars and a moon");
    const desert = skyFromDescription("warm desert sunset");
    expect(night).toEqual(again);
    expect(night.stars).toBe(true);
    expect(desert.stars).toBe(false);
    expect(desert.palette.horizon).not.toBe(night.palette.horizon);
    expect(skyShaderName(night)).toMatch(/^skies\/gen_[a-z0-9_]+$/);
  });

  it("derives a valid sky shader and 512x384 uncompressed TGA", () => {
    const sky = skyFromDescription("stormy overcast", "My Storm");
    const text = skyShaderText(sky);
    expect(text).toContain("skyparms env/my_storm 128 -");
    expect(text).toContain("skies/my_storm");
    const tga = skyTga(sky);
    expect(tga[2]).toBe(2); // truecolor, uncompressed
    expect(tga[12] + (tga[13] << 8)).toBe(512);
    expect(tga[14] + (tga[15] << 8)).toBe(384);
    expect(tga[16]).toBe(24);
    expect(tga.length).toBe(18 + 512 * 384 * 3);
    const files = skyPackFiles(sky);
    expect(files.map((f) => f.path)).toEqual([
      "env/my_storm_up.tga", "env/my_storm_ft.tga", "env/my_storm_rt.tga",
      "env/my_storm_bk.tga", "env/my_storm_lf.tga", "env/my_storm_dn.tga",
      "scripts/my_storm.shader",
    ]);
    expect(files[0].data[12]).toBe(128); // single 128x128 face
    expect(files[0].data[16]).toBe(24);
  });

  it("recognises built-in + generated skies and resolves known shaders", () => {
    const sky = skyFromDescription("ice planet", "ice");
    const list = availableSkies([sky], {});
    expect(list).toContain("skies/yavin");
    expect(list).toContain("skies/ice");
    expect(isKnownSky("skies/yavin", [], {})).toBe(true);
    expect(isKnownSky("skies/ice", [sky], {})).toBe(true);
    expect(isKnownSky("skies/unknown", [], {})).toBe(false);
  });

  it("counts Full Authentic spawn variants toward E2 and warns on a void sky", () => {
    const point = (classname: string, i: number): EntityInstance => ({
      id: `${classname}_${i}`, classname, origin: [i * 8, 0, 0],
      fields: { classname, origin: `${i * 8} 0 0` },
    });
    const entities = [point("info_player_intermission", 0)];
    for (let i = 0; i < 16; i++) {
      entities.push(point("info_player_siegeteam1_authentic", i));
      entities.push(point("info_player_siegeteam2_authentic", i));
    }
    const doc = {
      mapName: "m", worldspawn: { classname: "worldspawn", message: "m", sky: "skies/yavin" },
      worldBrushes: [], entities, waypoints: { nodes: [] },
    };
    const siege = createEmptySiege("m");
    for (const bn of [siege.teams.team1, siege.teams.team2]) {
      siege.blocks[bn].wonround = "win";
      siege.blocks[bn].lostround = "lose";
    }
    expect(validateProject(doc, siege)).toEqual([]);
    const voidDoc = { ...doc, worldspawn: { classname: "worldspawn", message: "m" } };
    expect(validateProject(voidDoc, siege).map((i) => i.code)).toContain("E17");
  });
});
