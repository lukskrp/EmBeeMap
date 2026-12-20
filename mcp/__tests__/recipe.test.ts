// Phase 2: recipes (parse + run + stop-on-error), saved selections, --sel resolution.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { parseRecipe, runRecipeSteps, RecipeStepError, RECIPE_OPS } from "../src/ops/recipe";
import { selectionSaveOp, selectionListOp, selectionDeleteOp } from "../src/ops/selections";
import { resolveRegion, parseRegion6 } from "../src/ops/common";
import { callTool } from "../src/tools";
import { CodedError } from "../src/envelope";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);
const minimal = () => loadProjectFile(td("minimal-valid.embeemap.json"));

describe("parseRecipe", () => {
  it("accepts a valid recipe and rejects malformed ones with step context", () => {
    const r = parseRecipe(JSON.stringify({
      version: 1, name: "beach",
      steps: [
        { op: "brush-box", args: { min: [0, 0, 0], max: [64, 64, 16], texture: "textures/embeemap_starter/rock" } },
        { op: "validate", note: "checkpoint" },
      ],
    }), "t.json");
    expect(r.version).toBe(1);
    expect(r.steps).toHaveLength(2);
    expect(r.steps[1]).toMatchObject({ op: "validate", note: "checkpoint" });
    expect(() => parseRecipe("nope{", "t.json")).toThrow(/not valid JSON/);
    expect(() => parseRecipe(JSON.stringify({ version: 2, steps: [] }), "t.json")).toThrow(/unsupported version/);
    expect(() => parseRecipe(JSON.stringify({ version: 1, steps: [] }), "t.json")).toThrow(/non-empty/);
    expect(() => parseRecipe(JSON.stringify({ version: 1, steps: [{ op: "frobnicate" }] }), "t.json")).toThrow(/step 1.*unknown op/);
    expect(() => parseRecipe(JSON.stringify({ version: 1, steps: [{}] }), "t.json")).toThrow(/step 1.*needs an "op"/);
    expect(() => parseRecipe(JSON.stringify({ version: 1, steps: [{ op: "brush-box", args: { out: "x" } }] }), "t.json")).toThrow(/recipe-level/);
  });

  it("exposes the supported op set", () => {
    for (const op of ["place-brick", "brush-box", "paint-faces", "capture-zone", "array-place", "selection-save", "validate", "inspect"]) {
      expect(RECIPE_OPS).toContain(op);
    }
    expect(RECIPE_OPS).not.toContain("pack-project");
    expect(RECIPE_OPS).not.toContain("bsp-import");
  });
});

describe("resolveRegion", () => {
  it("passes explicit regions through and resolves saved selections", () => {
    const proj = minimal();
    expect(resolveRegion({ region: "0,0,0,1,1,1" }, proj.file)).toEqual({ min: [0, 0, 0], max: [1, 1, 1] });
    expect(resolveRegion({ region: [0, 0, 0, 2, 2, 2] }, proj.file)).toEqual({ min: [0, 0, 0], max: [2, 2, 2] });
    expect(resolveRegion({}, proj.file)).toBeUndefined();
    selectionSaveOp(proj, { name: "arena", region: { min: [0, 0, 0], max: [512, 512, 128] } });
    expect(resolveRegion({ sel: "arena" }, proj.file)).toEqual({ min: [0, 0, 0], max: [512, 512, 128] });
    expect(() => resolveRegion({ sel: "missing" }, proj.file)).toThrow(/no selection "missing"/);
    expect(() => resolveRegion({ region: "0,0,0,1,1,1", sel: "arena" }, proj.file)).toThrow(/one of --region or --sel/);
    expect(() => resolveRegion({ sel: "bad name!" }, proj.file)).toThrow(/must match/);
    expect(() => resolveRegion({ region: "0,0,1" }, proj.file)).toThrow(/six finite numbers/);
    expect(parseRegion6([0, 0, 0, 9, 9, 9])).toEqual({ min: [0, 0, 0], max: [9, 9, 9] });
  });
});

describe("selection ops", () => {
  it("save/list/delete round-trip", () => {
    const proj = minimal();
    const s = selectionSaveOp(proj, { name: "ring", region: { min: [10, 10, 0], max: [20, 20, 40] }, note: "capture ring" });
    expect(s).toMatchObject({ kind: "selection-save", name: "ring", replaced: false });
    const l = selectionListOp(proj) as unknown as { count: number; selections: { name: string; note: string | null }[] };
    expect(l.count).toBe(1);
    expect(l.selections[0]).toMatchObject({ name: "ring", note: "capture ring" });
    selectionSaveOp(proj, { name: "ring", region: { min: [0, 0, 0], max: [1, 1, 1] } });
    expect((selectionListOp(proj) as unknown as { count: number }).count).toBe(1); // replace, not duplicate
    const d = selectionDeleteOp(proj, { name: "ring" });
    expect(d).toMatchObject({ kind: "selection-delete", remaining: 0 });
    expect(() => selectionDeleteOp(proj, { name: "ring" })).toThrow(/no selection "ring"/);
    expect(() => selectionSaveOp(proj, { name: "bad name", region: { min: [0, 0, 0], max: [1, 1, 1] } })).toThrow(CodedError);
  });
});

