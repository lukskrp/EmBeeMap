// End-to-end new-map workflow: empty project guides the mapper, a filled project
// validates clean, exports, and packs. Exercises newmap + validation + siegeExport +
// mbtc + pack + mapParser together — the real pipeline a new map walks.
import { describe, expect, it } from "vitest";
import { createEmptyMap } from "../newmap";
import { parseMap, serializeMap } from "../mapParser";
import { validateProject } from "../validation";
import { assetIndex } from "../assetIndex";
import { createEmptySiege } from "../../types/siege";
import { createDefaultTeamConfig } from "../mbtc";
import { buildPack, listZip, packZip } from "../pack";
import { tutorialScaleScript } from "../../types/icarus";

function filledProject() {
  const mapDoc = createEmptyMap("e2e", "room");
  const add = (classname: string, origin: [number, number, number], fields: Record<string, string> = {}) => {
    const id = `t_${classname}_${origin[0]}`;
    mapDoc.entities.push({ id, classname, origin, fields: { classname, origin: origin.join(" "), ...fields } });
  };
  for (let i = 0; i < 16; i++) {
    add("info_player_siegeteam1", [-300 + i * 40, -350, 8]);
    add("info_player_siegeteam2", [-300 + i * 40, 350, 8]);
  }
  add("trigger_once", [0, 0, 48], { targetname: "hack", target: "obj1", teamuser: "1", usetime: "5000", spawnflags: "4" });
  add("info_siege_objective", [0, 0, 140], { targetname: "obj1", objective: "1", side: "1" });
  // trigger brush so W107 stays quiet
  mapDoc.entities.find((e) => e.fields["targetname"] === "hack")!.brushes = [{
    planes: [
      { p1: [-1, -1, 0], p2: [-1, -1, 1], p3: [-1, 1, 0], texture: "system/trigger", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
      { p1: [1, -1, 0], p2: [1, 1, 0], p3: [1, 1, 1], texture: "system/trigger", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 },
      { p1: [-1, -1, 0], p2: [1, -1, 0], p3: [1, -1, 1], texture: "system/trigger", xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1 }
    ]
  }];

  const siege = createEmptySiege("e2e", "Rebels", "Imperials");
  for (const bn of [siege.teams.team1, siege.teams.team2]) {
    const b = siege.blocks[bn];
    b.UseTeam = `${bn}_E2E`;
    b.roundover_target = "siegeend";
    b.Objectives = [{ index: 1, goalname: "g", final: bn === siege.teams.team1 ? 0 : 1 }];
  }
  siege.blocks[siege.teams.team1].Timed = 300;
  const teamConfigs = {
    Rebels_E2E: { ...createDefaultTeamConfig("Rebels_E2E", "Rebels"), classes: [{ className: "c1", subclasses: [] }] },
    Imperials_E2E: { ...createDefaultTeamConfig("Imperials_E2E", "Imperials"), classes: [{ className: "c2", subclasses: [] }] }
  };
  return { mapDoc, siege, teamConfigs, icarusScripts: [tutorialScaleScript()] };
}

describe("new-map workflow", () => {
  it("empty map reports E1/E2 guidance, starter room gives geometry", () => {
    const empty = createEmptyMap("e", "empty");
    expect(empty.worldBrushes).toHaveLength(0);
    const codes = validateProject(empty, createEmptySiege("e", "T1", "T2")).map((i) => i.code);
    expect(codes).toContain("E1");
    expect(codes).toContain("E2");

    const room = createEmptyMap("e", "room");
    expect(room.worldBrushes).toHaveLength(6);
    expect(room.entities.some((e) => e.classname === "info_player_intermission")).toBe(true);
  });

  it("flags misc_model paths missing from the session model index (E18)", () => {
    const { mapDoc, siege, icarusScripts } = filledProject();
    mapDoc.entities.push({ id: "t_misc", classname: "misc_model", origin: [0, 0, 64], fields: { classname: "misc_model", origin: "0 0 64", model: "models/props/ghost.md3" } });
    mapDoc.entities.push({ id: "t_misc2", classname: "misc_model", origin: [64, 0, 64], fields: { classname: "misc_model", origin: "64 0 64" } });
    // Empty model index: only the path-less misc_model warns (a missing path is
    // always a problem; unresolvable references stay quiet like E13/E16).
    expect(validateProject(mapDoc, siege, icarusScripts).filter((i) => i.code === "E18")).toHaveLength(1);
    // Non-empty index without the key: ghost path + missing path both warn.
    assetIndex.models["models/props/other.md3"] = [{ rootId: "test", pk3: "t.pk3", path: "models/props/other.md3" }];
    try {
      const e18 = validateProject(mapDoc, siege, icarusScripts).filter((i) => i.code === "E18");
      expect(e18).toHaveLength(2);
      expect(e18.every((i) => i.severity === "warn")).toBe(true);
      // A resolved model goes quiet.
      mapDoc.entities[mapDoc.entities.length - 2].fields["model"] = "models/props/other.md3";
      expect(validateProject(mapDoc, siege, icarusScripts).filter((i) => i.code === "E18")).toHaveLength(1);
    } finally {
      delete assetIndex.models["models/props/other.md3"];
    }
  });

  it("filled project validates with zero errors, exports and packs", () => {
    const { mapDoc, siege, teamConfigs, icarusScripts } = filledProject();
    // .map round-trips through the text format
    const reparsed = parseMap(serializeMap(mapDoc), "e2e").doc;
    expect(reparsed.entities).toHaveLength(mapDoc.entities.length);

    const issues = validateProject(reparsed, siege, icarusScripts);
    expect(issues.filter((i) => i.severity === "error")).toEqual([]);

    const build = buildPack(reparsed, siege, teamConfigs, {
      includeMapSource: true,
      bsp: { fileName: "e2e.bsp", data: new Uint8Array([7]) },
      extras: [],
      arenaLongName: "E2E",
      arenaType: "MB",
      icarus: icarusScripts
    });
    expect(build.errors).toEqual([]);
    const names = listZip(packZip(build.entries)).map((e) => e.path);
    expect(names).toContain("maps/e2e.bsp");
    expect(names).toContain("maps/e2e.map");
    expect(names).toContain("scripts/UniSSUnus.eib");
    expect(names).toContain("ext_data/mb2/teamconfig/Rebels_E2E.mbtc");
  });
});
