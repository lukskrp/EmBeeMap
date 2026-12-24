import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createKeyValueToken } from "../fa/token";
import type { GameDataDiagnostic } from "../gameData/diagnostics";
import { formatDiagnostic, sortDiagnostics, summarizeDiagnostics } from "../gameData/diagnostics";
import { GameFile } from "../gameData/gameFile";
import { BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import { resolveTemplate } from "../gameData/template";
import { validateGameFile, validateGameFiles } from "../gameData/validation";
import { extensionOf } from "../gameData/profile";

interface ManifestFixture {
  path: string;
  format: string;
  expect: { diagnostics: string[] };
}
const root = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("MANIFEST.json", root), "utf8")) as {
  fixtures: ManifestFixture[];
};

function fixture(path: string): GameFile {
  const bytes = new Uint8Array(readFileSync(new URL(path, root)));
  return new GameFile({
    virtualPath: path.replace(/^fixtures\//, ""),
    source: { kind: "loose", path },
    bytes,
    template: BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(path)) ?? null,
  });
}

function mbch(text: string, path = "ext_data/mb2/character/_Test.mbch"): GameFile {
  const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(".mbch")!;
  return new GameFile({
    virtualPath: path,
    source: { kind: "loose", path },
    bytes: new TextEncoder().encode(text),
    template,
  });
}

function fileAs(virtualPath: string, text: string, template: ReturnType<typeof resolveTemplate>["template"]): GameFile {
  return new GameFile({
    virtualPath,
    source: { kind: "loose", path: virtualPath },
    bytes: new TextEncoder().encode(text),
    template,
  });
}

const codes = (diagnostics: GameDataDiagnostic[]) => diagnostics.map(d => d.code);

describe("validation against fixture manifest", () => {
  it("emits exactly the manifest's expected diagnostics for every fixture", () => {
    for (const f of manifest.fixtures) {
      const diagnostics = validateGameFile(fixture(f.path));
      expect(codes(diagnostics), f.path).toEqual(f.expect.diagnostics);
    }
  });

  it("concatenates and sorts multi-file validation results", () => {
    const a = fixture("fixtures/mbch/duplicate-keys.mbch");
    const b = fixture("fixtures/mbch/noncanonical-crlf-bom.mbch");
    const all = validateGameFiles([a, b]);
    expect(codes(all)).toEqual(["FD009", "FD010", "FD008"]);
    expect(all.map(d => d.file)).toEqual([
      "mbch/duplicate-keys.mbch", "mbch/duplicate-keys.mbch", "mbch/noncanonical-crlf-bom.mbch",
    ]);
  });
});

describe("field type validation", () => {
  const template = resolveTemplate({
    format: "demo", source: "test", games: ["mb2"], extensions: [".demo"],
    entryType: "file", entryNameField: "name", header: { block: "Header" },
    fields: [
      { field: "name", type: "string", required: true },
      { field: "i", type: "int", min: 1, max: 5 },
      { field: "f", type: "float", min: 0, max: 1 },
      { field: "b", type: "bool" },
      { field: "e", type: "enum", enumRef: "classes" },
      { field: "ef", type: "enumFlags", enumRef: "weapons", multi: true },
      { field: "el", type: "enumLevels", enumRef: "force_powers", maxLevel: 3, multi: true },
      { field: "bm", type: "bitmask" },
      { field: "v", type: "vector3" },
      { field: "s", type: "string" },
    ],
  }).template!;

  it("reports FD001-FD012 for each invalid scalar type", () => {
    const file = fileAs("demo/bad.demo", [
      "Header",
      "{",
      "\tname \"Bad\"",
      "\ti 9",
      "\tf not-a-float",
      "\tb maybe",
      "\te MB_CLASS_NOPE",
      "\tef WP_NOPE",
      "\tel FP_NOPE,1",
      "\tbm not-a-mask",
      "\tv \"1 2\"",
      "\ts bad\"quote",
      "}",
      "",
    ].join("\n"), template);
    const diagnostics = validateGameFile(file);
    const found = codes(diagnostics);
    expect(found).toContain("FD001");
    expect(found).toContain("FD002");
    expect(found).toContain("FD003");
    expect(found).toContain("FD004");
    expect(found.filter(c => c === "FD005").length).toBe(2);
    expect(found).toContain("FD006");
    expect(found).toContain("FD007");
    expect(found).toContain("FD012");
    expect(diagnostics.find(d => d.code === "FD004")?.message).toMatch(/MB_CLASS_NOPE/);
    expect(diagnostics.find(d => d.code === "FD001")?.message).toMatch(/above maximum 5/);
  });

  it("reports enum level range violations as FD005", () => {
    const file = fileAs("demo/levels.demo", [
      "Header", "{", "\tname \"Levels\"", "\tel FP_PUSH,9", "}", "",
    ].join("\n"), template);
    const diags = validateGameFile(file);
    expect(codes(diags)).toEqual(["FD005"]);
    expect(diags[0].message).toMatch(/outside 1\.\.3/);
  });

  it("reports required values (FD011) and missing-value keys at scope end (FA004)", () => {
    const missing = fileAs("demo/missing.demo", "Header\n{\n\ti 2\n}\n", template);
    expect(validateGameFile(missing).filter(d => d.code === "FD011").map(d => d.key))
      .toEqual(["name"]);
    const dangling = fileAs("demo/dangling.demo",
      "Header\n{\n\tname \"X\"\n\ti\n}\n", template);
    expect(codes(validateGameFile(dangling))).toEqual(["FA004"]);
  });
});