describe("MCP wiring", () => {
  it("run_recipe executes inline steps with one write", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-mcp-run-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      const src = minimal();
      writeFileSync(proj, JSON.stringify(src.file));
      const out = join(dir, "o.embeemap.json");
      const env = callTool("run_recipe", {
        project: proj,
        steps: [
          { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
          { op: "selection-save", args: { name: "corner", region: [600, 600, 0, 900, 900, 128] } },
        ],
        out,
      }) as { ok: boolean; data: { applied: number } };
      expect(env.ok).toBe(true);
      expect(env.data.applied).toBe(2);
      const saved = JSON.parse(readFileSync(out, "utf8"));
      expect(saved.selections.corner.max).toEqual([900, 900, 128]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("selection_* tools round-trip and resolve sel on queries", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-mcp-sel-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      writeFileSync(proj, JSON.stringify(minimal().file));
      const s = callTool("selection_save", { project: proj, name: "all", region: [0, 0, 0, 512, 512, 64], inPlace: true }) as { ok: boolean };
      expect(s.ok).toBe(true);
      const q = callTool("brush_query", { project: proj, sel: "all" }) as { ok: boolean; data: { matchingBrushes: number } };
      expect(q.ok).toBe(true);
      expect(q.data.matchingBrushes).toBeGreaterThanOrEqual(1);
      const l = callTool("selection_list", { project: proj }) as { ok: boolean; data: { count: number } };
      expect(l.data.count).toBe(1);
      const d = callTool("selection_delete", { project: proj, name: "all", inPlace: true }) as { ok: boolean };
      expect(d.ok).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("runRecipeSteps", () => {
  const recipe = {
    version: 1 as const,
    steps: [
      { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
      { op: "place-brick", args: { brick: "floor", at: [1500, 1500, 0] } },
      { op: "selection-save", args: { name: "newcorner", region: [600, 600, 0, 900, 900, 128] }, note: "fresh corner" },
      { op: "paint-faces", args: { to: "textures/embeemap_starter/sand", from: "textures/embeemap_starter/rock", region: [600, 600, 0, 900, 900, 128] } },
      { op: "validate" },
    ],
  };

  it("applies every step in memory with one shared doc", () => {
    const proj = minimal();
    const before = proj.file.mapDoc.worldBrushes.length;
    const results = runRecipeSteps(proj, recipe.steps);
    expect(results).toHaveLength(5);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(proj.file.mapDoc.worldBrushes.length).toBeGreaterThan(before);
    expect(proj.file.selections?.["newcorner"]).toBeDefined();
    const validateStep = results.find((r) => r.op === "validate")!;
    expect(validateStep.summary).toMatchObject({ kind: "validate" });
  });

  it("paints through a saved selection in a later step", () => {
    const proj = minimal();
    const results = runRecipeSteps(proj, [
      { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
      { op: "selection-save", args: { name: "corner", region: [600, 600, 0, 900, 900, 128] } },
      { op: "paint-faces", args: { to: "textures/embeemap_starter/sand", from: "textures/embeemap_starter/rock", sel: "corner" } },
    ]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(proj.file.mapDoc.worldBrushes.flatMap((b) => b.planes).some((p) => p.texture === "textures/embeemap_starter/sand")).toBe(true);
  });

  it("stops at the first failing step and reports it", () => {
    const proj = minimal();
    try {
      runRecipeSteps(proj, [
        { op: "brush-box", args: { min: [600, 600, 0], max: [700, 700, 32], texture: "textures/embeemap_starter/rock" } },
        { op: "place-brick", args: { brick: "no-such-brick", at: [0, 0, 0] } },
        { op: "brush-box", args: { min: [0, 0, 0], max: [1, 1, 1], texture: "x" } },
      ]);
      expect.unreachable("should throw");
    } catch (e) {
      expect(e).toBeInstanceOf(RecipeStepError);
      const err = e as RecipeStepError;
      expect(err.message).toMatch(/step 2 \(place-brick\)/);
      expect(err.results).toHaveLength(2);
      expect(err.results[0].ok).toBe(true);
      expect(err.results[1].ok).toBe(false);
    }
  });
});
