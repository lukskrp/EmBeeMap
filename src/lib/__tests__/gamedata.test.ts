import { describe, expect, it } from "vitest";
import { GAME_DATA_CANDIDATES, isGameDataDir, probeGameData, type FsProbe } from "../gamedata";

const fsOf = (tree: Record<string, string[]>): FsProbe => ({
  exists: async (p) => p in tree,
  readDir: async (p) => {
    if (!(p in tree)) throw new Error("missing");
    return tree[p];
  }
});

describe("gamedata auto-detect", () => {
  it("only lists plausible Windows install homes, all GameData roots", () => {
    expect(GAME_DATA_CANDIDATES.length).toBeGreaterThanOrEqual(4);
    for (const c of GAME_DATA_CANDIDATES) {
      expect(c.endsWith("GameData")).toBe(true);
      expect(c).toMatch(/^[A-Z]:\//);
    }
    expect(GAME_DATA_CANDIDATES.some((c) => c.includes("Steam"))).toBe(true);
    expect(GAME_DATA_CANDIDATES.some((c) => c.includes("GOG"))).toBe(true);
    expect(GAME_DATA_CANDIDATES.some((c) => c.includes("LucasArts"))).toBe(true);
  });

  it("accepts base/ holders and loose-pk3 dirs, rejects the rest", async () => {
    const fs = fsOf({ "/g": ["base", "MBII"], "/b": ["assets0.pk3", "readme.txt"], "/e": [], "/x": ["docs"] });
    expect(await isGameDataDir(fs, "/g")).toBe(true);
    expect(await isGameDataDir(fs, "/b")).toBe(true);
    expect(await isGameDataDir(fs, "/e")).toBe(false);
    expect(await isGameDataDir(fs, "/x")).toBe(false);
    expect(await isGameDataDir(fs, "/missing")).toBe(false);
  });

  it("probes in order, skipping missing and invalid candidates", async () => {
    const fs = fsOf({
      "C:/Steam/GameData": ["docs"],
      "D:/Steam/GameData": ["base", "MBII"]
    });
    expect(await probeGameData(fs, ["C:/Steam/GameData", "D:/Steam/GameData"])).toBe("D:/Steam/GameData");
    expect(await probeGameData(fs, ["C:/nope/GameData"])).toBeNull();
    expect(await probeGameData(fs, [])).toBeNull();
  });
});