describe("file, block and value limits", () => {
  it("reports FL001 for a class file over 16,384 bytes", () => {
    const file = mbch(`ClassInfo\n{\n\tname "Big"\n}\n//${"x".repeat(17000)}\n`);
    const diags = validateGameFile(file);
    expect(codes(diags)).toContain("FL001");
    expect(diags.find(d => d.code === "FL001")?.message).toMatch(/16384/);
  });

  it("reports FL002 for an oversized WeaponInfo block", () => {
    const file = mbch([
      "ClassInfo", "{", "\tname \"BigWeapon\"", "}",
      "WeaponInfo0", "{",
      `\t//${"x".repeat(4300)}`,
      "\tWeaponToReplace WP_BLASTER", "\tWeaponBasedOff WP_BLASTER",
      "\tNewWorldModel \"a\"", "\tNewViewModel \"a\"", "\tIcon \"a\"",
      "}", "",
    ].join("\n"));
    const diags = validateGameFile(file);
    expect(diags.some(d => d.code === "FL002" && d.block === "WeaponInfo0")).toBe(true);
    expect(codes(diags)).not.toContain("FL001");
  });

  it("reports FL003 for a value over 2,048 bytes", () => {
    const file = mbch(`ClassInfo\n{\n\tname "BigValue"\n\tdescription "${"y".repeat(2100)}"\n}\n`);
    const diags = validateGameFile(file);
    expect(codes(diags)).toContain("FL003");
    expect(diags.find(d => d.code === "FL003")?.key).toBe("description");
  });

  it("warns with FL004 when approaching a file limit", () => {
    const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(".mbtc")!;
    const text = `name "Near"\nClasses\n{\n\tclass1 Test\n}\n//${"x".repeat(3950)}\n`;
    const file = new GameFile({
      virtualPath: "ext_data/mb2/teamconfig/Near.mbtc",
      source: { kind: "loose", path: "Near.mbtc" },
      bytes: new TextEncoder().encode(text),
      template,
    });
    expect(text.length).toBeLessThan(4096);
    expect(text.length).toBeGreaterThan(4096 - 256);
    expect(codes(validateGameFile(file))).toEqual(["FL004"]);
  });

  it("checks required child fields in WeaponInfo and ForceInfo blocks", () => {
    const file = mbch([
      "ClassInfo", "{", "\tname \"BadBlock\"", "}",
      "WeaponInfo0", "{",
      "\tWeaponToReplace WP_BLASTER", "\tWeaponBasedOff WP_BLASTER",
      "}",
      "ForceInfo0", "{", "\tForceToReplace FP_PUSH", "}", "",
    ].join("\n"));
    const diags = validateGameFile(file).filter(d => d.code === "FD011");
    expect(diags.map(d => `${d.block}:${d.key}`).sort()).toEqual([
      "ForceInfo0:Icon", "WeaponInfo0:Icon", "WeaponInfo0:NewViewModel", "WeaponInfo0:NewWorldModel",
    ].sort());
  });

  it("checks required team, subclass and JA class values", () => {
    const mbtcTemplate = BUILTIN_TEMPLATE_REGISTRY.getByExtension(".mbtc")!;
    const emptyTeam = new GameFile({
      virtualPath: "ext_data/mb2/teamconfig/Empty.mbtc",
      source: { kind: "loose", path: "Empty.mbtc" },
      bytes: new TextEncoder().encode("name \"Empty\"\nClasses\n{\n}\n"),
      template: mbtcTemplate,
    });
    expect(codes(validateGameFile(emptyTeam))).toContain("FD011");
    const emptySlot = new GameFile({
      virtualPath: "ext_data/mb2/teamconfig/Slot.mbtc",
      source: { kind: "loose", path: "Slot.mbtc" },
      bytes: new TextEncoder().encode("name \"Slot\"\nClasses\n{\n\tclass1 Foo\n\tclass2 \n}\nSubclassesForClass1\n{\n\tSubclass1 \n}\n"),
      template: mbtcTemplate,
    });
    const slotDiags = validateGameFile(emptySlot).filter(d => d.code === "FD011");
    expect(slotDiags.map(d => d.key)).toEqual(["class2", "Subclass1"]);

    const sclTemplate = BUILTIN_TEMPLATE_REGISTRY.getByExtension(".scl")!;
    const emptyScl = new GameFile({
      virtualPath: "ext_data/siege/classes/Empty.scl",
      source: { kind: "loose", path: "Empty.scl" },
      bytes: new TextEncoder().encode("ClassInfo\n{\n\tname \"Empty\"\n}\n"),
      template: sclTemplate,
    });
    expect(validateGameFile(emptyScl).filter(d => d.code === "FD011").map(d => d.key))
      .toEqual(["uishader", "weapons"]);
  });
});

