import { describe, expect, it } from "vitest";
import { buildPack, listZip, packZip } from "../pack";
import { buildSampleMap, buildSampleSiege } from "../sample";
import { ICE_TEXTURE } from "../ice";
import { createDefaultTeamConfig } from "../mbtc";
import { skyFromDescription } from "../sky";

function teamConfigs() {
  const s = buildSampleSiege("samplemap");
  const t1 = s.blocks[s.teams.team1].UseTeam, t2 = s.blocks[s.teams.team2].UseTeam;
  return { [t1]: createDefaultTeamConfig(t1, "R"), [t2]: createDefaultTeamConfig(t2, "I") };
}

describe("pack", () => {
  it("assembles siege + arena + mbtcs and round-trips through zip", () => {
    const build = buildPack(buildSampleMap("samplemap"), buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false,
      bsp: { fileName: "samplemap.bsp", data: new Uint8Array([9, 9]) },
      extras: [{ path: "scripts/fx.ibi", data: new Uint8Array([1]) }],
      arenaLongName: "Sample",
      arenaType: "MB",
      icarus: [{ name: "UniSSUnus", description: "d", actions: [] }]
    });
    expect(build.errors).toEqual([]);
    expect(build.manifest.map((m) => m.path).sort()).toEqual([
      "ext_data/mb2/teamconfig/Samplemap_Imperials.mbtc",
      "ext_data/mb2/teamconfig/Samplemap_Rebels.mbtc",
      "maps/samplemap.bsp",
      "maps/samplemap.siege",
      "scripts/UniSSUnus.eib",
      "scripts/UniSSUnus.txt",
      "scripts/fx.ibi",
      "scripts/samplemap.arena"
    ]);
    const names = listZip(packZip(build.entries)).map((e) => e.path).sort();
    expect(names).toEqual(build.manifest.map((m) => m.path).sort());
    const arena = new TextDecoder().decode(build.entries["scripts/samplemap.arena"]);
    expect(arena).toContain('type "MB"');
    const fragBuild = buildPack(buildSampleMap("m"), buildSampleSiege("m"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "M", arenaType: "MB", arenaFraglimit: 10, extras: []
    });
    expect(new TextDecoder().decode(fragBuild.entries["scripts/m.arena"])).toContain("fraglimit 10");
  });

  it("packs generated skies as shader + cubemap TGA", () => {
    const sky = skyFromDescription("snowy hoth daylight", "ice_test");
    const build = buildPack(buildSampleMap("samplemap"), buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "Sample", arenaType: "MB", extras: [],
      generatedSkies: [sky]
    });
    expect(build.errors).toEqual([]);
    expect(build.manifest.map((m) => m.path)).toContain("env/ice_test_ft.tga");
    expect(build.manifest.map((m) => m.path)).toContain("scripts/ice_test.shader");
    expect(new TextDecoder().decode(build.entries["scripts/ice_test.shader"])).toContain("skyparms env/ice_test 128 -");
  });

  it("packs the ice surface (slick shader + pixels) only when a face uses it", () => {
    const plain = buildPack(buildSampleMap("samplemap"), buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "Sample", arenaType: "MB", extras: []
    });
    expect(plain.errors).toEqual([]);
    expect(plain.manifest.map((m) => m.path)).not.toContain("shaders/embeemap_ice.shader");
    const doc = buildSampleMap("samplemap");
    doc.worldBrushes[0]!.planes[5] = { ...doc.worldBrushes[0]!.planes[5]!, texture: ICE_TEXTURE };
    const iced = buildPack(doc, buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "Sample", arenaType: "MB", extras: []
    });
    expect(iced.errors).toEqual([]);
    expect(iced.manifest.map((m) => m.path)).toContain("shaders/embeemap_ice.shader");
    expect(iced.manifest.map((m) => m.path)).toContain("textures/embeemap/ice.tga");
    expect(new TextDecoder().decode(iced.entries["shaders/embeemap_ice.shader"])).toContain("surfaceparm slick");
    const note = iced.manifest.find((m) => m.path === "shaders/embeemap_ice.shader")?.note;
    expect(note).toMatch(/slick/);
  });

  it("merges pack-on-demand model bytes with the imported-model note", () => {
    const build = buildPack(buildSampleMap("samplemap"), buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "Sample", arenaType: "MB", extras: [],
      modelFiles: [
        { path: "models/props/crate.md3", data: new Uint8Array([9]) },
        { path: "models/props/crate_default.skin", data: new Uint8Array([7]) },
      ]
    });
    expect(build.errors).toEqual([]);
    expect(build.manifest.map((m) => m.path)).toContain("models/props/crate.md3");
    const note = build.manifest.find((m) => m.path === "models/props/crate.md3")?.note;
    expect(note).toMatch(/imported model/);
  });

  it("rejects escaping and duplicate extra paths, and errors on missing team config", () => {
    const build = buildPack(buildSampleMap("m"), buildSampleSiege("m"), {}, {
      includeMapSource: false, bsp: null, arenaLongName: "M", arenaType: "MB",
      extras: [
        { path: "../evil.txt", data: new Uint8Array([1]) },
        { path: "scripts/A.ibi", data: new Uint8Array([1]) },
        { path: "scripts/a.ibi", data: new Uint8Array([2]) }
      ]
    });
    expect(build.errors.join()).toMatch(/escapes/);
    expect(build.errors.join()).toMatch(/duplicate/);
    expect(build.errors.join()).toMatch(/no team config/);
    expect(build.warnings.join()).toMatch(/no \.bsp/);
  });

  it("packs waypoint nodes as a botroutes/<map>.wnt sidecar, and skips empty graphs", () => {
    const map = buildSampleMap("samplemap");
    const withWp = {
      ...map,
      waypoints: { nodes: [
        { id: "wp_1", pos: [0, 0, 0] as [number, number, number], flags: 0, weight: 0, links: [{ to: "wp_2", forceJump: false }] },
        { id: "wp_2", pos: [300, 0, 0] as [number, number, number], flags: 0, weight: 0, links: [{ to: "wp_1", forceJump: false }] },
      ] },
    };
    const build = buildPack(withWp, buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "Sample", arenaType: "MB", extras: [],
    });
    expect(build.errors).toEqual([]);
    const wnt = build.manifest.find((m) => m.path === "botroutes/samplemap.wnt");
    expect(wnt?.source).toBe("generated");
    const text = new TextDecoder().decode(build.entries["botroutes/samplemap.wnt"]);
    expect(text.trim().split("\n")).toHaveLength(2);
    expect(text).toContain("{ 1 }");
    // empty graph: no sidecar at all
    const bare = buildPack(buildSampleMap("samplemap"), buildSampleSiege("samplemap"), teamConfigs(), {
      includeMapSource: false, bsp: null, arenaLongName: "Sample", arenaType: "MB", extras: [],
    });
    expect(bare.manifest.map((m) => m.path)).not.toContain("botroutes/samplemap.wnt");
  });
});
