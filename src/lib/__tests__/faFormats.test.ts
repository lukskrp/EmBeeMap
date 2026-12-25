import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decodeFaBytes } from "../fa/encoding";
import { isBlockToken } from "../fa/token";
import { GameFile } from "../gameData/gameFile";
import {
  findDynamicFieldInstances, findFieldDescriptor, formatCoverage, getBlockScalarValues,
  getFieldBlocks, getScalarValue, getScalarValues, listEntries, setBlockScalarValue,
  setScalarValue, setScalarValues, templateForFile,
} from "../gameData/format";
import { BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import { FIELD_TYPES, resolveTemplate } from "../gameData/template";
import { extensionOf, RECOGNIZED_TEXT_EXTENSIONS } from "../gameData/profile";

interface ManifestFixture {
  path: string;
  format: string;
  expect: { parse: string; blocks: string[]; entryName?: string };
}
const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("MANIFEST.json", root), "utf8")) as {
  fixtures: ManifestFixture[];
};

function loadFixture(path: string): GameFile {
  const bytes = new Uint8Array(readFileSync(new URL(path, root)));
  const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(path)) ?? null;
  return new GameFile({
    virtualPath: path.replace(/^fixtures\//, ""),
    source: { kind: "loose", path: path },
    bytes,
    template,
  });
}

function textFile(virtualPath: string, text: string): GameFile {
  const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(virtualPath)) ?? null;
  return new GameFile({
    virtualPath,
    source: { kind: "loose", path: virtualPath },
    bytes: new TextEncoder().encode(text),
    template,
  });
}

describe("format projection across all 18 templates", () => {
  it("projects every fixture to entries and round-trips bytes", () => {
    expect(manifest.fixtures).toHaveLength(26);
    for (const fixture of manifest.fixtures) {
      const file = loadFixture(fixture.path);
      const template = templateForFile(file);
      expect(template, fixture.path).not.toBeNull();
      expect(template!.format, fixture.path).toBe(fixture.format);
      expect(file.toBytes(), fixture.path).toEqual(new Uint8Array(readFileSync(new URL(fixture.path, root))));
      const entries = listEntries(file);
      expect(entries.length, fixture.path).toBeGreaterThan(0);
      if (template!.entryType === "file") {
        expect(entries, fixture.path).toHaveLength(1);
        expect(entries[0].index).toBe(0);
        expect(entries[0].header === null || entries[0].header.key.toLowerCase() === (template!.header.block ?? "classinfo").toLowerCase()).toBe(true);
      } else {
        const topBlocks = file.document.tokens.filter(isBlockToken) as { key: string }[];
        expect(entries.map(e => e.block!.key), fixture.path).toEqual(topBlocks.map(b => b.key));
      }
      for (const entry of entries) {
        expect(entry.scope.length, fixture.path).toBeGreaterThanOrEqual(0);
        expect(file.toBytes(), fixture.path).toEqual(new Uint8Array(readFileSync(new URL(fixture.path, root))));
      }
    }
  });

  it("documents every format in the coverage matrix", () => {
    const rows = formatCoverage();
    expect(rows).toHaveLength(18);
    expect(rows.map(r => r.format)).toEqual([
      "cfg", "dat", "efx", "ent", "itm", "jkb", "mbch", "mbtc", "npc",
      "sab", "scl", "shader", "siege", "team", "txt", "veh", "vwp", "wpn",
    ]);
    expect(rows.filter(r => r.rawOnly).map(r => r.format)).toEqual(["cfg", "dat", "efx", "ent", "txt"]);
    for (const row of rows) {
      expect(row.extensions).toEqual([`.${row.format}`]);
      expect(row.source.length).toBeGreaterThan(0);
      if (row.rawOnly) expect(row.fields).toBe(0);
      else expect(row.fields).toBeGreaterThan(0);
    }
    expect(RECOGNIZED_TEXT_EXTENSIONS).toHaveLength(18);
  });
});

