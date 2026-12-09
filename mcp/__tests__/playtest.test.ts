// E4 first-class agent ops: cordon-clipped playtest copies + scoring
// recorded runs (file-based C3 loop, no new capture path headlessly).
import { describe, expect, it } from "vitest";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { parseProjectFile, serializeProject } from "../../src/lib/projectFile";
import { playtestCopyOp, playtestScoreOp } from "../src/ops/playtest";
import { callTool } from "../src/tools";
import { CodedError } from "../src/envelope";
import { encodeBarPng } from "./pngFixture";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);

function projWithRef(dir: string, refNames: string[]): string {
  const proj = loadProjectFile(td("minimal-valid.embeemap.json"));
  proj.file.editor = { ...(proj.file.editor ?? {}), referenceImages: refNames };
  const p = join(dir, "p.embeemap.json");
  writeFileSync(p, serializeProject(proj.file));
  return p;
}

describe("playtest-copy", () => {
  it("clips a region into a restorable snapshot, whole map by default", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-ptcopy-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const base = loadProjectFile(proj).file.mapDoc.worldBrushes.length;
      expect(base).toBeGreaterThan(0);
      const whole = playtestCopyOp(proj, {}) as { name: string; path: string; scope: string; brushes: number };
      expect(whole.name).toMatch(/^playtest-/);
      expect(whole.scope).toBe("whole map");
      expect(whole.brushes).toBe(base);
      expect(existsSync(whole.path)).toBe(true);
      const parsed = parseProjectFile(readFileSync(whole.path, "utf8"));
      expect(parsed.mapDoc.worldBrushes.length).toBe(base);
      // region clip keeps a subset and reports it
      const clip = playtestCopyOp(proj, { name: "pt-corner", region: [0, 0, 0, 256, 256, 64] }) as {
        name: string; path: string; scope: string; brushes: number; clipped: number; dropped: number;
      };
      expect(clip.name).toBe("pt-corner");
      expect(clip.scope).toMatch(/region/);
      const clipped = parseProjectFile(readFileSync(clip.path, "utf8"));
      expect(clipped.mapDoc.worldBrushes.length).toBeLessThanOrEqual(base);
      expect(clipped.mapDoc.worldBrushes.length).toBeGreaterThan(0);
      expect(clip.brushes).toBe(clipped.mapDoc.worldBrushes.length);
      // refusals: bad names, region+sel together
      expect(() => playtestCopyOp(proj, { name: "bad name!" })).toThrowError(CodedError);
      try {
        playtestCopyOp(proj, { name: "bad name!" });
      } catch (e) {
        expect((e as CodedError).code).toBe("USAGE");
      }
      expect(() => playtestCopyOp(proj, { region: [0, 0, 0, 1, 1, 1], sel: "x" })).toThrow(/one of --region or --sel/);
      expect(() => playtestCopyOp(join(dir, "nope.json"), {})).toThrowError(CodedError);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("dispatches through callTool", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-ptcopy-tool-"));
    try {
      const proj = join(dir, "p.embeemap.json");
      copyFileSync(td("minimal-valid.embeemap.json"), proj);
      const r = callTool("playtest_copy", { project: proj, region: [0, 0, 0, 512, 512, 128] });
      expect(r.ok).toBe(true);
      expect(r.data).toMatchObject({ kind: "playtest-copy" });
      expect(r.validation).toBeTruthy();
      expect(() => callTool("playtest_copy", { project: proj, region: [0, 0, 0], sel: "x" })).toThrow(/one of region or sel/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("playtest-score", () => {
  it("scores a recorded run shot by shot, poses riding along", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-ptscore-"));
    try {
      const proj = projWithRef(dir, ["ref.png"]);
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), encodeBarPng(320, 200, 100, 140));
      const run = join(dir, "playtest", "run-abc");
      mkdirSync(run, { recursive: true });
      writeFileSync(join(run, "shot-001.png"), encodeBarPng(320, 200, 100, 140));
      writeFileSync(join(run, "shot-002.png"), encodeBarPng(320, 200, 148, 188));
      writeFileSync(join(run, "path.json"), JSON.stringify({
        shots: [{ name: "shot-001.png", pos: [10, 20, 30], target: [0, 0, 0] }],
      }));
      const p = loadProjectFile(proj);
      const r = playtestScoreOp(p, { run: "run-abc" }) as {
        count: number; mean: number;
        best: { name: string; score: number }; worst: { name: string; score: number };
        shots: Array<{ name: string; score: number; pos: unknown; target: unknown }>;
      };
      expect(r.count).toBe(2);
      expect(r.mean).toBeGreaterThan(0);
      expect(r.mean).toBeLessThan(100);
      expect(r.best).toMatchObject({ name: "shot-001.png", score: 100 });
      expect(r.worst!.name).toBe("shot-002.png");
      expect(r.worst!.score).toBeLessThan(100);
      expect(r.shots[0]).toMatchObject({ name: "shot-001.png", pos: [10, 20, 30], target: [0, 0, 0] });
      expect(r.shots[1]).toMatchObject({ name: "shot-002.png", pos: null, target: null });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses missing runs, empty runs, and unknown references with codes", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-ptscore-err-"));
    try {
      const proj = projWithRef(dir, ["ref.png"]);
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), encodeBarPng(32, 32, 8, 16));
      const p = loadProjectFile(proj);
      const shot = join(dir, "s.png");
      writeFileSync(shot, encodeBarPng(32, 32, 8, 16));
      expect(() => playtestScoreOp(p, { run: "nope" })).toThrow(/no playtest run/);
      try {
        playtestScoreOp(p, { run: "nope" });
      } catch (e) {
        expect((e as CodedError).code).toBe("IO");
      }
      mkdirSync(join(dir, "playtest", "empty"), { recursive: true });
      expect(() => playtestScoreOp(loadProjectFile(proj), { run: "empty" })).toThrow(/no shot/);
      expect(() => playtestScoreOp(p, { run: "empty", reference: "ghost.png" })).toThrow(/not in this project/);
      try {
        playtestScoreOp(p, { run: "empty", reference: "ghost.png" });
      } catch (e) {
        expect((e as CodedError).code).toBe("USAGE");
      }
      expect(() => playtestScoreOp(p, { run: "empty", size: 3 })).toThrow(/--size/);
      // multiple images require --reference
      const proj2 = projWithRef(dir, ["a.png", "b.png"]);
      writeFileSync(join(dir, "reference", "a.png"), encodeBarPng(32, 32, 8, 16));
      mkdirSync(join(dir, "playtest", "r2"), { recursive: true });
      writeFileSync(join(dir, "playtest", "r2", "shot-001.png"), encodeBarPng(32, 32, 8, 16));
      expect(() => playtestScoreOp(loadProjectFile(proj2), { run: "r2" })).toThrow(/--reference/);
      const r = playtestScoreOp(loadProjectFile(proj2), { run: "r2", reference: "a.png" }) as { count: number };
      expect(r.count).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("dispatches through callTool", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-ptscore-tool-"));
    try {
      const proj = projWithRef(dir, ["ref.png"]);
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), encodeBarPng(64, 64, 16, 32));
      mkdirSync(join(dir, "playtest", "run-1"), { recursive: true });
      writeFileSync(join(dir, "playtest", "run-1", "shot-001.png"), encodeBarPng(64, 64, 16, 32));
      const r = callTool("playtest_score", { project: proj, run: "run-1" });
      expect(r.ok).toBe(true);
      expect(r.data).toMatchObject({ kind: "playtest-score", count: 1, mean: 100 });
      expect(r.validation).toBeTruthy();
      expect(() => callTool("playtest_score", { project: proj, run: "run-1", size: 3 })).toThrow(/size must be an integer/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