describe("custom build, specials and resource diagnostics", () => {
  it("reports FG001 for missing custom names/ranks and FG003 for over-budget spend", () => {
    const missing = mbch([
      "ClassInfo", "{", "\tname \"CustomMissing\"", "\tisCustomBuild 1", "\tmbPoints 20",
      "\tc_att_skill_0 MB_ATT_BLASTER", "}", "",
    ].join("\n"));
    expect(codes(validateGameFile(missing)).filter(c => c === "FG001")).toHaveLength(2);

    const over = mbch([
      "ClassInfo", "{", "\tname \"CustomOver\"", "\tisCustomBuild 1", "\tmbPoints 5",
      "\tc_att_skill_0 MB_ATT_BLASTER", "\tc_att_names_0 \"Blaster\"",
      "\tc_att_ranks_0 \"0,4,10\"", "}", "",
    ].join("\n"));
    const diags = validateGameFile(over);
    expect(codes(diags)).toContain("FG003");
    expect(diags.find(d => d.code === "FG003")?.message).toMatch(/14.*5/);
  });

  it("reports FG002 unless the ability has a bound special", () => {
    const base = [
      "ClassInfo", "{", "\tname \"DashClass\"", "\tMBClass MB_CLASS_SOLDIER",
      "\tattributes MB_ATT_DASH,1",
    ];
    const unbound = mbch([...base, "}", ""].join("\n"));
    const unboundDiags = validateGameFile(unbound);
    expect(codes(unboundDiags)).toEqual(["FG002"]);
    expect(unboundDiags[0].message).toMatch(/EAS_HI_DASH/);
    const bound = mbch([...base, "\tspecial1 EAS_HI_DASH", "}", ""].join("\n"));
    expect(validateGameFile(bound)).toEqual([]);
  });

  it("honors MBClass default specials", () => {
    const wookiee = mbch([
      "ClassInfo", "{", "\tname \"Wookiee\"", "\tMBClass MB_CLASS_WOOKIE",
      "\tattributes MB_ATT_WOOKIEE_FURY,1", "}", "",
    ].join("\n"));
    expect(validateGameFile(wookiee)).toEqual([]);
    const override = mbch([
      "ClassInfo", "{", "\tname \"WookieeOverride\"", "\tMBClass MB_CLASS_WOOKIE",
      "\tspecial1 EAS_NONE", "}", "",
    ].join("\n"));
    // special2 still defaults to EAS_HI_BARGE, which binds FURY.
    expect(validateGameFile(override)).toEqual([]);
  });

  it("reports FG004 only for an unknown explicit resource", () => {
    const file = mbch("ClassInfo\n{\n\tname \"Res\"\n\tresource RESOURCE_BANANA\n}\n");
    const diags = validateGameFile(file);
    expect(codes(diags)).toEqual(["FG004"]);
    expect(diags[0].message).toMatch(/RESOURCE_NONE/);
  });

  it("offers FG010 only when description comparison is requested", () => {
    const file = mbch("ClassInfo\n{\n\tname \"Desc\"\n\tdescription \"Custom lore\"\n}\n");
    expect(validateGameFile(file).some(d => d.code === "FG010")).toBe(false);
    expect(codes(validateGameFile(file, { checkDescription: true }))).toEqual(["FG010"]);
  });

  it("summarizes and formats diagnostics deterministically", () => {
    const diags = [
      { code: "FD008", severity: "warning" as const, file: "b", message: "warn" },
      { code: "FD011", severity: "error" as const, file: "a", message: "bad", key: "name" },
    ];
    const sorted = sortDiagnostics(diags);
    expect(sorted.map(d => d.file)).toEqual(["a", "b"]);
    const summary = summarizeDiagnostics(sorted);
    expect(summary).toMatchObject({ errors: 1, warnings: 1, infos: 0, blocking: true });
    expect(summary.byCode).toEqual({ FD011: 1, FD008: 1 });
    expect(formatDiagnostic(sorted[0])).toBe("ERROR FD011 (a / name): bad");
  });
});

describe("token raw round-trip", () => {
  it("keeps token raw text after value edits", () => {
    const token = createKeyValueToken({ key: "name", value: "Old", valueQuoted: true, suffix: "\r\n" });
    expect(token.raw).toBe('name "Old"\r\n');
    token.value = "New";
    expect(token.raw).toBe('name "New"\r\n');
  });
});
