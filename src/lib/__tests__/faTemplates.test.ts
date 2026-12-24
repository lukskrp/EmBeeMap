import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildEnumRegistry, EnumRegistry, levenshtein } from "../gameData/enums";
import { resolveTemplate } from "../gameData/template";
import { buildTemplateRegistry, BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import { parseFa } from "../fa/parser";
import { RECOGNIZED_TEXT_EXTENSIONS } from "../gameData/profile";
import { decodeFaBytes } from "../fa/encoding";
import { isBlockToken } from "../fa/token";

interface ManifestFixture {
  path: string;
  format: string;
  bytes: number;
  expect: { parse: string; blocks: string[]; entryName?: string };
}
const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("MANIFEST.json", root), "utf8")) as {
  fixtures: ManifestFixture[];
};

function expectErrors(result: { errors: string[] }, pattern: RegExp) {
  expect(result.errors.join("\n")).toMatch(pattern);
}

describe("built-in template registry", () => {
  it("loads all 18 formats with no errors", () => {
    expect(BUILTIN_TEMPLATE_REGISTRY.errors).toEqual([]);
    expect(BUILTIN_TEMPLATE_REGISTRY.templates).toHaveLength(18);
    const formats = BUILTIN_TEMPLATE_REGISTRY.templates.map(t => t.format).sort();
    expect(formats).toEqual([
      "cfg", "dat", "efx", "ent", "itm", "jkb", "mbch", "mbtc", "npc",
      "sab", "scl", "shader", "siege", "team", "txt", "veh", "vwp", "wpn",
    ]);
    for (const template of BUILTIN_TEMPLATE_REGISTRY.templates) {
      expect(template.source.length).toBeGreaterThan(0);
      expect(template.games.length).toBeGreaterThan(0);
      expect(template.extensions.length).toBeGreaterThan(0);
    }
  });

  it("resolves MB2 class and team templates with expanded numbered fields", () => {
    const mbch = BUILTIN_TEMPLATE_REGISTRY.get("mbch")!;
    expect(mbch.entryType).toBe("file");
    expect(mbch.entryNameField).toBe("name");
    expect(mbch.header).toEqual({ block: "ClassInfo" });
    expect(mbch.fieldMap.get("name")?.required).toBe(true);
    expect(mbch.fieldMap.get("mbclass")?.enumRef).toBe("classes");
    expect(mbch.fieldMap.get("weapons")).toMatchObject({ type: "enumFlags", enumRef: "weapons", multi: true });
    expect(mbch.fieldMap.get("forcepowers")).toMatchObject({ type: "enumLevels", maxLevel: 3 });
    expect(mbch.fieldMap.get("attributes")).toMatchObject({ type: "enumLevels", maxLevel: 5 });
    expect(mbch.fieldMap.get("model_1")).toBeDefined();
    expect(mbch.fieldMap.get("model_20")).toBeDefined();
    expect(mbch.fieldMap.get("c_att_skill_0")).toBeDefined();
    expect(mbch.fieldMap.get("c_att_skill_44")).toBeDefined();
    expect(mbch.fieldMap.get("c_att_skill_45")).toBeUndefined();
    expect(mbch.fieldMap.get("model_1")?.expandedFrom).toBe("model_{i}");
    expect(mbch.fieldMap.get("model_1")?.slot).toBe(1);
    expect(mbch.fieldMap.get("weaponinfo")?.type).toBe("blockList");
    expect(mbch.fieldMap.get("weaponinfo")?.fields?.some(f => f.field === "NewWorldModel")).toBe(true);
    expect(mbch.fieldMap.get("forceinfo")?.fields?.some(f => f.field === "ForceToReplace")).toBe(true);
    expect(mbch.dynamicFields[0].pattern).toBe("^(WP|AB)_[A-Za-z0-9_]+Flags$");

    const mbtc = BUILTIN_TEMPLATE_REGISTRY.get("mbtc")!;
    expect(mbtc.header.topLevel).toBe(true);
    expect(mbtc.fieldMap.get("classes")?.type).toBe("classList");
    const classFields = mbtc.fieldMap.get("classes")!.fields!;
    expect(classFields.map(f => f.field)).toEqual(["class1", "class2", "class3", "class4", "class5", "class6"]);
    const subclassFields = mbtc.fieldMap.get("subclassesforclass")!.fields!;
    expect(subclassFields).toHaveLength(41);
    expect(subclassFields[0].field).toBe("Subclass1");
    expect(subclassFields[40].field).toBe("Subclass41");
  });

  it("maps every recognized text extension to a template", () => {
    expect(RECOGNIZED_TEXT_EXTENSIONS).toHaveLength(18);
    for (const ext of RECOGNIZED_TEXT_EXTENSIONS) {
      expect(BUILTIN_TEMPLATE_REGISTRY.getByExtension(ext), ext).toBeDefined();
    }
  });

  it("maps every fixture extension to a matching template and preserves its top-level blocks", () => {
    for (const fixture of manifest.fixtures) {
      const ext = "." + fixture.path.split(".").pop();
      const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(ext);
      expect(template, fixture.path).toBeDefined();
      expect(template!.format, fixture.path).toBe(fixture.format);
      const text = decodeFaBytes(new Uint8Array(readFileSync(new URL(fixture.path, root)))).text;
      const { tokens } = parseFa(text);
      const topBlocks = tokens.filter(isBlockToken).map(t => t.key);
      for (const block of fixture.expect.blocks) expect(topBlocks, fixture.path).toContain(block);
    }
  });
});

