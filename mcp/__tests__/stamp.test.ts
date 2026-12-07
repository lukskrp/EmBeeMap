// Phase 3 headless: stamp-place drops saved fragments; mirror-brushes mirrors
// world geometry in place across a region's center plane.
import { describe, expect, it } from "vitest";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { loadProjectFile } from "../src/project";
import { stampPlaceOp, mirrorBrushesOp } from "../src/ops/stamp";
import { callTool } from "../src/tools";
import { createBoxBrush } from "../../src/lib/paint";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);
const minimal = () => loadProjectFile(td("minimal-valid.embeemap.json"));

function stampyProject() {
  const proj = minimal();
  proj.file.stamps = {
    hut: {
      name: "hut", anchor: [32, 32, 16], size: [64, 64, 32],
      entities: [
        { classname: "light", fields: { classname: "light", origin: "32 32 64" }, origin: [32, 32, 64] },
      ],
      worldBrushes: [createBoxBrush([0, 0, 0], [64, 64, 32], "textures/embeemap_starter/rock")],
      src: [null],
    },
  };
  return proj;
}

describe("stamp_place", () => {
  it("drops the fragment with fresh ids, refuses overlap without the flag", () => {
    const proj = stampyProject();
    const before = proj.file.mapDoc.worldBrushes.length;
    const r = stampPlaceOp(proj, { stamp: "hut", at: [2000, 2000, 0], allowOverlap: false });
    expect(r).toMatchObject({ kind: "stamp", stamp: "hut" });
    expect(proj.file.mapDoc.worldBrushes).toHaveLength(before + 1);
    expect(proj.file.mapDoc.entities.at(-1)?.classname).toBe("light");
    // same spot again: blocked...
    expect(() => stampPlaceOp(proj, { stamp: "hut", at: [2000, 2000, 0], allowOverlap: false })).toThrow(/refused/);
    // ...unless overlaps are allowed
    const forced = stampPlaceOp(proj, { stamp: "hut", at: [2000, 2000, 0], allowOverlap: true });
    expect(forced).toBeTruthy();
    expect(() => stampPlaceOp(proj, { stamp: "nope", at: [0, 0, 0], allowOverlap: true })).toThrow(/unknown stamp/);
  });

  it("wires through callTool with a write", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-stamp-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      const src = stampyProject();
      writeFileSync(proj, JSON.stringify(src.file));
      const out = join(dir, "o.embeemap.json");
      const env = callTool("stamp_place", { project: proj, stamp: "hut", at: [2000, 2000, 0], out }) as { ok: boolean; data: { kind: string } };
      expect(env.ok).toBe(true);
      expect(env.data.kind).toBe("stamp");
      expect(JSON.parse(readFileSync(out, "utf8")).mapDoc.worldBrushes.length).toBeGreaterThan(src.file.mapDoc.worldBrushes.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("mirror_brushes", () => {
  it("mirrors world brushes + point entities in place", () => {
    const proj = minimal();
    const before = JSON.stringify(proj.file.mapDoc);
    const r = mirrorBrushesOp(proj, { region: [0, 0, 0, 512, 512, 64], axis: "x" });
    expect(r).toMatchObject({ kind: "mirror-brushes", axis: "x", plane: 256, brushes: 1 });
    expect(JSON.stringify(proj.file.mapDoc)).not.toBe(before);
    // mirror twice restores the doc exactly
    mirrorBrushesOp(proj, { region: [0, 0, 0, 512, 512, 64], axis: "x" });
    expect(JSON.stringify(proj.file.mapDoc)).toBe(before);
    expect(() => mirrorBrushesOp(proj, { region: [0, 0, 0, 1, 1, 1], axis: "z" as "x" })).toThrow(/--axis must be x or y/);
    expect(() => mirrorBrushesOp(proj, { axis: "x" })).toThrow(/needs --region or --sel/);
  });

  it("resolves --sel against saved selections", () => {
    const proj = minimal();
    proj.file.selections = { corner: { min: [0, 0, 0], max: [512, 512, 64] } };
    const r = mirrorBrushesOp(proj, { sel: "corner", axis: "y" });
    expect(r).toMatchObject({ kind: "mirror-brushes", plane: 256 });
    expect(() => mirrorBrushesOp(proj, { sel: "missing", axis: "y" })).toThrow(/no selection "missing"/);
  });
});
