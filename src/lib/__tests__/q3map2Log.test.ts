import { describe, expect, it } from "vitest";
import { findEntityForEntry, parseQ3Map2Log } from "../q3map2Log";
import { buildSampleMap } from "../sample";

const LOG = `q3map2 2.5.17 mock header
--- BSP ---
entering scripts/shaderlist.txt
WARNING: texture textures/mymap/custom not found, using default
Entity 9, Brush 0: mixed face contents
ERROR: Entity 7: target "obj9" not found, source ( 10 20 30 )
****** leaked ******
wrote maps/samplemap.bsp in 12 seconds
`;

describe("q3map2Log", () => {
  it("classifies stages, severities and links", () => {
    const entries = parseQ3Map2Log(LOG);
    const byCode = (c: string) => entries.find((e) => e.code === c);
    expect(byCode("TEXTURE")?.severity).toBe("warning");
    expect(byCode("ENTITY_LINK")?.severity).toBe("error");
    expect(byCode("ENTITY_LINK")?.entityNum).toBe(7);
    expect(byCode("ENTITY_LINK")?.origin).toEqual([10, 20, 30]);
    expect(byCode("LEAK")?.severity).toBe("error");
    expect(entries.some((e) => e.stage === "bsp")).toBe(true);
  });

  it("collapses progress spam but keeps totals", () => {
    const entries = parseQ3Map2Log("... 45%\n... 90%\n12 seconds elapsed\n");
    expect(entries.some((e) => /elapsed/.test(e.message))).toBe(true);
    expect(entries.filter((e) => /%/.test(e.message))).toHaveLength(0);
  });

  it("flags lab-observed leak lines as errors", () => {
    // W2 Appendix N: the exact lines a leaked BSP stage emits (the second
    // one names the leaking brush; both must surface as LEAK errors).
    const entries = parseQ3Map2Log("******* leaked *******\nEntity 1, Brush 0: Entity leaked\n");
    expect(entries.filter((e) => e.code === "LEAK")).toHaveLength(2);
    for (const e of entries) expect(e.severity).toBe("error");
  });

  it("resolves entity numbers (worldspawn=0) and nearest origins", () => {
    const doc = buildSampleMap("samplemap");
    const first = findEntityForEntry(doc, { id: 0, severity: "error", stage: "bsp", code: "ERROR", message: "x", entityNum: 1, line: 1, raw: "x" });
    expect(first).toBe(doc.entities[0].id);
    expect(findEntityForEntry(doc, { id: 0, severity: "error", stage: "bsp", code: "ERROR", message: "x", entityNum: 0, line: 1, raw: "x" })).toBeNull();
    const near = findEntityForEntry(doc, { id: 0, severity: "error", stage: "bsp", code: "ERROR", message: "x", origin: [0, 1, 140], line: 1, raw: "x" });
    expect(near).toBe(doc.entities.find((e) => e.fields["targetname"] === "obj1")!.id);
  });
});