describe("enum registry", () => {
  it("loads source-cited MB2/JA enum values", () => {
    const enums = BUILTIN_TEMPLATE_REGISTRY.enums;
    expect(enums.ids().length).toBe(13);
    for (const id of enums.ids()) {
      const data = enums.getEnum(id)!;
      expect(data.source).toMatch(/Moviebattles-III-main/);
      expect(data.values.length).toBeGreaterThan(0);
    }
    expect(enums.hasValue("classes", "MB_CLASS_JEDI")).toBe(true);
    expect(enums.hasValue("attributes", "mb_att_blaster")).toBe(true);
    expect(enums.hasValue("force_powers", "FP_PUSH")).toBe(true);
    expect(enums.hasValue("weapons", "WP_BLASTER")).toBe(true);
    expect(enums.hasValue("holdables", "HI_SEEKER")).toBe(true);
    expect(enums.hasValue("powerups", "PW_SPEED")).toBe(true);
    expect(enums.hasValue("class_flags", "CFL_HASQ3")).toBe(true);
    expect(enums.hasValue("class_specials", "EAS_HI_RECHARGE")).toBe(true);
    expect(enums.hasValue("resources", "RESOURCE_FORCE")).toBe(true);
    expect(enums.hasValue("weapon_flags", "HELD_HEAL")).toBe(true);
    expect(enums.hasValue("time_periods", "512")).toBe(true);
    expect(enums.hasValue("saber_colors", "SABER_RED")).toBe(true);
    expect(enums.hasValue("saber_styles", "SS_SINGLE")).toBe(true);
    expect(enums.getLabel("classes", "mb_class_jedi")).toBe("Jedi");
    expect(enums.suggest("attributes", "MB_ATT_BLASTE")).toBe("MB_ATT_BLASTER");
  });

  it("rejects malformed enum entries while keeping valid ones", () => {
    const result = buildEnumRegistry([
      { id: "good", source: "game source", values: [{ value: "A" }, { value: "B", label: "Bee" }] },
      { id: "bad", source: "", values: [{ value: "A" }, { value: "a" }] },
      { id: "nonvalues", source: "s", values: "nope" },
    ]);
    expect(result.registry.ids()).toEqual(["good"]);
    expect(result.errors.map(e => e.id)).toEqual(["bad", "nonvalues"]);
    expect(result.errors[0].errors.join(" ")).toMatch(/source/);
    expect(result.errors[0].errors.join(" ")).toMatch(/duplicate value/);
    expect(levenshtein("kitten", "sitting")).toBe(3);
  });
});

describe("template validation and repeats", () => {
  const base = {
    format: "demo", source: "Moviebattles-III-main/test",
    games: ["mb2"], extensions: [".demo"], entryType: "file",
    header: { topLevel: true }, fields: [],
  };

  it("reports malformed templates without affecting valid ones", () => {
    const good = { ...base, format: "good" };
    const badType = { ...base, format: "badType", fields: [{ field: "x", type: "banana" }] };
    const badEnum = { ...base, format: "badEnum", fields: [{ field: "x", type: "enum", enumRef: "missing" }] };
    const badRepeat = { ...base, format: "badRepeat", fields: [{ field: "x", type: "int", repeat: { from: 1, to: 3 } }] };
    const badSource = { ...base, format: "badSource", source: "" };
    const registry = buildTemplateRegistry([good, badType, badEnum, badRepeat, badSource]);
    expect(registry.templates.map(t => t.format)).toEqual(["good"]);
    expect(registry.errors.map(e => e.id).sort()).toEqual(["badEnum", "badRepeat", "badSource", "badType"]);
  });

  it("expands repeated fields and rejects duplicate concrete names", () => {
    const ok = resolveTemplate({
      ...base,
      fields: [
        { field: "slot_{i}", label: "Slot {i}", type: "int", repeat: { from: 1, to: 3 } },
        { field: "block{i}", type: "block", repeat: { from: 1, to: 2 }, fields: [
          { field: "child{i}", type: "string" },
        ] },
      ],
    });
    expect(ok.errors).toEqual([]);
    expect(ok.template!.fields.map(f => f.field)).toEqual([
      "slot_1", "slot_2", "slot_3", "block1", "block2",
    ]);
    expect(ok.template!.fieldMap.get("block2")!.fields![0].field).toBe("child2");
    expect(ok.template!.fieldMap.get("slot_2")).toMatchObject({ label: "Slot 2", slot: 2, expandedFrom: "slot_{i}" });

    const duplicate = resolveTemplate({
      ...base,
      fields: [
        { field: "slot_{i}", type: "int", repeat: { from: 1, to: 2 } },
        { field: "SLOT_2", type: "int" },
      ],
    });
    expectErrors(duplicate, /duplicate field name "SLOT_2"/);
    expect(duplicate.template).toBeNull();
  });

  it("validates enum references and top-level metadata", () => {
    const enums = new EnumRegistry([{ id: "colors", source: "test", values: [{ value: "red", label: "Red" }] }]);
    expectErrors(resolveTemplate({ ...base, source: undefined }, enums), /source/);
    expectErrors(resolveTemplate({ ...base, extensions: ["demo"] }, enums), /invalid extension/);
    expectErrors(resolveTemplate({ ...base, fields: [{ field: "c", type: "enum", enumRef: "nope" }] }, enums), /not a loaded enum/);
    expect(resolveTemplate({ ...base, fields: [{ field: "c", type: "enum", enumRef: "colors" }] }, enums).template).not.toBeNull();
    expectErrors(resolveTemplate({ ...base, unknownTop: true }, enums), /unknown option "unknownTop"/);
  });
});
