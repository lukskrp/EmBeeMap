import { describe, expect, it } from "vitest";
import { createScript } from "../../types/icarus";
import { exportBlueprint, exportGuide, validateScriptRefs } from "../icarus";
import { buildSampleMap } from "../sample";

describe("icarus", () => {
  it("blueprint round-trips through JSON", () => {
    const s = { ...createScript("tutorial/FirstScript", "demo"), actions: [] };
    expect(JSON.parse(exportBlueprint(s)).name).toBe("tutorial/FirstScript");
    expect(exportGuide(s)).toContain("BehavEd");
  });

  it("flags dangling script refs, resolves subfolder base names", () => {
    const doc = buildSampleMap("m");
    const withUse = {
      ...doc,
      entities: doc.entities.map((e) => e.classname === "target_siege_end"
        ? { ...e, fields: { ...e.fields, usescript: "tutorial/FirstScript" } }
        : e)
    };
    expect(validateScriptRefs(withUse, [])).toHaveLength(1);
    expect(validateScriptRefs(withUse, [createScript("tutorial/FirstScript")])).toHaveLength(0);
    const bad = {
      ...doc,
      entities: doc.entities.map((e) => e.classname === "target_siege_end"
        ? { ...e, fields: { ...e.fields, spawnscript: "Nope" } }
        : e)
    };
    expect(validateScriptRefs(bad, [createScript("tutorial/FirstScript")])[0].code).toBe("E14");
  });
});