describe("template field type coverage", () => {
  it("binds every FIELD_TYPES kind and keeps raw text synchronized", () => {
    const fields = [
      { field: "name", type: "string" },
      { field: "text", type: "string" },
      { field: "count", type: "int" },
      { field: "ratio", type: "float" },
      { field: "enabled", type: "bool" },
      { field: "one", type: "enum", enumRef: "classes" },
      { field: "many", type: "enumFlags", enumRef: "weapons", multi: true },
      { field: "levels", type: "enumLevels", enumRef: "force_powers", maxLevel: 3, multi: true },
      { field: "mask", type: "bitmask" },
      { field: "vec", type: "vector3" },
      { field: "multi", type: "multilineString" },
      { field: "model", type: "modelRef", refKind: "model" },
      { field: "skin", type: "skinRef", refKind: "skin" },
      { field: "shader", type: "shaderRef", refKind: "shader" },
      { field: "sound", type: "soundRef", refKind: "sound" },
      { field: "effect", type: "effectRef", refKind: "effect" },
      { field: "ref", type: "fileRef", refKind: "file" },
      { field: "single", type: "block", blockName: "ChildOne", fields: [{ field: "inner", type: "string" }] },
      { field: "list", type: "blockList", blockName: "ChildList", fields: [{ field: "inner", type: "string" }] },
      { field: "roster", type: "classList", blockName: "Classes", fields: [{ field: "class1", type: "fileRef" }] },
      { field: "rawBlocks", type: "rawBlockList", blockName: "RawBlocks", fields: [{ field: "inner", type: "string" }] },
      { field: "stages", type: "anonymousBlocks", fields: [{ field: "inner", type: "string" }] },
    ];
    expect([...new Set(fields.map(f => f.type))].sort()).toEqual([...FIELD_TYPES].sort());
    const resolved = resolveTemplate({
      format: "demo", source: "test", games: ["mb2"], extensions: [".demo"],
      entryType: "file", entryNameField: "name", header: { block: "Header" }, fields,
    }, BUILTIN_TEMPLATE_REGISTRY.enums);
    expect(resolved.errors).toEqual([]);
    const template = resolved.template!;
    const text = [
      "Header",
      "{",
      "\tname \"Demo\"",
      "\ttext \"hello\"",
      "\tcount 42",
      "\tratio 1.5",
      "\tenabled 1",
      "\tone MB_CLASS_JEDI",
      "\tmany WP_BLASTER|WP_MELEE",
      "\tlevels FP_PUSH,2",
      "\tmask 3",
      "\tvec \"1 2 3\"",
      "\tmulti \"Line 1",
      "Line 2\"",
      "\tmodel \"models/x.glm\"",
      "\tskin \"skin\"",
      "\tshader \"shaders/x\"",
      "\tsound \"sound/x.wav\"",
      "\teffect \"effects/x.efx\"",
      "\tref \"ext_data/x.mbch\"",
      "\t{",
      "\t\tinner stage",
      "\t}",
      "}",
      "ChildOne",
      "{",
      "\tinner one",
      "}",
      "ChildList0",
      "{",
      "\tinner a",
      "}",
      "ChildList1",
      "{",
      "\tinner b",
      "}",
      "Classes",
      "{",
      "\tclass1 TestClass",
      "}",
      "RawBlocks",
      "{",
      "\tanything goes",
      "}",
      "",
    ].join("\n");
    const file = new GameFile({
      virtualPath: "demo/demo.demo",
      source: { kind: "loose", path: "demo/demo.demo" },
      bytes: new TextEncoder().encode(text),
      template,
    });
    const [entry] = listEntries(file);
    expect(entry.entryName).toBe("Demo");
    expect(getScalarValue(file, entry, "text")).toBe("hello");
    expect(getScalarValue(file, entry, "count")).toBe("42");
    expect(getScalarValue(file, entry, "ratio")).toBe("1.5");
    expect(getScalarValue(file, entry, "enabled")).toBe("1");
    expect(getScalarValue(file, entry, "one")).toBe("MB_CLASS_JEDI");
    expect(getScalarValue(file, entry, "many")).toBe("WP_BLASTER|WP_MELEE");
    expect(getScalarValue(file, entry, "levels")).toBe("FP_PUSH,2");
    expect(getScalarValue(file, entry, "mask")).toBe("3");
    expect(getScalarValue(file, entry, "vec")).toBe("1 2 3");
    expect(getScalarValue(file, entry, "multi")).toBe("Line 1\nLine 2");
    expect(getScalarValue(file, entry, "model")).toBe("models/x.glm");
    expect(getScalarValue(file, entry, "ref")).toBe("ext_data/x.mbch");
    expect(getFieldBlocks(file, entry, "single")).toHaveLength(1);
    expect(getFieldBlocks(file, entry, "list")).toHaveLength(2);
    expect(getFieldBlocks(file, entry, "roster")).toHaveLength(1);
    expect(getBlockScalarValues(getFieldBlocks(file, entry, "roster")[0], "class1")).toEqual(["TestClass"]);
    expect(getFieldBlocks(file, entry, "rawBlocks")).toHaveLength(1);
    const stages = getFieldBlocks(file, entry, "stages");
    expect(stages).toHaveLength(1);
    expect(getBlockScalarValues(stages[0], "inner")).toEqual(["stage"]);

    expect(setScalarValue(file, entry, "vec", "4 5 6")).toBe(true);
    expect(setScalarValue(file, entry, "multi", "Updated\nmulti", { quoted: true })).toBe(true);
    expect(getScalarValue(file, entry, "vec")).toBe("4 5 6");
    expect(getScalarValue(file, entry, "multi")).toBe("Updated\nmulti");
    expect(file.text).toBe(text
      .replace("vec \"1 2 3\"", "vec \"4 5 6\"")
      .replace("multi \"Line 1\nLine 2\"", "multi \"Updated\nmulti\""));
  });
});

