import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callTool } from "../src/tools";
import { RECIPE_OPS } from "../src/ops/recipe";

const here = dirname(fileURLToPath(import.meta.url));
const mcpRoot = join(here, "..");
const fixtureProject = join(mcpRoot, "testdata", "minimal-valid.embeemap.json");
const gd = join(mcpRoot, "testdata", "gamedata", "fixtures");
const dir = mkdtempSync(join(tmpdir(), "embee-gamedata-"));
const cli = join(dir, "cli.mjs");

beforeAll(() => {
  buildSync({
    entryPoints: [join(mcpRoot, "src", "cli.ts")],
    outfile: cli, bundle: true, platform: "node", format: "esm", target: "node20",
    logLevel: "silent",
  });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function run(args: string[], status = 0): string {
  const r = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
  expect(r.status, r.error?.message ?? (r.stderr + r.stdout).slice(0, 2000)).toBe(status);
  return r.stdout;
}

function freshProject(name: string): string {
  const path = join(dir, name);
  writeFileSync(path, readFileSync(fixtureProject));
  return path;
}

const json = (text: string) => JSON.parse(text) as Record<string, unknown> & {
  ok: boolean; code?: string; data?: Record<string, unknown>; validation?: { errors: unknown[]; warnings: unknown[] };
};
const CLASS_PATH = "ext_data/mb2/character/_Test_Minimal.mbch";
const TEAM_PATH = "ext_data/mb2/teamconfig/TestTeam.mbtc";

describe("template and enum listings", () => {
  it("exposes 18 templates and 13 enums through CLI and MCP", () => {
    const mcpTemplates = callTool("template_list", {});
    expect(mcpTemplates.ok).toBe(true);
    expect((mcpTemplates.data as { count: number }).count).toBe(18);
    expect((mcpTemplates.data as { templates: { format: string; fieldCount: number; rawTypes?: unknown }[] }).templates
      .find(t => t.format === "mbch")?.fieldCount).toBe(557);
    const cliTemplates = json(run(["--json", "template-list"]));
    expect(cliTemplates).toEqual(mcpTemplates);

    const mcpEnums = callTool("enum_list", {});
    expect((mcpEnums.data as { count: number }).count).toBe(13);
    expect(JSON.stringify(mcpEnums.data)).toContain("MB_ATT_BLASTER");
    expect(json(run(["--json", "enum-list"]))).toEqual(mcpEnums);

    expect(run(["template-list"])).toContain("18 template(s)");
    expect(run(["enum-list"])).toContain("13 enum(s)");
  });

  it("advertises game-data commands in help and completion", () => {
    expect(run(["help", "game-data-set"])).toContain("--field");
    expect(run(["help", "game-data-roster-subclass-move"])).toContain("--from");
    for (const shell of ["bash", "zsh", "powershell"]) {
      const text = run(["completion", "--shell", shell]);
      for (const term of ["game-data-list", "game-data-set", "game-data-roster-subclass-move", "template-list", "--path", "--slot"]) {
        expect(text, `${shell}:${term}`).toContain(term);
      }
    }
  }, 30000);
});

describe("game-data list/read/import/set/diff/remove", () => {
  it("runs the full authored-file lifecycle through the CLI and matches MCP reads", () => {
    const project = freshProject("lifecycle.embeemap.json");
    const classSrc = join(gd, "mbch", "minimal.mbch");
    const classText = readFileSync(classSrc, "utf8");
    const importOut = json(run([
      "--json", "game-data-import", "--project", project, "--path", CLASS_PATH,
      "--in", classSrc, "--in-place",
    ]));
    expect(importOut.ok).toBe(true);
    expect(importOut.data).toMatchObject({
      kind: "game-data-import", gamePath: CLASS_PATH, format: "mbch", encoding: "utf-8",
      bom: false, bytes: 207, diagnostics: [],
    });
    const onDisk = JSON.parse(readFileSync(project, "utf8"));
    expect(Object.keys(onDisk.gameFiles)).toEqual([CLASS_PATH]);
    expect(onDisk.gameFiles[CLASS_PATH]).toMatchObject({
      path: CLASS_PATH, format: "mbch", encoding: "utf-8", bom: false,
      text: classText, originalText: classText, origin: "imported", source: classSrc,
    });

    // Refuse replacing without --force
    const duplicate = json(run([
      "--json", "game-data-import", "--project", project, "--path", CLASS_PATH,
      "--in", classSrc, "--in-place",
    ], 1));
    expect(duplicate).toMatchObject({ ok: false, code: "VALIDATION" });
    expect(String(duplicate.error)).toMatch(/--force/);
    expect(json(run([
      "--json", "game-data-import", "--project", project, "--path", CLASS_PATH,
      "--in", classSrc, "--force", "--in-place",
    ])).ok).toBe(true);

    const listed = json(run(["--json", "game-data-list", "--project", project]));
    expect(listed.data).toMatchObject({ count: 1 });
    expect((listed.data as { files: unknown[] }).files[0]).toMatchObject({
      path: CLASS_PATH, format: "mbch", bytes: 207, origin: "imported",
      entries: 1, entryNames: ["_Test_Minimal"], errors: 0, warnings: 0,
    });
    expect(callTool("game_data_list", { project })).toEqual(listed);

    const read = json(run(["--json", "game-data-read", "--project", project, "--path", CLASS_PATH]));
    expect(read.data).toMatchObject({ path: CLASS_PATH, format: "mbch", text: classText, raw: false });
    expect((read.data as { entries: unknown[] }).entries[0]).toMatchObject({
      index: 0, entryName: "_Test_Minimal", block: null,
    });
    expect(callTool("game_data_read", { project, path: CLASS_PATH })).toEqual(read);
    expect(run(["game-data-read", "--project", project, "--path", CLASS_PATH, "--raw"])).toBe(classText);

    const set = json(run([
      "--json", "game-data-set", "--project", project, "--path", CLASS_PATH,
      "--field", "maxhealth", "--value", "125", "--in-place",
    ]));
    expect(set.ok).toBe(true);
    expect(set.data).toMatchObject({
      kind: "game-data-set", gamePath: CLASS_PATH, field: "maxhealth", value: "125",
      bytes: 207, diagnostics: [],
    });
    const edited = json(run(["--json", "game-data-read", "--project", project, "--path", CLASS_PATH]));
    expect((edited.data as { text: string }).text).toBe(classText.replace("maxhealth 100", "maxhealth 125"));
    expect(JSON.parse(readFileSync(project, "utf8")).gameFiles[CLASS_PATH].originalText).toBe(classText);

    const diff = json(run(["--json", "game-data-diff", "--project", project, "--path", CLASS_PATH]));
    expect(diff.data).toMatchObject({
      kind: "game-data-diff", path: CLASS_PATH, baseline: "originalText",
      identical: false, added: 1, removed: 1,
    });
    expect((diff.data as { unified: string[] }).unified).toContain("- \tmaxhealth 100");
    expect((diff.data as { unified: string[] }).unified).toContain("+ \tmaxhealth 125");
    expect(run(["game-data-diff", "--project", project, "--path", CLASS_PATH]))
      .toContain("+ \tmaxhealth 125");

    const validated = json(run(["--json", "game-data-validate", "--project", project]));
    expect(validated).toMatchObject({
      ok: true, data: { kind: "game-data-validate", fileCount: 1, errors: 0, warnings: 0 },
    });
    expect(callTool("game_data_validate", { project })).toEqual(validated);

    // create a missing field, then delete it
    expect(json(run([
      "--json", "game-data-set", "--project", project, "--path", CLASS_PATH,
      "--field", "forcepool", "--value", "200", "--in-place",
    ])).ok).toBe(true);
    expect(JSON.parse(readFileSync(project, "utf8")).gameFiles[CLASS_PATH].text)
      .toContain("\tforcepool 200\n");
    const deleted = json(run([
      "--json", "game-data-set", "--project", project, "--path", CLASS_PATH,
      "--field", "forcepool", "--delete", "--in-place",
    ]));
    expect(deleted.data).toMatchObject({ value: null, deleted: 1 });

    const removed = json(run([
      "--json", "game-data-remove", "--project", project, "--path", CLASS_PATH, "--in-place",
    ]));
    expect(removed.data).toMatchObject({ kind: "game-data-remove", gamePath: CLASS_PATH, removed: true });
    expect(json(run(["--json", "game-data-list", "--project", project])).data).toMatchObject({ count: 0 });
    expect(json(run(["--json", "game-data-validate", "--project", project])).data)
      .toMatchObject({ fileCount: 0, errors: 0, warnings: 0 });
  }, 60000);

  it("supports MCP writes, copies-first out, and rejects unknown fields", () => {
    const project = freshProject("mcp.embeemap.json");
    const out = join(dir, "mcp-out.embeemap.json");
    const classSrc = join(gd, "mbch", "minimal.mbch");
    const imported = callTool("game_data_import", {
      project, path: CLASS_PATH, input: classSrc, out,
    });
    expect(imported.ok).toBe(true);
    // Source project stays untouched; the copy is written.
    expect(JSON.parse(readFileSync(project, "utf8")).gameFiles).toBeUndefined();
    expect(existsSync(out)).toBe(true);

    const bad = callTool("game_data_set", {
      project: out, path: CLASS_PATH, field: "NotAField", value: "1", inPlace: true,
    });
    expect(bad).toMatchObject({ ok: false, code: "USAGE" });
    expect(String(bad.error)).toMatch(/unknown field/);

    const blockOut = join(dir, "block-out.embeemap.json");
    const dupSrc = join(gd, "mbch", "duplicate-keys.mbch");
    const dupPath = "ext_data/mb2/character/_Test_Duplicates.mbch";
    expect(callTool("game_data_import", {
      project, path: dupPath, input: dupSrc, out,
    }).ok).toBe(true);
    expect(callTool("game_data_set", {
      project: out, path: dupPath, block: "WeaponInfo0", field: "NewWorldModel",
      value: "models/weapons/new.glm", out: blockOut,
    }).ok).toBe(true);
    const blockText = JSON.parse(readFileSync(blockOut, "utf8")).gameFiles[dupPath].text as string;
    expect(blockText).toContain('NewWorldModel "models/weapons/new.glm"');
    expect(blockText).toContain('NewWorldModel "models/weapons2/blaster/blaster_w.glm"');
    // out is copies-first: the previous file keeps the old text.
    expect(JSON.parse(readFileSync(out, "utf8")).gameFiles[dupPath].text).not.toContain("models/weapons/new.glm");
  }, 30000);

  it("reports fixture diagnostics and validates block-entry files", () => {
    const project = freshProject("diagnostics.embeemap.json");
    const warnPath = "ext_data/mb2/character/_Test_NonCanonical.mbch";
    const warnSrc = join(gd, "mbch", "noncanonical-crlf-bom.mbch");
    const warnImport = callTool("game_data_import", {
      project, path: warnPath, input: warnSrc, inPlace: true,
    });
    expect(warnImport.ok).toBe(true);
    expect((warnImport.data as { diagnostics: { code: string }[] }).diagnostics.map(d => d.code)).toEqual(["FD008"]);
    const warnValidate = callTool("game_data_validate", { project, path: warnPath });
    expect(warnValidate).toMatchObject({ ok: true, data: { fileCount: 1, errors: 0, warnings: 1 } });
    expect(warnValidate.validation?.warnings[0]).toMatchObject({ code: "FD008" });

    const badPath = "ext_data/mb2/character/_Test_UnclosedBlock.mbch";
    const badSrc = join(gd, "mbch", "unclosed-block.mbch");
    expect(callTool("game_data_import", {
      project, path: badPath, input: badSrc, inPlace: true,
    }).ok).toBe(true);
    const badValidate = json(run(["--json", "game-data-validate", "--project", project, "--path", badPath], 1));
    expect(badValidate.ok).toBe(false);
    expect((badValidate.data as { diagnostics: { code: string }[] }).diagnostics.map(d => d.code)).toEqual(["FA001"]);

    const npcPath = "ext_data/npcs/TestDummy.npc";
    const npcSrc = join(gd, "npc", "minimal.npc");
    expect(callTool("game_data_import", {
      project, path: npcPath, input: npcSrc, inPlace: true,
    }).ok).toBe(true);
    expect(json(run([
      "--json", "game-data-set", "--project", project, "--path", npcPath,
      "--entry", "TestDummy", "--field", "health", "--value", "150", "--in-place",
    ])).ok).toBe(true);
    expect((json(run(["--json", "game-data-read", "--project", project, "--path", npcPath])).data as { text: string }).text)
      .toContain("\thealth\t\t150\n");
    expect(json(run([
      "--json", "game-data-set", "--project", project, "--path", npcPath,
      "--entry", "2", "--field", "health", "--value", "1", "--in-place",
    ], 2))).toMatchObject({ ok: false, code: "USAGE" });
  }, 60000);
});

describe("roster operations", () => {
  it("lists and mutates classes/subclasses through the CLI", () => {
    const project = freshProject("roster.embeemap.json");
    const teamSrc = join(gd, "mbtc", "minimal.mbtc");
    expect(callTool("game_data_import", {
      project, path: TEAM_PATH, input: teamSrc, inPlace: true,
    }).ok).toBe(true);

    const initial = json(run(["--json", "game-data-roster-list", "--project", project, "--path", TEAM_PATH]));
    expect((initial.data as { classes: unknown[] }).classes).toHaveLength(2);
    expect(callTool("game_data_roster_list", { project, path: TEAM_PATH })).toEqual(initial);
    expect(run(["game-data-roster-list", "--project", project, "--path", TEAM_PATH]))
      .toContain("class1 Test_Class_A");

    expect(json(run([
      "--json", "game-data-roster-class-add", "--project", project, "--path", TEAM_PATH,
      "--class", "Test_Class_C", "--in-place",
    ])).ok).toBe(true);
    expect(json(run([
      "--json", "game-data-roster-class-set", "--project", project, "--path", TEAM_PATH,
      "--slot", "3", "--class", "Test_Class_D", "--in-place",
    ])).ok).toBe(true);
    expect(json(run([
      "--json", "game-data-roster-subclass-add", "--project", project, "--path", TEAM_PATH,
      "--slot", "2", "--class", "Test_Sub_B", "--in-place",
    ])).ok).toBe(true);
    expect(json(run([
      "--json", "game-data-roster-subclass-move", "--project", project, "--path", TEAM_PATH,
      "--from", "1", "--key", "Subclass1", "--to", "2", "--in-place",
    ])).ok).toBe(true);
    expect(json(run([
      "--json", "game-data-roster-subclass-set", "--project", project, "--path", TEAM_PATH,
      "--slot", "2", "--key", "Subclass1", "--class", "Test_Sub_B2", "--in-place",
    ])).ok).toBe(true);

    let roster = json(run(["--json", "game-data-roster-list", "--project", project, "--path", TEAM_PATH]));
    let classes = (roster.data as { classes: { slot: number; className: string; subclasses: { key: string; className: string }[] }[] }).classes;
    expect(classes.map(c => [c.slot, c.className])).toEqual([[1, "Test_Class_A"], [2, "Test_Class_B"], [3, "Test_Class_D"]]);
    expect(classes[0].subclasses).toEqual([]);
    expect(classes[1].subclasses.map(s => [s.key, s.className])).toEqual([
      ["Subclass1", "Test_Sub_B2"], ["Subclass2", "Test_Sub_A1"],
    ]);

    expect(json(run([
      "--json", "game-data-roster-subclass-remove", "--project", project, "--path", TEAM_PATH,
      "--slot", "2", "--key", "Subclass1", "--in-place",
    ])).ok).toBe(true);
    expect(json(run([
      "--json", "game-data-roster-class-remove", "--project", project, "--path", TEAM_PATH,
      "--slot", "3", "--in-place",
    ])).ok).toBe(true);
    roster = json(run(["--json", "game-data-roster-list", "--project", project, "--path", TEAM_PATH]));
    const classesAfter = (roster.data as { classes: { slot: number; subclasses: unknown[] }[] }).classes;
    expect(classesAfter.map(c => c.slot)).toEqual([1, 2]);
    expect(classesAfter[1].subclasses).toHaveLength(1);

    expect(json(run([
      "--json", "game-data-roster-class-remove", "--project", project, "--path", TEAM_PATH,
      "--slot", "99", "--in-place",
    ], 1))).toMatchObject({ ok: false, code: "VALIDATION" });
  }, 60000);
});

describe("recipes", () => {
  it("runs game-data and roster steps in one recipe with one write", () => {
    for (const op of [
      "game-data-import", "game-data-set", "game-data-remove",
      "game-data-roster-class-add", "game-data-roster-subclass-move",
    ]) expect(RECIPE_OPS).toContain(op);

    const project = freshProject("recipe-source.embeemap.json");
    const out = join(dir, "recipe-out.embeemap.json");
    const classSrc = join(gd, "mbch", "minimal.mbch");
    const teamSrc = join(gd, "mbtc", "minimal.mbtc");
    const steps = [
      { op: "game-data-import", args: { path: CLASS_PATH, input: classSrc } },
      { op: "game-data-import", args: { path: TEAM_PATH, input: teamSrc } },
      { op: "game-data-set", args: { path: CLASS_PATH, field: "maxhealth", value: "130" } },
      { op: "game-data-set", args: { path: CLASS_PATH, field: "forcepool", value: "200" } },
      { op: "game-data-roster-subclass-set", args: { path: TEAM_PATH, classSlot: 1, key: "Subclass1", className: "Sub_New" } },
      { op: "game-data-roster-class-set", args: { path: TEAM_PATH, slot: 1, className: "_Test_Minimal" } },
      { op: "game-data-roster-subclass-move", args: { path: TEAM_PATH, from: 1, key: "Subclass1", to: 2 } },
    ];
    const result = callTool("run_recipe", { project, out, steps });
    expect(result.ok, result.error ?? undefined).toBe(true);
    expect(result.data).toMatchObject({ kind: "run_recipe", applied: steps.length });
    const saved = JSON.parse(readFileSync(out, "utf8"));
    expect(saved.gameFiles[CLASS_PATH].text).toContain("\tmaxhealth 130\n");
    expect(saved.gameFiles[CLASS_PATH].text).toContain("\tforcepool 200\n");
    expect(saved.gameFiles[CLASS_PATH].originalText).toContain("maxhealth 100");
    expect(saved.gameFiles[TEAM_PATH].text).toContain("Subclass1 Sub_New");
    expect(saved.gameFiles[TEAM_PATH].text).toContain("class1 _Test_Minimal");
    // original project untouched
    expect(JSON.parse(readFileSync(project, "utf8")).gameFiles).toBeUndefined();

    // Recipe CLI path
    const recipeFile = join(dir, "recipe.json");
    writeFileSync(recipeFile, JSON.stringify({ version: 1, steps }));
    const cliOut = join(dir, "recipe-cli-out.embeemap.json");
    expect(json(run(["run", "--project", project, "--recipe", recipeFile, "--out", cliOut, "--json"])).ok).toBe(true);
    expect(JSON.parse(readFileSync(cliOut, "utf8")).gameFiles[CLASS_PATH].text).toContain("\tmaxhealth 130\n");

    // Failing step stops before writing
    const failedOut = join(dir, "recipe-failed.embeemap.json");
    const failed = callTool("run_recipe", {
      project, out: failedOut,
      steps: [
        { op: "game-data-import", args: { path: CLASS_PATH, input: classSrc } },
        { op: "game-data-set", args: { path: CLASS_PATH, field: "NotAField", value: "1" } },
      ],
    });
    expect(failed).toMatchObject({ ok: false, code: "USAGE" });
    expect(String(failed.error)).toMatch(/step 2/);
    expect(existsSync(failedOut)).toBe(false);
  }, 60000);
});
