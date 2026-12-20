import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseProjectFile } from "../../src/lib/projectFile";
import { exportSiege } from "../../src/lib/siegeExport";
import { boxBrush } from "../../src/lib/sample";
import { facility } from "../src/ops/facility";
import { generateMapOp, layoutScanOp } from "../src/ops/generation";
import { layoutOptions, presetNames } from "../src/ops/layout-options";
import { scanLayout } from "../src/ops/layout-scan";

const showcase = JSON.parse(readFileSync(new URL("../examples/imperial-reactor.json", import.meta.url), "utf8"));

describe("enclosed generation", () => {
  it.each(presetNames)("keeps %s traversable at maximum cargo density", preset => {
    const layout = { preset, dressing: { crates: "high", barrels: "high" } };
    const result = generateMapOp({ layout, dryRun: true });
    expect(result.ok, result.error ?? preset).toBe(true);
    expect(result.data?.diagnostics).toMatchObject({ spawns: 32, errors: [], travelOverlaps: [] });
    expect(result.validation.errors).toEqual([]);
    expect(result.validation.warnings.filter(w => ["W108", "W109"].includes(w.code))).toEqual([]);
  }, 20000);

  it("preserves route intent across saves, then detects a new barricade", () => {
    const result = generateMapOp({ layout: showcase, stdout: true });
    expect(result.ok, result.error ?? "").toBe(true);
    expect(result.data?.counts).toMatchObject({ rooms: 14, stairs: 2, ramp: 2, elevator: 2,
      door: 12, shaft: 1, water: 1, catwalk: 1, crates: 24, barrels: 12 });
    const file = parseProjectFile(result.data!.text as string);
    expect(exportSiege(file.siege).warnings).toEqual([]);
    const doc = file.mapDoc;
    const graph = doc.layoutGraph!;
    expect(result.data?.diagnostics).toMatchObject({ routesClear: graph.edges.length, reachableNodes: graph.nodes.length });
    const [x, y, z] = graph.nodes.find(n => n.id === "terminal")!.at;
    doc.worldBrushes.push(boxBrush([x - 24, y - 8, z], [x + 24, y + 8, z + 128], "wall"));
    expect(layoutScanOp({ file, source: "" }).error).toMatch(/unreachable layout node terminal/);
  }, 20000);

  it("varies bays by seed and reserves the same passages with or without props", () => {
    const o = layoutOptions({ preset: "industrial-complex" });
    const a = facility(o);
    expect(a.counts).toMatchObject({ crates: 0, barrels: 0 });
    expect(facility(o)).toEqual(a);
    expect(facility({ ...o, seed: 777 }).doc.worldBrushes).not.toEqual(a.doc.worldBrushes);
    const b = facility({ ...o, crates: "medium", barrels: "high", preferCorridors: false });
    expect(b.graph).toEqual(a.graph);
    expect(scanLayout(b.doc).errors).toEqual([]);
  });

  it("supports alternative lanes, a second fall zone and lift-only decks", () => {
    const layout = { floors: 3, layout: { mainRoutes: 2, alternativeRoutes: 2 },
      gameplay: { lethalShafts: 2, elevators: 2 }, architecture: { stairs: false, ramps: false } };
    const { graph, doc } = facility(layoutOptions(layout));
    expect(graph.edges.some(e => e.kind === "alternative")).toBe(true);
    expect(scanLayout(doc)).toMatchObject({ errors: [], hazards: 2, reachableNodes: graph.nodes.length });
  });

  it.each([{ floors: 4 }, { layout: { mainRoutes: 3, alternativeRoutes: 2 } }, { seed: -1 },
    { layout: { rooms: 1 } }, { architecture: { stair: true } }, { gameplay: { doors: "bad" } },
    { floors: 3, architecture: { stairs: false, ramps: false }, gameplay: { elevators: 1 } },
  ])("rejects impossible or unknown options %j", layout => {
    expect(() => generateMapOp({ layout, dryRun: true })).toThrowError(expect.objectContaining({ code: "USAGE" }));
  });

  it("does not write a project on compiler IO failure", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-failure-"));
    try {
      const out = join(dir, "test.json");
      expect(() => generateMapOp({ out, verifyCompile: true, q3map2: join(dir, "missing.exe") }))
        .toThrowError(expect.objectContaining({ code: "IO" }));
      expect(existsSync(out)).toBe(false);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it.skipIf(process.env.EMBEE_VERIFY_COMPILE !== "1")("compiles the reactor and checks PVS and game volumes", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-reactor-"));
    try {
      const result = generateMapOp({ layout: showcase, stdout: true, verifyCompile: true, verifyWorkdir: dir });
      expect(result.ok, result.error ?? "").toBe(true);
      expect(result.data?.compile).toMatchObject({
        stages: ["bsp", "vis", "light"].map(name => ({ name, exitCode: 0 })),
        visibility: { clusters: expect.any(Number) },
        compare: { brushContents: [{ compiled: 18, flags: [1024] }, { compiled: 1, flags: [0x80000004] }] },
      });
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 180000);
});
