import { describe, expect, it } from "vitest";
import { defaultLayers, LAYER_DEFS, layerOf } from "../layers";
import { parseProjectFile, serializeProject } from "../projectFile";
import { buildSampleMap } from "../sample";

describe("layers", () => {
  it("maps every placeable registry classname to a real layer", () => {
    const ids = new Set(LAYER_DEFS.map((d) => d.id));
    expect(ids.has(layerOf("worldspawn"))).toBe(true);
    expect(layerOf("info_player_siegeteam1")).toBe("spawns1");
    expect(layerOf("info_player_siegeteam2")).toBe("spawns2");
    expect(layerOf("info_player_payload_attackers")).toBe("spawns1");
    expect(layerOf("info_player_payload_defenders")).toBe("spawns2");
    expect(layerOf("info_siege_objective")).toBe("objectives");
    expect(layerOf("target_siege_end")).toBe("objectives");
    expect(layerOf("trigger_once")).toBe("triggers");
    expect(layerOf("trigger_capture")).toBe("triggers");
    expect(layerOf("func_door")).toBe("func");
    expect(layerOf("target_delay")).toBe("logic");
    expect(layerOf("target_scriptrunner")).toBe("scripts");
    expect(layerOf("misc_resupply_health")).toBe("pickups");
    expect(layerOf("NPC_spawner")).toBe("npcs");
    expect(layerOf("NPC_Rebel")).toBe("npcs");
    expect(layerOf("path_corner")).toBe("paths");
    expect(layerOf("light")).toBe("lights");
    expect(layerOf("fx_runner")).toBe("fx");
    expect(layerOf("target_speaker")).toBe("fx");
    expect(layerOf("info_player_intermission")).toBe("markers");
    expect(layerOf("misc_teleporter_dest")).toBe("markers");
    expect(layerOf("misc_model")).toBe("decor");
    expect(layerOf("something_totally_unknown")).toBe("other");
  });

  it("sample map entities land on sensible layers", () => {
    const doc = buildSampleMap("l");
    const byClass = (c: string) => doc.entities.filter((e) => e.classname === c).length;
    expect(byClass("info_player_siegeteam1")).toBeGreaterThan(0);
    for (const e of doc.entities) {
      expect(LAYER_DEFS.some((d) => d.id === layerOf(e.classname))).toBe(true);
    }
  });

  it("layer visibility persists through project save/load", () => {
    const layers = defaultLayers();
    layers.triggers = { visible: false, locked: true };
    const text = serializeProject({
      mapDoc: buildSampleMap("l"),
      siege: { mapName: "l", teams: { team1: "A", team2: "B" }, blocks: {} },
      teamConfigs: {},
      icarusScripts: [],
      editor: { layers }
    });
    const back = parseProjectFile(text);
    expect(back.editor?.layers?.triggers).toEqual({ visible: false, locked: true });
  });

  it("old project files without editor state still load", () => {
    const text = serializeProject({
      mapDoc: buildSampleMap("l"),
      siege: { mapName: "l", teams: { team1: "A", team2: "B" }, blocks: {} },
      teamConfigs: {},
      icarusScripts: []
    });
    expect(parseProjectFile(text).editor).toBeUndefined();
  });
});
