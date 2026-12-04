import { describe, expect, it } from "vitest";
import { AUTOSAVE_KEY, memoryStorage, readAutosave, writeAutosave } from "../autosave";
import { buildSampleMap } from "../sample";
import { buildSampleSiege } from "../sample";
import { createDefaultTeamConfig } from "../mbtc";
import { tutorialScaleScript } from "../../types/icarus";

const snapshot = () => {
  const siege = buildSampleSiege("auto");
  return {
    mapDoc: buildSampleMap("auto"),
    siege,
    teamConfigs: { x: createDefaultTeamConfig("x", "Team 1") },
    icarusScripts: [tutorialScaleScript()],
    presets: [],
    editor: { brushTint: ["#C9B99A"] as (string | null)[] }
  };
};

describe("autosave sandbox", () => {
  it("round-trips a snapshot through injected storage", () => {
    const st = memoryStorage();
    expect(readAutosave(st)).toBeNull();
    expect(writeAutosave(snapshot(), st)).toBe(true);
    const back = readAutosave(st);
    expect(back?.mapDoc.mapName).toBe("auto");
    expect(back?.editor?.brushTint).toEqual(["#C9B99A"]);
  });

  it("returns null for corrupt snapshots instead of throwing", () => {
    const st = memoryStorage();
    st.setItem(AUTOSAVE_KEY, "{not json");
    expect(readAutosave(st)).toBeNull();
    st.setItem(AUTOSAVE_KEY, JSON.stringify({ app: "Nope", version: 1 }));
    expect(readAutosave(st)).toBeNull();
  });

  it("degrades gracefully with no storage at all", () => {
    const dead = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
    expect(writeAutosave(snapshot(), dead)).toBe(false);
    expect(readAutosave(dead)).toBeNull();
  });
});
