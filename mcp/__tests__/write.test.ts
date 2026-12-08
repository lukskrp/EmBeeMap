// Phase 2 gate: write ops against real fixtures — golden round-trips,
// copies-first (input untouched), validation-delta gate, no index leakage.
import { describe, expect, it, beforeAll } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { loadProjectFile } from "../src/project";
import { validateOp } from "../src/ops/validate";
import { placeBrickOp, placeGlassOp, placeKitOp, placeEntityOp } from "../src/ops/place";
import { cutBrushOp, setFieldOp, moveBrushOp, deleteBrushOp, deleteEntityOp } from "../src/ops/modify";
import { siegeObjectiveAddOp } from "../src/ops/siege";
import { normalizeEditorArrays, resolveBrushIndex, validateNow } from "../src/ops/common";
import { serializeProject } from "../../src/lib/projectFile";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);
const minimal = () => loadProjectFile(td("minimal-valid.embeemap.json"));
const original = readFileSync(td("minimal-valid.embeemap.json"), "utf8");

function ready() {
  const p = minimal();
  normalizeEditorArrays(p.file);
  return p;
}

describe("write ops: golden round-trips", () => {
  it("place-brick appends a brick with aligned editor arrays", async () => {
    const p = ready();
    const s = placeBrickOp(p, { brick: "floor", at: [600, 600, 16], allowOverlap: false });
    expect(s).toMatchObject({ kind: "brick", id: "floor", count: 1 });
    expect(p.file.mapDoc.worldBrushes).toHaveLength(2);
    expect(p.file.editor?.brushTint).toHaveLength(2);
    expect(p.file.editor?.brushSrc?.[1]).toEqual({ brick: "floor", yaw: 0 });
    expect(validateNow(p.file).errors).toHaveLength(0);
    await expect(serializeProject(p.file)).toMatchFileSnapshot(td("expected/after-place-brick.embeemap.json"));
  });

  it("place-glass makes a func_static brush entity with the glass texture", async () => {
    const p = ready();
    const s = placeGlassOp(p, { glass: "window-pane", at: [1000, 1000, 0], allowOverlap: false });
    expect(s.kind).toBe("glass");
    const e = p.file.mapDoc.entities.find((x) => x.id === s.id);
    expect(e?.classname).toBe("func_static");
    expect(e?.brushes?.[0].planes[0].texture).toBe("textures/common/glass");
    const stable = serializeProject(p.file).replace(/e_p[a-z0-9]+/g, "e_p<ID>");
    await expect(stable).toMatchFileSnapshot(td("expected/after-place-glass.embeemap.json"));
  });

  it("place-kit wires a unique stem and a group", async () => {
    const p = ready();
    // The capture-point kit stamps objective 2; add Objective2 so the gate passes.
    p.file.siege.blocks["Alpha"].Objectives.push({ index: 2, goalname: "Capture", final: 0 });
    const s = placeKitOp(p, { kit: "capture-point", at: [400, 400, 0], side: 1 });
    expect(s).toMatchObject({ kind: "kit", id: "capture-point", stem: "cap", groupName: "Capture cap" });
    expect(p.file.mapDoc.entities.length).toBe(11); // 7 fixtures + 4 kit entities (trigger/counter/objective/decomplete)
    expect(p.file.editor?.groups?.at(-1)).toMatchObject({ name: "Capture cap", memberIds: (s.ids as string[]) });
    expect(validateNow(p.file).errors).toHaveLength(0);
    // Ids embed Date.now() — normalize them in the snapshot for stability.
    const stable = serializeProject(p.file).replace(/e_p[a-z0-9]+/g, "e_p<ID>");
    await expect(stable).toMatchFileSnapshot(td("expected/after-place-kit.embeemap.json"));
  });

  it("place-entity stamps NPC metadata by default and caller fields win", () => {
    const p = ready();
    const s = placeEntityOp(p, {
      classname: "NPC_spawner", at: [100, 100, 8], set: {}, side: 2, npcBehavior: "wander",
    });
    const e = p.file.mapDoc.entities.find((x) => x.id === s.id);
    expect(e?.fields).toMatchObject({ sim_side: "2", sim_behavior: "wander" });
    const s2 = placeEntityOp(p, {
      classname: "info_notnull", at: [0, 0, 64], set: { targetname: "custom" }, side: 1, npcBehavior: "guard",
    });
    expect(p.file.mapDoc.entities.find((x) => x.id === s2.id)?.fields["targetname"]).toBe("custom");
  });

  it("cut-brush Out splits the floor into side strips with aligned arrays", async () => {
    const p = ready();
    const s = cutBrushOp(p, {
      at: [256, 256, 8], plane: "xy", mode: "out", rect: [128, 128, 384, 384],
    });
    expect(s).toMatchObject({ kind: "cut", kept: 4, mode: "out", plane: "xy" });
    expect(p.file.mapDoc.worldBrushes).toHaveLength(4);
    expect(p.file.editor?.brushTint).toHaveLength(4);
    expect(p.file.editor?.brushSrc).toHaveLength(4);
    await expect(serializeProject(p.file)).toMatchFileSnapshot(td("expected/after-cut.embeemap.json"));
  });

  it("set-field changes a stable-id target and keeps origin in sync", () => {
    const p = ready();
    const s = setFieldOp(p, { id: "inter_1", key: "origin", value: "0 -256 64" });
    expect(s).toMatchObject({ id: "inter_1", classname: "info_player_intermission" });
    expect(p.file.mapDoc.entities.find((e) => e.id === "inter_1")?.origin).toEqual([0, -256, 64]);
    setFieldOp(p, { targetname: "obj1", key: "objective", value: "1" });
    expect(p.file.mapDoc.entities.find((e) => e.id === "obj_1")?.fields["objective"]).toBe("1");
    setFieldOp(p, { id: "obj_1", key: "unused", remove: true });
    expect(p.file.mapDoc.entities.find((e) => e.id === "obj_1")?.fields["unused"]).toBeUndefined();
  });

  it("move-brush translates without blocking; delete-brush keeps arrays aligned", () => {
    const p = ready();
    const idx = resolveBrushIndex(p.file.mapDoc.worldBrushes, [256, 256, 8]);
    expect(idx).toBe(0);
    const s = moveBrushOp(p, { at: [256, 256, 8], by: [64, 0, 0] });
    expect(s.kind).toBe("move");
    expect(s.to).toMatchObject({ min: [64, 0, 0], max: [576, 512, 16] });
    const d = deleteBrushOp(p, { at: [320, 256, 8] });
    expect(d.kind).toBe("delete-brush");
    expect(p.file.mapDoc.worldBrushes).toHaveLength(0);
    expect(p.file.editor?.brushTint).toEqual([]);
    expect(p.file.editor?.brushSrc).toEqual([]);
  });

  it("delete-entity cleans group membership", () => {
    const p = ready();
    const s = deleteEntityOp(p, { targetname: "obj1" });
    expect(s).toMatchObject({ kind: "delete-entity", id: "obj_1", classname: "info_siege_objective" });
    expect(p.file.mapDoc.entities.some((e) => e.id === "obj_1")).toBe(false);
  });

  it("siege-objective-add appends Objective2 to the correct block", async () => {
    const p = ready();
    const s = siegeObjectiveAddOp(p, {
      team: "team1", index: 2, goalname: "Capture the point", final: 0,
      message_team1: "Point captured!", message_team2: "Point lost!",
    });
    expect(s).toMatchObject({ kind: "siege-objective-add", block: "Alpha", index: 2 });
    expect(p.file.siege.blocks["Alpha"].Objectives.map((o) => o.index)).toEqual([1, 2]);
    expect(p.file.siege.blocks["Alpha"].Objectives[1]).toMatchObject({ final: 0, goalname: "Capture the point" });
    expect(() => siegeObjectiveAddOp(p, { team: "team1", index: 2 })).toThrow(/already exists/);
    expect(() => siegeObjectiveAddOp(p, { team: "team1", index: 0 })).toThrow(/1\.\.32/);
  });
});

