import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GameFile } from "../gameData/gameFile";
import { listEntries } from "../gameData/format";
import { BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import { extensionOf } from "../gameData/profile";
import {
  addTeamClass, addTeamSubclass, maxTeamClasses, moveTeamSubclass, readTeamRoster,
  removeTeamClass, removeTeamSubclass, updateTeamClass, updateTeamSubclass,
} from "../gameData/classRoster";
import { summarizeGameEntry } from "../gameData/entrySummary";

const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
function load(path: string): GameFile {
  const bytes = new Uint8Array(readFileSync(new URL(path, root)));
  return new GameFile({
    virtualPath: path.replace(/^fixtures\//, ""),
    source: { kind: "loose", path },
    bytes,
    template: BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(path)) ?? null,
  });
}

describe("class roster operations", () => {
  it("reads existing classes and subclasses", () => {
    const file = load("fixtures/mbtc/minimal.mbtc");
    const roster = readTeamRoster(file, listEntries(file)[0]);
    expect(roster.map(c => [c.key, c.className])).toEqual([
      ["class1", "Test_Class_A"], ["class2", "Test_Class_B"],
    ]);
    expect(roster[0].subclasses.map(s => [s.key, s.className])).toEqual([["Subclass1", "Test_Sub_A1"]]);
    expect(roster[1].subclasses).toEqual([]);
    expect(maxTeamClasses("mbtc")).toBe(6);
    expect(maxTeamClasses("team")).toBe(16);
  });

  it("adds, updates and removes a class without rewriting other tokens", () => {
    const file = load("fixtures/mbtc/minimal.mbtc");
    const entry = listEntries(file)[0];
    const original = file.text;
    expect(addTeamClass(file, entry, "Test_Class_C")).toBe(true);
    expect(readTeamRoster(file, entry).map(c => c.className)).toEqual([
      "Test_Class_A", "Test_Class_B", "Test_Class_C",
    ]);
    expect(file.text).toBe(original.replace("    class2 Test_Class_B\n", "    class2 Test_Class_B\n    class3 Test_Class_C\n"));
    expect(updateTeamClass(file, entry, 3, "Test_Class_D")).toBe(true);
    expect(readTeamRoster(file, entry)[2].className).toBe("Test_Class_D");
    expect(removeTeamClass(file, entry, 3)).toBe(true);
    expect(file.text).toBe(original);
  });

  it("caps class slots at 6 for .mbtc", () => {
    const file = load("fixtures/mbtc/minimal.mbtc");
    const entry = listEntries(file)[0];
    for (let i = 0; i < 4; i++) expect(addTeamClass(file, entry, `C${i}`)).toBe(true);
    expect(readTeamRoster(file, entry)).toHaveLength(6);
    expect(addTeamClass(file, entry, "TooMany")).toBe(false);
  });

  it("adds, renames, moves and removes subclasses", () => {
    const file = load("fixtures/mbtc/minimal.mbtc");
    const entry = listEntries(file)[0];
    expect(addTeamSubclass(file, entry, 2, "Test_Sub_B1")).toBe(true);
    let roster = readTeamRoster(file, entry);
    expect(roster[1].subclasses.map(s => [s.key, s.className])).toEqual([["Subclass1", "Test_Sub_B1"]]);
    expect(updateTeamSubclass(file, entry, 2, "Subclass1", "Test_Sub_B2")).toBe(true);
    expect(readTeamRoster(file, entry)[1].subclasses[0].className).toBe("Test_Sub_B2");

    expect(moveTeamSubclass(file, entry, 1, "Subclass1", 2)).toBe(true);
    roster = readTeamRoster(file, entry);
    expect(roster[0].subclasses).toEqual([]);
    expect(roster[1].subclasses.map(s => s.className)).toEqual(["Test_Sub_B2", "Test_Sub_A1"]);

    expect(removeTeamSubclass(file, entry, 2, "Subclass1")).toBe(true);
    roster = readTeamRoster(file, entry);
    expect(roster[1].subclasses.map(s => s.className)).toEqual(["Test_Sub_A1"]);
  });
});

describe("entry summaries", () => {
  it("summarizes MBCH metrics", () => {
    const file = load("fixtures/mbch/minimal.mbch");
    const summary = summarizeGameEntry(file, listEntries(file)[0]);
    expect(summary).toMatchObject({
      name: "_Test_Minimal", format: "mbch", className: "MB_CLASS_SOLDIER",
      health: "100", armor: "50", weaponsCount: 1, powerEstimate: 58, bytes: 207,
    });
  });

  it("summarizes block-entry and team files", () => {
    const npc = load("fixtures/npc/minimal.npc");
    expect(summarizeGameEntry(npc, listEntries(npc)[0])).toMatchObject({
      name: "TestDummy", format: "npc", model: "test_dummy", health: "100", weaponsCount: 1,
    });
    const mbtc = load("fixtures/mbtc/minimal.mbtc");
    const summary = summarizeGameEntry(mbtc, listEntries(mbtc)[0]);
    expect(summary).toMatchObject({ name: "Test Team", format: "mbtc", weaponsCount: 0 });
    expect(summary.powerEstimate).toBeUndefined();
  });
});