describe("MB2 .mbch typed access", () => {
  it("reads, edits and creates scalars while preserving untouched bytes", () => {
    const file = loadFixture("fixtures/mbch/minimal.mbch");
    const original = file.originalText;
    const [entry] = listEntries(file);
    expect(entry.entryName).toBe("_Test_Minimal");
    expect(entry.header?.key).toBe("ClassInfo");
    expect(getScalarValue(file, entry, "name")).toBe("_Test_Minimal");
    expect(getScalarValue(file, entry, "mbclass")).toBe("MB_CLASS_SOLDIER");
    expect(getScalarValue(file, entry, "maxhealth")).toBe("100");
    expect(getScalarValue(file, entry, "forcepowers")).toBe("FP_PUSH,1");

    expect(setScalarValue(file, entry, "maxhealth", "125")).toBe(true);
    expect(file.text).toBe(original.replace("maxhealth 100", "maxhealth 125"));
    expect(getScalarValue(file, entry, "maxhealth")).toBe("125");
    expect(file.hasPendingEdits).toBe(true);

    expect(setScalarValue(file, entry, "forcepool", "200")).toBe(true);
    expect(file.text).toBe(original.replace("maxhealth 100", "maxhealth 125")
      .replace("}\n", "\tforcepool 200\n}\n"));
    expect(getScalarValue(file, entry, "forcepool")).toBe("200");

    const beforeUnknown = file.text;
    expect(setScalarValue(file, entry, "customHint", "new")).toBe(false);
    expect(file.text).toBe(beforeUnknown);
  });

  it("keeps top-level description editable through header fallback", () => {
    const original = [
      "ClassInfo",
      "{",
      "\tname \"_OutsideDesc\"",
      "\tmaxhealth 100",
      "}",
      "description \"Outside text\"",
      "",
    ].join("\r\n");
    const file = textFile("ext_data/mb2/character/_OutsideDesc.mbch", original);
    const [entry] = listEntries(file);
    expect(entry.entryName).toBe("_OutsideDesc");
    expect(getScalarValue(file, entry, "description")).toBe("Outside text");
    expect(setScalarValue(file, entry, "description", "New text")).toBe(true);
    expect(file.text).toBe(original.replace("Outside text", "New text"));
    expect(getScalarValue(file, entry, "description")).toBe("New text");
    expect(file.document.tokens.some(isBlockToken)).toBe(true);
  });

  it("binds dynamic weapon flags and top-level WeaponInfo/ForceInfo blocks", () => {
    const text = [
      "ClassInfo",
      "{",
      "\tname \"_Flags\"",
      "\tWP_BlasterFlags \"HELD_HEAL|HELD_POWER\"",
      "}",
      "WeaponInfo0",
      "{",
      "\tWeaponToReplace WP_BLASTER",
      "\tNewWorldModel \"models/weapons/test.glm\"",
      "}",
      "ForceInfo0",
      "{",
      "\tForceToReplace FP_PUSH",
      "\tIcon \"gfx/force/icon\"",
      "}",
      "",
    ].join("\n");
    const file = textFile("ext_data/mb2/character/_Flags.mbch", text);
    const [entry] = listEntries(file);
    const dynamic = findFieldDescriptor(entry.template, "WP_BlasterFlags");
    expect(dynamic).toMatchObject({ dynamic: true, template: { type: "enumFlags", enumRef: "weapon_flags" } });
    expect(findDynamicFieldInstances(file, entry).map(f => f.field)).toEqual(["WP_BlasterFlags"]);
    expect(getScalarValue(file, entry, "WP_BlasterFlags")).toBe("HELD_HEAL|HELD_POWER");
    expect(setScalarValue(file, entry, "WP_BlasterFlags", "HELD_HEAL")).toBe(true);
    expect(file.text).toBe(text.replace("HELD_HEAL|HELD_POWER", "HELD_HEAL"));

    const weapons = getFieldBlocks(file, entry, "weaponinfo");
    expect(weapons).toHaveLength(1);
    expect(weapons[0].key).toBe("WeaponInfo0");
    expect(getBlockScalarValues(weapons[0], "WeaponToReplace")).toEqual(["WP_BLASTER"]);
    expect(setBlockScalarValue(weapons[0], "NewWorldModel", "models/weapons/new.glm")).toBe(true);
    expect(file.text).toContain("\tNewWorldModel \"models/weapons/new.glm\"\n");
    const forces = getFieldBlocks(file, entry, "forceinfo");
    expect(forces).toHaveLength(1);
    expect(getBlockScalarValues(forces[0], "Icon")).toEqual(["gfx/force/icon"]);
  });

  it("synchronizes form edits with raw edits and reverts to original bytes", () => {
    const file = loadFixture("fixtures/mbch/minimal.mbch");
    const original = file.text;
    expect(setScalarValue(file, listEntries(file)[0], "maxhealth", "777")).toBe(true);
    expect(file.text).toContain("maxhealth 777");
    file.replaceText(file.text.replace("maxhealth 777", "maxhealth 888"));
    const [entry] = listEntries(file);
    expect(getScalarValue(file, entry, "maxhealth")).toBe("888");
    expect(setScalarValue(file, entry, "maxarmor", "75")).toBe(true);
    expect(file.text).toContain("maxarmor 75");
    expect(file.text).not.toBe(original);
    expect(decodeFaBytes(file.toBytes()).text).toBe(file.text);
    file.revert();
    expect(file.text).toBe(original);
    expect(file.hasPendingEdits).toBe(false);
  });
});

