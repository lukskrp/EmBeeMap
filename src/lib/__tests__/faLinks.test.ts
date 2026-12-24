import { readFileSync } from "node:fs";
import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import {
  buildDependencyGraph, buildPackReadiness, validateDependencyGraph,
} from "../gameData/links";
import { GameAssetIndex } from "../gameData/gameAssetIndex";
import { GameFile } from "../gameData/gameFile";
import { BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import { extensionOf } from "../gameData/profile";

function file(virtualPath: string, text: string, source?: { pk3: string }): GameFile {
  return new GameFile({
    virtualPath,
    source: source
      ? { kind: "pk3", root: "F:/GameData", pk3: source.pk3, entry: virtualPath }
      : { kind: "loose", root: "F:/GameData", path: virtualPath },
    bytes: new TextEncoder().encode(text),
  });
}

function makeIndex(paths: string[]): GameAssetIndex {
  const index = new GameAssetIndex();
  for (const p of paths) index.addPath(p, "test-asset-root");
  index.add("shader", "textures/test/minimal", "shaders/test.shader", "test-asset-root");
  return index;
}

const siege = file("maps/test_map.siege", [
  "Teams", "{", "    team1 Republic", "    team2 Separatists", "}",
  "Republic", "{", "    UseTeam \"TestTeamA\"", "}",
  "Separatists", "{", "    UseTeam \"TestTeamB\"", "}", "",
].join("\n"));
const teamA = file("ext_data/mb2/teamconfig/TestTeamA.mbtc", [
  "name \"Republic Roster\"",
  "Classes", "{", "    class1 TestClassA", "    class2 TestClassB", "}",
  "SubclassesForClass1", "{", "    Subclass1 TestClassC", "}", "",
].join("\n"));
const teamB = file("ext_data/mb2/teamconfig/TestTeamB.mbtc", [
  "name \"Separatist Roster\"",
  "Classes", "{", "    class1 TestClassD", "}", "",
].join("\n"));
const classA = file("ext_data/mb2/character/TestClassA.mbch", [
  "ClassInfo", "{", "\tname \"Alpha Class\"",
  "\tmodel \"models/players/test/model.glm\"",
  "\tskin \"models/players/test/skin.skin\"",
  "\tuishader \"models/players/test/icon.jpg\"",
  "\tuioverlay \"textures/test/minimal\"",
  "\tbargeSoundOverride \"sound/test.wav\"",
  "}",
  "WeaponInfo0", "{",
  "\tNewWorldModel \"models/players/test/weapon.glm\"",
  "\tMuzzleEffect \"effects/test.efx\"",
  "\tFlashSound0 \"sound/test.wav\"",
  "\tIcon \"models/players/test/icon.jpg\"",
  "}", "",
].join("\n"));
const classB = file("ext_data/mb2/character/TestClassB.mbch", "ClassInfo\n{\n\tname \"Beta Class\"\n}\n");
const classC = file("ext_data/mb2/character/TestClassC.mbch", "ClassInfo\n{\n\tname \"Gamma Class\"\n}\n");
const classD = file("ext_data/mb2/character/TestClassD.mbch", "ClassInfo\n{\n\tname \"Delta Class\"\n}\n");
const assets = makeIndex([
  "models/players/test/model.glm",
  "models/players/test/weapon.glm",
  "models/players/test/skin.skin",
  "models/players/test/icon.jpg",
  "sound/test.wav",
  "effects/test.efx",
  "shaders/test.shader",
]);
const files = [siege, teamA, teamB, classA, classB, classC, classD];

describe("dependency graph", () => {
  it("builds map -> team -> class -> asset edges", () => {
    const graph = buildDependencyGraph(files, { assetIndex: assets });
    expect(graph.infos.map(i => i.kind)).toEqual([
      "map", "team", "team", "class", "class", "class", "class",
    ]);
    expect(graph.dependenciesOf(siege).map(e => [e.targetKind, e.targetName])).toEqual([
      ["team", "TestTeamA"], ["team", "TestTeamB"],
    ]);
    expect(graph.dependenciesOf(teamA).map(e => [e.targetKind, e.targetName])).toEqual([
      ["class", "TestClassA"], ["class", "TestClassB"], ["class", "TestClassC"],
    ]);
    const classAEdges = graph.dependenciesOf(classA);
    expect(classAEdges).toHaveLength(9);
    expect(classAEdges.every(e => e.resolved && e.status === "resolved")).toBe(true);
    expect(new Set(classAEdges.map(e => e.targetKind))).toEqual(new Set([
      "model", "skin", "icon", "shader", "sound", "effect",
    ]));
    expect(graph.edgesForTarget("class", "TestClassA")).toHaveLength(1);
  });

  it("navigates forward and backward including aliases", () => {
    const graph = buildDependencyGraph(files, { assetIndex: assets });
    expect(graph.teamsForClass(classA)).toEqual(["TestTeamA"]);
    expect(graph.teamsForClass("Alpha Class")).toEqual(["TestTeamA"]);
    expect(graph.classesForTeam(teamA)).toEqual(["TestClassA", "TestClassB", "TestClassC"]);
    expect(graph.classesForTeam("Republic Roster")).toEqual(["TestClassA", "TestClassB", "TestClassC"]);
    expect(graph.usedByMaps(classA)).toEqual(["test_map"]);
    expect(graph.usedByMaps("Alpha Class")).toEqual(["test_map"]);
    expect(graph.usedByMaps(teamA)).toEqual(["test_map"]);
    expect(graph.usedByMaps("Republic Roster")).toEqual(["test_map"]);
    expect(graph.usedByMaps(siege)).toEqual(["test_map"]);
    expect(graph.usedByMaps(classD)).toEqual(["test_map"]);
    expect(graph.dependentsOf(classA).map(e => e.fromFile)).toEqual([
      "ext_data/mb2/teamconfig/TestTeamA.mbtc",
    ]);
  });

  it("walks the real Example_PK3 map -> team -> class chain when EMBEE_FA_CORPUS is set", () => {
    const corpus = process.env.EMBEE_FA_CORPUS;
    if (!corpus) return;
    const archive = unzipSync(new Uint8Array(readFileSync(corpus)));
    const files: GameFile[] = [];
    const index = new GameAssetIndex();
    for (const [name, bytes] of Object.entries(archive)) {
      if (name.endsWith("/")) continue;
      const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(name)) ?? null;
      index.addPath(name, corpus);
      if (!template) continue;
      const f = new GameFile({
        virtualPath: name,
        source: { kind: "pk3", root: corpus, pk3: corpus, entry: name },
        bytes, template,
      });
      index.addDocument(f);
      files.push(f);
    }
    const graph = buildDependencyGraph(files, { assetIndex: index });
    expect(graph.edges.length).toBeGreaterThan(100);
    expect(graph.usedByMaps("ext_data/mb2/teamconfig/log_cis.mbtc")).toEqual(["by_tcw_grievous"]);
    expect(graph.usedByMaps("ext_data/mb2/character/log_comdroid.mbch")).toEqual(["by_tcw_grievous"]);
    expect(graph.teamsForClass("ext_data/mb2/character/log_comdroid.mbch")).toEqual(["log_cis"]);
    expect(graph.classesForTeam("ext_data/mb2/teamconfig/log_reb.mbtc")).toContain("log_clone");
    expect(graph.usedByMaps("ext_data/mb2/teamconfig/cwbf_clone.mbtc")).toEqual(["by_tcw_swgeek"]);
  });

  it("links JA .siege -> .team -> .scl", () => {
    const jaSiege = file("maps/ja_map.siege", "Teams\n{\n\tteam1 Rebels\n\tteam2 Imperials\n}\nRebels\n{\n\tUseTeam \"JATeam\"\n}\nImperials\n{\n\tUseTeam \"JATeam2\"\n}\n");
    const jaTeam = file("ext_data/siege/teams/JATeam.team", "name \"JA Team\"\nClasses\n{\n\tclass1 TestScl\n}\n");
    const jaScl = file("ext_data/siege/classes/TestScl.scl", "ClassInfo\n{\n\tname \"TestScl\"\n}\n");
    const graph = buildDependencyGraph([jaSiege, jaTeam, jaScl]);
    expect(graph.usedByMaps(jaScl)).toEqual(["ja_map"]);
    expect(graph.classesForTeam(jaTeam)).toEqual(["TestScl"]);
    expect(validateDependencyGraph(graph, { mode: "pack" }).map(d => d.code))
      .toEqual(["FG005"]); // JATeam2 is not loaded
  });
});

