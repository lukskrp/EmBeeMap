import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSampleMap, buildSampleSiege } from "../sample";
import { parseProjectFile, serializeProject } from "../projectFile";
import type { AuthoredGameFile } from "../../types/gameData";
import { GameFile } from "../gameData/gameFile";
import { BUILTIN_TEMPLATE_REGISTRY } from "../gameData/registry";
import {
  authoredToBytes, authoredToGameFile, gameFileToAuthored, gameFilesToAuthored,
  normalizeAuthoredGameFiles,
} from "../gameData/persistence";
import { useProject } from "../../store";
import { summarizeGameFileChange, summarizeGameFileChanges } from "../gameData/save";

function baseProject() {
  return {
    mapDoc: buildSampleMap("p"),
    siege: buildSampleSiege("p"),
    teamConfigs: {},
    icarusScripts: [],
  };
}

function record(path = "ext_data/mb2/character/Foo.mbch",
  text = 'ClassInfo\n{\n\tname "Foo"\n}\n'): AuthoredGameFile {
  return {
    path, format: "mbch", encoding: "utf-8", bom: false, text,
    origin: "authored", source: "test",
  };
}

describe("project file gameFiles persistence", () => {
  it("round-trips authored game files and keeps legacy projects valid", () => {
    const rec = record();
    const text = serializeProject({
      ...baseProject(),
      gameFiles: { [rec.path]: rec },
    });
    expect(text).toContain('"gameFiles"');
    const back = parseProjectFile(text);
    expect(back.gameFiles).toEqual({ [rec.path]: rec });

    const legacy = serializeProject(baseProject());
    const old = parseProjectFile(legacy);
    expect(old.gameFiles).toBeUndefined();
  });

  it("rejects malformed, escaping, mismatched or case-duplicated gameFiles", () => {
    const project = baseProject();
    const wrap = (gameFiles: unknown) => JSON.stringify({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      ...project, gameFiles,
    });

    expect(() => parseProjectFile(wrap({ "ext_data/mb2/character/Foo.mbch": { ...record(), encoding: "latin1" } })))
      .toThrow(/encoding/);
    expect(() => parseProjectFile(wrap({ "ext_data/mb2/character/Foo.mbch": { ...record(), path: "../evil.mbch" } })))
      .toThrow(/invalid path/);
    expect(() => parseProjectFile(wrap({ "ext_data/mb2/character/Foo.mbch": record("ext_data/mb2/character/Bar.mbch") })))
      .toThrow(/does not match/);
    expect(() => parseProjectFile(wrap({ "ext_data/mb2/character/Foo.mbch": { ...record(), bom: "yes" } })))
      .toThrow(/bom/);
    expect(() => parseProjectFile(wrap({ "ext_data/mb2/character/Foo.mbch": { ...record(), origin: "other" } })))
      .toThrow(/origin/);
    expect(() => parseProjectFile(wrap({
      "ext_data/mb2/character/Foo.mbch": record("ext_data/mb2/character/Foo.mbch"),
      "EXT_DATA/MB2/CHARACTER/FOO.MBCH": record("EXT_DATA/MB2/CHARACTER/FOO.MBCH"),
    }))).toThrow(/duplicate paths differing only by case/);
  });

  it("converts between GameFile objects and persisted records byte-exactly", () => {
    const fixtureRoot = new URL("../../../mcp/testdata/gamedata/", import.meta.url);
    const bytes = new Uint8Array(readFileSync(new URL(
      "fixtures/mbch/noncanonical-crlf-bom.mbch", fixtureRoot)));
    const file = new GameFile({
      virtualPath: "ext_data/mb2/character/_Test_NonCanonical.mbch",
      source: { kind: "pk3", root: "F:/GameData", pk3: "MBII/test.pk3",
        entry: "ext_data/mb2/character/_Test_NonCanonical.mbch" },
      bytes,
      template: BUILTIN_TEMPLATE_REGISTRY.getByExtension(".mbch"),
    });
    const rec = gameFileToAuthored(file, "imported");
    expect(rec).toMatchObject({
      path: "ext_data/mb2/character/_Test_NonCanonical.mbch", format: "mbch",
      encoding: "utf-8", bom: true, origin: "imported",
      source: "MBII/test.pk3!ext_data/mb2/character/_Test_NonCanonical.mbch",
    });
    expect(authoredToGameFile(rec).toBytes()).toEqual(bytes);

    const before = summarizeGameFileChange(file);
    expect(before).toMatchObject({ changed: false, byteDelta: 0 });
    expect(before.originalBytes).toBe(bytes.length);
    expect(file.setValue("maxhealth", "150", { block: "classinfo" })).toBe(true);
    expect(summarizeGameFileChange(file).changed).toBe(true);
    expect(summarizeGameFileChanges([file])).toMatchObject({ changed: 1, unchanged: 0 });
    const edited = gameFileToAuthored(file, "authored");
    expect(edited.text).toContain("maxhealth\t150");
    const restored = authoredToGameFile(edited);
    expect(restored.toBytes()).toEqual(authoredToBytes(edited));
    expect(restored.hasPendingEdits).toBe(false);
    expect(restored.document.getValue("maxhealth", "classinfo")).toBe("150");

    const bad = { "ext_data/mb2/character/A.mbch": authoredToGameFile(gameFileToAuthored(file, "authored")) };
    expect(() => gameFilesToAuthored({
      "ext_data/mb2/character/A.mbch": bad["ext_data/mb2/character/A.mbch"],
      "EXT_DATA/MB2/CHARACTER/A.MBCH": bad["ext_data/mb2/character/A.mbch"],
    })).toThrow(/differing only by case/);
  });

  it("normalizes records and rejects invalid map keys", () => {
    const rec = record();
    expect(normalizeAuthoredGameFiles({ [rec.path]: rec })).toEqual({ [rec.path]: rec });
    expect(() => normalizeAuthoredGameFiles({ "../Foo.mbch": record("../Foo.mbch") })).toThrow(/invalid path/);
  });
});

describe("store gameFiles journal", () => {
  it("loads gameFiles, keeps legacy defaults, and supports undo/redo", () => {
    const state = useProject.getState();
    const rec = record();
    const project = parseProjectFile(serializeProject({
      ...baseProject(), gameFiles: { [rec.path]: rec },
    }));
    state.loadProject(project);
    expect(useProject.getState().gameFiles).toEqual({ [rec.path]: rec });

    const legacy = parseProjectFile(serializeProject(baseProject()));
    useProject.getState().loadProject(legacy);
    expect(useProject.getState().gameFiles).toEqual({});

    useProject.getState().loadProject(project);
    const edited = { ...rec, text: rec.text.replace("Foo", "Edited") };
    useProject.getState().setGameFile(edited);
    expect(useProject.getState().gameFiles[rec.path].text).toContain("Edited");
    expect(useProject.getState().undoDepth).toBeGreaterThan(0);
    useProject.getState().undo();
    expect(useProject.getState().gameFiles[rec.path].text).toBe(rec.text);
    useProject.getState().redo();
    expect(useProject.getState().gameFiles[rec.path].text).toContain("Edited");
    useProject.getState().removeGameFile(rec.path);
    expect(useProject.getState().gameFiles[rec.path]).toBeUndefined();
  });
});
