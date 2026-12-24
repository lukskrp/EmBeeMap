import { readFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { encodeFaText } from "../fa/encoding";
import { GameAssetIndex, classifyGameAssetPath } from "../gameData/gameAssetIndex";
import { GameFile } from "../gameData/gameFile";
import {
  buildDuplicateReportForFiles, compareSourcePriority, descriptorsFromGameFiles,
  sortSourcesWinnerFirst,
} from "../gameData/duplicates";
import { MapLink } from "../gameData/mapLink";
import { mergeIntoNewPk3 } from "../gameData/save";
import {
  bytesToBase64, base64ToBytes, normalizeGamePath, validateGamePath, type GameProfileScan,
} from "../gameData/profile";
import { comparePakPriority, isDownloadPak, pathCompare, sortPaksByPriority } from "../gameData/pk3Order";

const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
const readFixture = (path: string) => new Uint8Array(readFileSync(new URL(path, root)));

function textFile(virtualPath: string, text: string, kind: "loose" | "pk3" = "loose",
  container?: string): GameFile {
  return new GameFile({
    virtualPath,
    source: kind === "pk3"
      ? { kind, root: "F:/GameData", pk3: container ?? "base.pk3", entry: virtualPath }
      : { kind, root: "F:/GameData", path: virtualPath },
    bytes: new TextEncoder().encode(text),
  });
}

describe("PK3 ordering", () => {
  it("compares paths case-insensitively with backslashes and colons as slashes", () => {
    expect(pathCompare("Models\\Players\\Test.glm", "models/players/test.glm")).toBe(0);
    expect(pathCompare("textures:a.jpg", "textures/a.jpg")).toBe(0);
    expect(pathCompare("a.pk3", "b.pk3")).toBe(-1);
    expect(pathCompare("b.pk3", "a.pk3")).toBe(1);
  });

  it("sorts dl_ packages last in paksort order, so they win first", () => {
    expect(isDownloadPak("dl_extra.pk3")).toBe(true);
    expect(isDownloadPak("MBII/dl_extra.pk3")).toBe(true);
    expect(isDownloadPak("mb2_core.pk3")).toBe(false);
    expect(comparePakPriority("dl_extra.pk3", "z_base.pk3")).toBeGreaterThan(0);
    expect(comparePakPriority("z_base.pk3", "mb2_core.pk3")).toBeGreaterThan(0);
    expect(sortPaksByPriority(["a.pk3", "z_base.pk3", "mb2_core.pk3", "dl_extra.pk3"]))
      .toEqual(["dl_extra.pk3", "z_base.pk3", "mb2_core.pk3", "a.pk3"]);
  });
});

describe("game virtual paths", () => {
  it("normalizes safe paths and rejects escapes or absolute paths", () => {
    expect(normalizeGamePath("ext_data\\mb2\\character\\Test.mbch")).toBe("ext_data/mb2/character/Test.mbch");
    expect(normalizeGamePath("./maps//test.siege")).toBe("maps/test.siege");
    for (const bad of ["", "/maps/test.siege", "C:/maps/test.siege", "../test.mbch", "maps/../../x", "a:b/c"]) {
      expect(validateGamePath(bad).ok, bad).toBe(false);
    }
    expect(validateGamePath("maps/test.siege")).toEqual({ ok: true, path: "maps/test.siege" });
  });

  it("round-trips base64 bytes", () => {
    const bytes = new Uint8Array([0, 1, 2, 127, 128, 254, 255]);
    expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  });
});

describe("GameFile", () => {
  it("loads fixture bytes with BOM/CRLF, edits one field and reverts exactly", () => {
    const bytes = readFixture("fixtures/mbch/noncanonical-crlf-bom.mbch");
    const file = new GameFile({
      virtualPath: "ext_data/mb2/character/_Test_NonCanonical.mbch",
      source: { kind: "loose", path: "ext_data/mb2/character/_Test_NonCanonical.mbch" },
      bytes,
    });
    expect(file.encoding).toBe("utf-8");
    expect(file.bom).toBe(true);
    expect(file.hasPendingEdits).toBe(false);
    expect(file.toBytes()).toEqual(bytes);
    expect(file.document.getValue("mbclass", "classinfo")).toBe("MB_CLASS_SOLDIER");

    expect(file.setValue("maxhealth", "150", { block: "classinfo" })).toBe(true);
    expect(file.hasPendingEdits).toBe(true);
    const expectedText = file.originalText.replace("maxhealth\t125", "maxhealth\t150");
    expect(file.text).toBe(expectedText);
    expect(file.toBytes()).toEqual(encodeFaText(expectedText, "utf-8", true));
    expect(file.originalBytes).toEqual(bytes);

    file.revert();
    expect(file.hasPendingEdits).toBe(false);
    expect(file.toBytes()).toEqual(bytes);
  });

  it("preserves Windows-1252 encoding and uses the built-in template format", () => {
    const bytes = readFixture("fixtures/raw/minimal.cfg");
    const file = new GameFile({
      virtualPath: "raw/minimal.cfg",
      source: { kind: "loose", path: "raw/minimal.cfg" },
      bytes,
    });
    expect(file.encoding).toBe("windows-1252");
    expect(file.format).toBe("cfg");
    expect(file.toBytes()).toEqual(bytes);
  });

  it("builds from a native GameTextRead response", () => {
    const text = "ClassInfo\n{\n\tname \"FromRead\"\n}\n";
    const bytes = new TextEncoder().encode(text);
    const file = GameFile.fromRead({
      virtualPath: "ext_data/mb2/character/FromRead.mbch",
      source: { kind: "pk3", root: "F:/GameData", pk3: "MBII/test.pk3", entry: "ext_data/mb2/character/FromRead.mbch" },
      read: { path: "ext_data/mb2/character/FromRead.mbch", bytesBase64: bytesToBase64(bytes), sha256: "test", bytes: bytes.length },
    });
    expect(file.id).toBe("pk3:MBII/test.pk3!ext_data/mb2/character/FromRead.mbch");
    expect(file.document.getValue("name", "ClassInfo")).toBe("FromRead");
    expect(file.toBytes()).toEqual(bytes);
  });
});

describe("GameAssetIndex", () => {
  const scan: GameProfileScan = {
    root: "F:/GameData",
    loose: [{ path: "ext_data/mb2/character/Test_Class_B.mbch", bytes: 50 }],
    looseAssets: ["effects/test.efx"],
    archives: [{
      path: "MBII/MBAssets.pk3",
      fileName: "MBAssets.pk3",
      totalEntries: 6,
      entries: [
        { path: "ext_data/mb2/character/Test_Class_A.mbch", bytes: 100 },
        { path: "ext_data/mb2/teamconfig/TestTeam.mbtc", bytes: 100 },
        { path: "maps/test_map.siege", bytes: 100 },
        { path: "shaders/test.shader", bytes: 100 },
      ],
      assets: [
        "models/players/test/model.glm",
        "models/players/test/model_default.skin",
        "sound/weapons/test.wav",
        "models/players/test/icon_default.jpg",
      ],
    }],
    errors: [],
  };

  it("classifies profile scan paths into every asset kind", () => {
    const index = GameAssetIndex.fromProfileScan(scan);
    expect(index.has("class", "Test_Class_A")).toBe(true);
    expect(index.has("class", "test_class_b")).toBe(true);
    expect(index.has("team", "TestTeam")).toBe(true);
    expect(index.has("map", "test_map")).toBe(true);
    expect(index.has("shader", "test")).toBe(true);
    expect(index.has("model", "models/players/test/model.glm")).toBe(true);
    expect(index.has("skin", "models/players/test/model_default.skin")).toBe(true);
    expect(index.has("sound", "sound/weapons/test.wav")).toBe(true);
    expect(index.has("icon", "models/players/test/icon_default.jpg")).toBe(true);
    expect(index.has("effect", "effects/test.efx")).toBe(true);
    expect(classifyGameAssetPath("readme.txt")).toBeNull();
    expect(classifyGameAssetPath("ext_data/mb2/character/A.mbch")).toBe("class");
  });

  it("adds shader and class names from loaded documents", () => {
    const index = new GameAssetIndex();
    const shader = textFile("shaders/test.shader",
      "textures/test/minimal\n{\n\t{\n\t\tmap $lightmap\n\t}\n}\n");
    index.addDocument(shader);
    expect(index.has("shader", "textures/test/minimal")).toBe(true);
    const mbch = textFile("ext_data/mb2/character/_Test_Minimal.mbch",
      "ClassInfo\n{\n\tname \"_Test_Minimal\"\n}\n");
    index.addDocument(mbch);
    expect(index.has("class", "_test_minimal")).toBe(true);
  });
});

describe("duplicates and overrides", () => {
  const path = "ext_data/mb2/character/Test.mbch";
  const files = [
    textFile(path, "ClassInfo\n{\n\tname \"loose0\"\n}\n", "loose"),
    textFile(path, "ClassInfo\n{\n\tname \"loose1\"\n}\n", "loose"),
    textFile(path, "ClassInfo\n{\n\tname \"low\"\n}\n", "pk3", "mb2_low.pk3"),
    textFile(path, "ClassInfo\n{\n\tname \"high\"\n}\n", "pk3", "dl_high.pk3"),
  ];

  it("ranks dl_ pak > normal pak > loose by default, with later loose order winning", () => {
    const report = buildDuplicateReportForFiles(files);
    expect(report.groups).toHaveLength(1);
    const group = report.groups[0];
    expect(group.entries.map(e => e.container ?? `loose:${e.order}`)).toEqual([
      "dl_high.pk3", "mb2_low.pk3", "loose:1", "loose:0",
    ]);
    expect(group.entries[0].container).toBe("dl_high.pk3");
    expect(group.entries[1].container).toBe("mb2_low.pk3");
    expect(group.winner.fileId).toBe(group.entries[0].fileId);
    expect(group.shadowed).toHaveLength(3);
    expect(group.shadowed[0].container).toBe("mb2_low.pk3");
    expect(group.shadowed[1].order).toBeGreaterThan(group.shadowed[2].order!);
  });

  it("lets loose files win when looseBeforePaks is enabled", () => {
    const report = buildDuplicateReportForFiles(files, { looseBeforePaks: true });
    const group = report.groups[0];
    expect(group.winner.kind).toBe("loose");
    expect(group.winner.order).toBe(1);
    expect(group.entries[1].kind).toBe("loose");
    expect(group.shadowed[0].kind).toBe("loose");
    expect(group.entries[2].container).toBe("dl_high.pk3");
  });

  it("detects exact copies across different virtual paths", () => {
    const text = "ClassInfo\n{\n\tname \"Same\"\n}\n";
    const copies = [
      textFile("ext_data/mb2/character/A.mbch", text),
      textFile("ext_data/mb2/character/B.mbch", text),
      textFile("ext_data/mb2/character/C.mbch", text + "// changed\n"),
    ];
    const report = buildDuplicateReportForFiles(copies);
    expect(report.groups).toHaveLength(0);
    expect(report.exactCopies).toHaveLength(1);
    expect(report.exactCopies[0].entries.map(e => e.path)).toEqual([
      "ext_data/mb2/character/A.mbch", "ext_data/mb2/character/B.mbch",
    ]);
  });

  it("exposes direct comparator helpers", () => {
    const descriptors = descriptorsFromGameFiles(files);
    expect(compareSourcePriority(descriptors[3], descriptors[2])).toBeGreaterThan(0);
    expect(sortSourcesWinnerFirst(descriptors).map(d => d.container ?? "loose").slice(0, 2))
      .toEqual(["dl_high.pk3", "mb2_low.pk3"]);
  });
});

describe("new PK3 save helper", () => {
  it("replaces edited entries, adds new ones, and leaves untouched entries and source bytes intact", () => {
    const enc = new TextEncoder();
    const originalA = enc.encode("ClassInfo\n{\n\tname \"Old\"\n}\n");
    const untouched = enc.encode("not really audio");
    const source = zipSync({
      "ext_data/mb2/character/A.mbch": originalA,
      "sound/test.wav": untouched,
    }, { level: 6 });
    const sourceCopy = new Uint8Array(source);
    const editedA = textFile("ext_data/mb2/character/A.mbch",
      "ClassInfo\n{\n\tname \"New\"\n}\n", "pk3", "MBII/source.pk3");
    const added = enc.encode("ClassInfo\n{\n\tname \"Added\"\n}\n");
    const merged = mergeIntoNewPk3(source, {
      [editedA.virtualPath]: editedA.toBytes(),
      "ext_data/mb2/character/Added.mbch": added,
    });
    expect(source).toEqual(sourceCopy);
    const out = unzipSync(merged);
    expect(new TextDecoder().decode(out["ext_data/mb2/character/A.mbch"])).toContain("New");
    expect(out["sound/test.wav"]).toEqual(untouched);
    expect(out["ext_data/mb2/character/Added.mbch"]).toEqual(added);
    expect(Object.keys(out).sort()).toEqual([
      "ext_data/mb2/character/A.mbch",
      "ext_data/mb2/character/Added.mbch",
      "sound/test.wav",
    ]);
  });
});

describe("MapLink", () => {
  const siege = textFile("maps/test_map.siege", [
    "Teams", "{", "    team1 Republic", "    team2 Separatists", "}",
    "Republic", "{", "    UseTeam \"TestTeamA\"", "}",
    "Separatists", "{", "    UseTeam \"TestTeamB\"", "}", "",
  ].join("\n"));
  const teamA = textFile("ext_data/mb2/teamconfig/TestTeamA.mbtc", [
    "name \"Republic Roster\"",
    "Classes", "{", "    class1 TestClassA", "    class2 TestClassB", "}",
    "SubclassesForClass1", "{", "    Subclass1 TestClassC", "}", "",
  ].join("\n"));
  const classA = textFile("ext_data/mb2/character/TestClassA.mbch", "ClassInfo\n{\n\tname \"Alpha Class\"\n}\n");
  const classB = textFile("ext_data/mb2/character/TestClassB.mbch", "ClassInfo\n{\n\tname \"Beta Class\"\n}\n");
  const classC = textFile("ext_data/mb2/character/TestClassC.mbch", "ClassInfo\n{\n\tname \"Gamma Class\"\n}\n");
  const files = [siege, teamA, classA, classB, classC];

  it("traces maps to teams to classes and back", () => {
    const links = MapLink.fromFiles(files);
    expect(links.mapsForTeam("TestTeamA")).toEqual(["test_map"]);
    expect(links.mapsForTeam("Republic Roster")).toEqual(["test_map"]);
    expect(links.teamsUsingClass("TestClassA")).toEqual(["TestTeamA"]);
    expect(links.teamsUsingClass("TestClassC")).toEqual(["TestTeamA"]);
    expect(links.mapsForClass("TestClassA")).toEqual(["test_map"]);
    expect(links.mapsForClass("Alpha Class")).toEqual(["test_map"]);
    expect(links.mapsUsingFile(classA)).toEqual(["test_map"]);
    expect(links.mapsUsingFile(classB)).toEqual(["test_map"]);
    expect(links.mapsUsingFile(teamA)).toEqual(["test_map"]);
    expect(links.mapsUsingFile(siege)).toEqual(["test_map"]);
    expect(links.mapsForTeam("TestTeamB")).toEqual(["test_map"]);
  });

  it("ignores files that cannot participate in the chain", () => {
    const links = MapLink.fromFiles([textFile("readme.txt", "hello")]);
    expect(links.mapTeams).toEqual([]);
    expect(links.teamClasses).toEqual([]);
    expect(links.mapsForTeam("whatever")).toEqual([]);
  });
});