describe("write safety", () => {
  it("input fixture is untouched by all these tests (copies-first)", () => {
    expect(readFileSync(td("minimal-valid.embeemap.json"), "utf8")).toBe(original);
  });

  it("refuses duplicate brick drops that interpenetrate", () => {
    const p = ready();
    placeBrickOp(p, { brick: "floor", at: [600, 600, 16], allowOverlap: false });
    expect(() => placeBrickOp(p, { brick: "floor", at: [600, 600, 16], allowOverlap: false })).toThrow(/overlaps/);
    // Opt-in allows it.
    expect(() => placeBrickOp(p, { brick: "floor", at: [600, 600, 16], allowOverlap: true })).not.toThrow();
  });

  it("capture-point kit introduces E3 — the commit gate catches it", () => {
    const p = ready();
    placeKitOp(p, { kit: "capture-point", at: [400, 400, 0], side: 1 });
    // placeKitOp itself succeeds (it's a pure builder); the validate-delta
    // gate refuses the write, which the CLI test below exercises end to end.
    expect(validateNow(p.file).errors.map((e) => e.code)).toContain("E3");
  });

  it("rejects unknown defs / ids, and resolves targets per call", () => {
    const p = ready();
    expect(() => placeBrickOp(p, { brick: "not-a-brick", at: [0, 0, 0], allowOverlap: false })).toThrow(CodedError);
    expect(() => resolveBrushIndex(p.file.mapDoc.worldBrushes, [9000, 9000, 9000], 8)).toThrow(/no world brush near/);
    expect(() => setFieldOp(p, { key: "x", value: "1" })).toThrow(/exactly one/);
  });

  it("validateOp on a mutated-in-memory doc is independent of file state", () => {
    const p = ready();
    placeBrickOp(p, { brick: "floor", at: [600, 600, 16], allowOverlap: false });
    expect(validateOp(p).data).toEqual({ errorCount: 0, warningCount: 6 });
  });
});