describe("MB2 .mbtc typed access", () => {
  it("reads team fields and class/subclass blocks", () => {
    const file = loadFixture("fixtures/mbtc/minimal.mbtc");
    const original = file.text;
    const [entry] = listEntries(file);
    expect(entry.entryName).toBe("Test Team");
    expect(getScalarValue(file, entry, "timeperiod")).toBe("0");
    expect(getScalarValue(file, entry, "EUAllowed")).toBe("0");
    expect(getScalarValue(file, entry, "FriendlyShader")).toBe("gfx/2d/teamicons/test_team");
    const classes = getFieldBlocks(file, entry, "classes");
    expect(classes).toHaveLength(1);
    expect(classes[0].key).toBe("Classes");
    expect(getBlockScalarValues(classes[0], "class1")).toEqual(["Test_Class_A"]);
    expect(getBlockScalarValues(classes[0], "class2")).toEqual(["Test_Class_B"]);
    const subclasses = getFieldBlocks(file, entry, "subclassesforclass");
    expect(subclasses).toHaveLength(1);
    expect(getBlockScalarValues(subclasses[0], "Subclass1")).toEqual(["Test_Sub_A1"]);

    expect(setScalarValue(file, entry, "name", "Renamed Team")).toBe(true);
    expect(setScalarValue(file, entry, "EUAllowed", "1")).toBe(true);
    expect(file.text).toBe(original.replace("Test Team", "Renamed Team").replace("EUAllowed 0", "EUAllowed 1"));
  });
});