describe("missing references and pack readiness", () => {
  const brokenTeam = file("ext_data/mb2/teamconfig/TeamX.mbtc", "name \"Team X\"\nClasses\n{\n\tclass1 MissingClass\n}\n");
  const map = file("maps/broken_map.siege", "Teams\n{\n\tteam1 A\n\tteam2 B\n}\nA\n{\n\tUseTeam \"TeamX\"\n}\nB\n{\n\tUseTeam \"TeamX\"\n}\n");

  it("reports missing class references and blocks packing", () => {
    const graph = buildDependencyGraph([map, brokenTeam]);
    const validate = validateDependencyGraph(graph);
    expect(validate.map(d => [d.code, d.severity])).toEqual([["FG005", "warning"]]);
    expect(validate[0].message).toMatch(/MissingClass/);
    const pack = validateDependencyGraph(graph, { mode: "pack" });
    expect(pack.map(d => [d.code, d.severity])).toEqual([["FG008", "error"]]);
    const readiness = buildPackReadiness(graph);
    expect(readiness.ready).toBe(false);
    expect(readiness.missingClasses).toEqual(["MissingClass"]);
    expect(readiness.blockers.map(d => d.code)).toEqual(["FG008"]);
    expect(readiness.blockers[0].message).toMatch(/missing from the pack and the game install/);
  });

  it("allows explicit waivers and classes provided by the game install", () => {
    const graph = buildDependencyGraph([map, brokenTeam]);
    const waived = buildPackReadiness(graph, { waived: ["class:MissingClass"] });
    expect(waived.ready).toBe(true);
    expect(waived.waived).toEqual(["class:missingclass"]);
    expect(waived.missingClasses).toEqual([]);

    const gameClassIndex = makeIndex(["ext_data/mb2/character/MissingClass.mbch"]);
    const fromGameGraph = buildDependencyGraph([map, brokenTeam], { assetIndex: gameClassIndex });
    const fromGame = buildPackReadiness(fromGameGraph);
    expect(fromGame.ready).toBe(true);
    expect(fromGame.fromGameInstall).toEqual(["class:missingclass"]);
  });

  it("blocks unresolved team references from a map", () => {
    const lonelyMap = file("maps/lonely.siege", "Teams\n{\n\tteam1 A\n\tteam2 B\n}\nA\n{\n\tUseTeam \"NoSuchTeam\"\n}\nB\n{\n\tUseTeam \"NoSuchTeam\"\n}\n");
    const graph = buildDependencyGraph([lonelyMap]);
    const readiness = buildPackReadiness(graph);
    expect(readiness.ready).toBe(false);
    expect(readiness.missingTeams).toEqual(["NoSuchTeam"]);
    expect(readiness.blockers.map(d => d.code)).toEqual(["FG005", "FG005"]);
    expect(validateDependencyGraph(graph)[0].severity).toBe("warning");
  });

  it("reports missing assets only when that asset kind was indexed", () => {
    const cls = file("ext_data/mb2/character/AssetClass.mbch", "ClassInfo\n{\n\tname \"AssetClass\"\n\tmodel \"models/players/missing/missing.glm\"\n}\n");
    const withIndex = buildDependencyGraph([cls], { assetIndex: makeIndex(["models/players/other/other.glm"]) });
    expect(withIndex.edges[0]).toMatchObject({ targetKind: "model", status: "missing", resolved: false });
    expect(validateDependencyGraph(withIndex).map(d => d.code)).toEqual(["FG005"]);
    const readiness = buildPackReadiness(withIndex);
    expect(readiness.ready).toBe(true);
    expect(readiness.warnings.map(d => d.code)).toEqual(["FG005"]);

    const noIndex = buildDependencyGraph([cls], { assetIndex: new GameAssetIndex() });
    expect(noIndex.edges[0]).toMatchObject({ targetKind: "model", status: "unverified" });
    expect(validateDependencyGraph(noIndex)).toEqual([]);
  });
});