describe("bundled CLI: write commands + gate", () => {
  const dist = join(here, "..", "dist", "cli.js");
  beforeAll(() => {
    mkdirSync(join(here, "..", "dist"), { recursive: true });
    buildSync({
      entryPoints: [join(here, "..", "src", "cli.ts")],
      bundle: true, platform: "node", format: "esm", target: "node20",
      outfile: dist, logLevel: "silent",
    });
    expect(existsSync(dist)).toBe(true);
  }, 120000);

  const run = (args: string[]): { status: number; stdout: string; stderr: string } => {
    try {
      return { status: 0, stdout: execFileSync(process.execPath, [dist, ...args], { encoding: "utf8", timeout: 60000 }), stderr: "" };
    } catch (e) {
      const err = e as { status?: unknown; stdout?: unknown; stderr?: unknown };
      return {
        status: typeof err.status === "number" ? err.status : 1,
        stdout: String(err.stdout ?? ""), stderr: String(err.stderr ?? ""),
      };
    }
  };

  it("place-brick --stdout --json returns an envelope without writing the input", () => {
    const r = run(["place-brick", "--project", td("minimal-valid.embeemap.json"), "--brick", "floor", "--at", "600,600,16", "--stdout", "--json"]);
    expect(r.status).toBe(0);
    const env = JSON.parse(r.stdout);
    expect(env.ok).toBe(true);
    expect(env.data).toMatchObject({ kind: "brick", id: "floor", count: 1 });
    expect(typeof env.data.text).toBe("string");
    expect(readFileSync(td("minimal-valid.embeemap.json"), "utf8")).toBe(original);
  });

  it("--out writes a new project file (copies-first)", () => {
    const out = td("tmp/roundtrip.embeemap.json");
    mkdirSync(dirname(out), { recursive: true });
    const r = run(["place-brick", "--project", td("minimal-valid.embeemap.json"), "--brick", "floor", "--at", "600,600,16", "--out", out, "--json"]);
    expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).data.path).toBe(out);
    expect(readFileSync(out, "utf8")).toContain('"brick": "floor"');
    expect(readFileSync(td("minimal-valid.embeemap.json"), "utf8")).toBe(original);
  });

  it("capture-point kit is gated by the validator (exit 1, E3)", () => {
    const r = run(["place-kit", "--project", td("minimal-valid.embeemap.json"), "--kit", "capture-point", "--at", "400,400,0", "--side", "1", "--out", td("tmp/never.embeemap.json"), "--json"]);
    expect(r.status).toBe(1);
    const env = JSON.parse(r.stdout);
    expect(env.ok).toBe(false);
    expect(env.code).toBe("VALIDATION");
    expect(env.error).toMatch(/E3/);
    expect(existsSync(td("tmp/never.embeemap.json"))).toBe(false);
  });

  it("set-field by targetname and delete-entity by id work headless", () => {
    const out1 = td("tmp/field.embeemap.json");
    const r1 = run(["set-field", "--project", td("minimal-valid.embeemap.json"), "--targetname", "obj1", "--key", "objective", "--value", "1", "--out", out1, "--json"]);
    expect(r1.status).toBe(0);
    const r2 = run(["delete-entity", "--project", out1, "--id", "inter_1", "--out", td("tmp/deleted.embeemap.json"), "--json"]);
    expect(r2.status).toBe(1); // removing the intermission introduces E1 — gate refuses
    expect(JSON.parse(r2.stdout).error).toMatch(/E1/);
  });

  it("siege-objective-add via CLI unlocks a capture-point kit drop", () => {
    const outObj = td("tmp/cli-objective.embeemap.json");
    const outFull = td("tmp/cli-full.embeemap.json");
    const r1 = run([
      "siege-objective-add", "--project", td("minimal-valid.embeemap.json"),
      "--team", "team1", "--index", "2", "--goalname", "Capture the point", "--final", "0",
      "--out", outObj, "--json",
    ]);
    expect(r1.status).toBe(0);
    expect(JSON.parse(r1.stdout).data).toMatchObject({ kind: "siege-objective-add", block: "Alpha", index: 2 });
    expect(readFileSync(outObj, "utf8")).toMatch(/Objective2|"index": 2/);
    const r2 = run([
      "place-kit", "--project", outObj, "--kit", "capture-point",
      "--at", "400,400,0", "--side", "1", "--out", outFull, "--json",
    ]);
    expect(r2.status).toBe(0);
    expect(readFileSync(outFull, "utf8")).toContain("trigger_capture");
  });
});