describe("block-entry formats", () => {
  it("supports repeated scalar synchronization in .npc", () => {
    const file = loadFixture("fixtures/npc/minimal.npc");
    const original = file.text;
    const [entry] = listEntries(file);
    expect(entry.block?.key).toBe("TestDummy");
    expect(entry.entryName).toBe("TestDummy");
    expect(getScalarValue(file, entry, "playerModel")).toBe("test_dummy");
    expect(getScalarValues(file, entry, "weapon")).toEqual(["WP_MELEE"]);
    expect(getScalarValue(file, entry, "health")).toBe("100");

    expect(setScalarValues(file, entry, "weapon", ["WP_MELEE", "WP_BLASTER"])).toBe(true);
    expect(getScalarValues(file, entry, "weapon")).toEqual(["WP_MELEE", "WP_BLASTER"]);
    expect(file.text).toBe(original.replace("\tenemyTeam\tTEAM_ENEMY\n",
      "\tenemyTeam\tTEAM_ENEMY\n\tweapon WP_BLASTER\n"));
    expect(setScalarValues(file, entry, "weapon", ["WP_BRYAR_PISTOL"])).toBe(true);
    expect(getScalarValues(file, entry, "weapon")).toEqual(["WP_BRYAR_PISTOL"]);
    expect(file.text).not.toContain("WP_BLASTER");
    file.revert();
    expect(file.text).toBe(original);
  });

  it("binds anonymous shader stages and creates a shader field in the block", () => {
    const file = loadFixture("fixtures/shader/minimal.shader");
    const original = file.text;
    const [entry] = listEntries(file);
    expect(entry.entryName).toBe("textures/test/minimal");
    const stages = getFieldBlocks(file, entry, "stages");
    expect(stages).toHaveLength(2);
    expect(stages.every(stage => stage.key === "")).toBe(true);
    expect(getBlockScalarValues(stages[0], "map")).toEqual(["$lightmap"]);
    expect(getBlockScalarValues(stages[1], "map")).toEqual(["textures/test/minimal.tga"]);
    expect(getBlockScalarValues(stages[1], "blendFunc")).toEqual(["GL_SRC_ALPHA GL_ONE_MINUS_SRC_ALPHA"]);

    expect(setScalarValue(file, entry, "qer_editorimage", "textures/test/minimal")).toBe(true);
    expect(file.text).toBe(original.replace(/\t\}\n\}\n$/, "\t}\n\tqer_editorimage textures/test/minimal\n}\n"));
    expect(getScalarValue(file, entry, "qer_editorimage")).toBe("textures/test/minimal");
  });

  it("projects block entries for sab, veh, vwp and block lists for siege", () => {
    expect(listEntries(loadFixture("fixtures/sab/minimal.sab"))[0].entryName).toBe("TestSaber");
    expect(listEntries(loadFixture("fixtures/veh/minimal.veh"))[0].entryName).toBe("TestVehicle");
    expect(listEntries(loadFixture("fixtures/veh/minimal.vwp"))[0].entryName).toBe("TestVehicleWeapon");

    const siege = loadFixture("fixtures/siege/fa-mode.siege");
    const [entry] = listEntries(siege);
    expect(entry.entryName).toBe("FA Mode Fixture");
    expect(getScalarValue(siege, entry, "MBModeOverride")).toBe("2");
    expect(getScalarValue(siege, entry, "MBModesAllowed")).toBe("0 2");
    const teamBlocks = getFieldBlocks(siege, entry, "teamblocks");
    expect(teamBlocks.map(b => b.key)).toEqual(["Republic", "Separatists"]);
    expect(getBlockScalarValues(teamBlocks[0], "UseTeam")).toEqual(["TestTeamA"]);
    expect(getBlockScalarValues(teamBlocks[1], "UseTeam")).toEqual(["TestTeamB"]);
  });
});

describe("JA Siege and raw-only formats", () => {
  it("binds JA .scl and .team files", () => {
    const scl = loadFixture("fixtures/ja/minimal.scl");
    const [sclEntry] = listEntries(scl);
    expect(sclEntry.entryName).toBe("test_scl");
    expect(getScalarValue(scl, sclEntry, "uishader")).toBe("gfx/mp/siege/icon_test");
    expect(setScalarValue(scl, sclEntry, "maxhealth", "120")).toBe(true);
    expect(getScalarValue(scl, sclEntry, "maxhealth")).toBe("120");

    const team = loadFixture("fixtures/ja/minimal.team");
    const [teamEntry] = listEntries(team);
    expect(teamEntry.entryName).toBe("Test JA Team");
    const classes = getFieldBlocks(team, teamEntry, "classes");
    expect(classes).toHaveLength(1);
    expect(getBlockScalarValues(classes[0], "class1")).toEqual(["test_scl"]);
  });

  it("raw-only formats round-trip and refuse typed writes", () => {
    for (const path of [
      "fixtures/raw/minimal.cfg", "fixtures/raw/minimal.txt",
      "fixtures/dat/minimal.dat", "fixtures/efx/minimal.efx", "fixtures/ent/minimal.ent",
    ]) {
      const file = loadFixture(path);
      const originalBytes = new Uint8Array(readFileSync(new URL(path, root)));
      const [entry] = listEntries(file);
      expect(entry.template.rawOnly, path).toBe(true);
      expect(findFieldDescriptor(entry.template, "anything"), path).toBeNull();
      expect(getScalarValue(file, entry, "anything"), path).toBeUndefined();
      expect(setScalarValue(file, entry, "anything", "x"), path).toBe(false);
      expect(file.toBytes(), path).toEqual(originalBytes);
    }
  });
});
