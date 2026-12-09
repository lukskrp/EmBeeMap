// Phase B guard: the living environment is editor dressing only.
// Toggling grass/sky must NEVER change what gets saved or exported.
import { describe, expect, it } from "vitest";
import { serializeProject } from "../projectFile";
import { createEmptySiege } from "../../types/siege";
import type { TeamConfig } from "../../types/teamconfig";

function snapshot() {
  return {
    mapDoc: { mapName: "t", worldspawn: {}, worldBrushes: [], entities: [], waypoints: { nodes: [] } },
    siege: createEmptySiege("t", "Team1", "Team2"),
    teamConfigs: {} as Record<string, TeamConfig>,
    icarusScripts: [],
    presets: [],
    editor: { layers: {} }
  };
}

describe("environment editor-only purity", () => {
  it("serializes byte-identical output with no environment keys", () => {
    const text = serializeProject(snapshot());
    expect(text).not.toMatch(/grass|sky|dome|cloud|showenv|environment/i);
    // Same logical input twice => identical bytes modulo the save timestamp.
    const strip = (t: string) => t.replace(/"savedAt": "[^"]*"/, '"savedAt": "T"');
    expect(strip(serializeProject(snapshot()))).toBe(strip(text));
  });
});