describe("shadowing and case-folded collisions", () => {
  it("flags shadowed target copies with FG006", () => {
    const team = file("ext_data/mb2/teamconfig/Team.mbtc", "name \"Team\"\nClasses\n{\n\tclass1 ShadowClass\n}\n");
    const low = file("ext_data/mb2/character/ShadowClass.mbch", "ClassInfo\n{\n\tname \"ShadowClass\"\n}\n", { pk3: "mb2_low.pk3" });
    const high = file("ext_data/mb2/character/ShadowClass.mbch", "ClassInfo\n{\n\tname \"ShadowClass\"\n}\n", { pk3: "dl_high.pk3" });
    const graph = buildDependencyGraph([team, low, high]);
    const classEdge = graph.edges.find(e => e.targetKind === "class")!;
    expect(classEdge.shadowed).toBe(true);
    expect(graph.duplicates.groups).toHaveLength(1);
    expect(graph.duplicates.groups[0].winner.container).toBe("dl_high.pk3");
    const diagnostics = validateDependencyGraph(graph);
    expect(diagnostics.map(d => d.code)).toEqual(["FG006"]);
    expect(buildPackReadiness(graph).warnings.map(d => d.code)).toEqual(["FG006"]);
  });

  it("flags targets whose paths differ only by case", () => {
    const team = file("ext_data/mb2/teamconfig/Team.mbtc", "name \"Team\"\nClasses\n{\n\tclass1 Casing\n}\n");
    const upper = file("ext_data/mb2/character/Casing.mbch", "ClassInfo\n{\n\tname \"Casing\"\n}\n", { pk3: "a.pk3" });
    const lower = file("ext_data/mb2/character/casing.mbch", "ClassInfo\n{\n\tname \"Casing\"\n}\n", { pk3: "b.pk3" });
    const graph = buildDependencyGraph([team, upper, lower]);
    const classEdge = graph.edges.find(e => e.targetKind === "class")!;
    expect(classEdge.caseCollision).toBe(true);
    expect(validateDependencyGraph(graph).some(d => d.code === "FG006" && /differ only by case/.test(d.message))).toBe(true);
  });
});
