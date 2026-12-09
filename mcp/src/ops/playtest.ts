// E4 first-class agent ops: cordon-clipped playtest copies (no compile) and
// scoring recorded screenshot runs against the reference overlay (C3 math).
// Copies land as snapshots/playtest-*.embeemap.json — directly restorable.
// Scores read playtest/<run>/shot-*.png from disk — the same files Save run
// writes — so no new capture path is needed headlessly.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { loadProjectFile, type LoadedProject } from "../project";
import { serializeProject, type ProjectFile } from "../../../src/lib/projectFile";
import { CodedError } from "../envelope";
import { resolveRegion, type RegionBox } from "./common";
import { snapshotDirOf, SNAPSHOT_NAME_RE } from "./snapshots";
import { buildCordonDoc } from "../../../src/lib/cordon";
import { PLAYTEST_DIR, scorePlaytestRun } from "../../../src/lib/playtest";
import { resolveReferenceName } from "./overlay";
import { decodePngGray } from "./png";

export interface PlaytestCopyArgs {
  name?: string;
  region?: unknown;
  sel?: unknown;
}

function checkCopyName(name: string): string {
  if (!SNAPSHOT_NAME_RE.test(name)) {
    throw new CodedError("USAGE", `copy name must match [A-Za-z0-9_-]{1,48} (got "${name}")`);
  }
  return name;
}

/**
 * Clip the project (region/sel, or the whole map by default) into a
 * playtest-<map> snapshot. The project file is untouched — only a sidecar is
 * written — so no validate-delta gate applies (like snapshot-save).
 */
export function playtestCopyOp(projectPath: string, a: PlaytestCopyArgs): Record<string, unknown> {
  const proj = loadProjectFile(projectPath); // validates the source project
  const file = proj.file;
  const box: RegionBox | undefined = a.region !== undefined || a.sel !== undefined
    ? resolveRegion({ region: a.region, sel: a.sel }, file)
    : undefined;
  const mapName = file.mapDoc.mapName || "map";
  const clean = a.name !== undefined
    ? checkCopyName(a.name)
    : `playtest-${mapName.replace(/[^A-Za-z0-9_-]/g, "") || "map"}`.slice(0, 48);
  let doc = file.mapDoc;
  let scope = "whole map";
  let clipped = 0, dropped = 0;
  if (box) {
    const r = buildCordonDoc(file.mapDoc, { min: [...box.min], max: [...box.max] });
    doc = r.mapDoc;
    clipped = r.worldKept + r.worldClipped;
    dropped = r.worldDropped;
    scope = `region [${box.min.join(",")}]–[${box.max.join(",")}]`;
  }
  const snapshot: ProjectFile = {
    app: "EmBeeMap",
    version: 1,
    savedAt: new Date().toISOString(),
    mapDoc: doc,
    siege: file.siege,
    teamConfigs: file.teamConfigs,
    icarusScripts: file.icarusScripts,
    ...(file.presets !== undefined ? { presets: file.presets } : {}),
    ...(file.modelPack !== undefined ? { modelPack: file.modelPack } : {}),
    ...(file.audioPack !== undefined ? { audioPack: file.audioPack } : {}),
    ...(file.selections !== undefined ? { selections: file.selections } : {}),
    ...(file.stamps !== undefined ? { stamps: file.stamps } : {}),
    ...(file.generatedSkies !== undefined ? { generatedSkies: file.generatedSkies } : {}),
    ...(file.editor !== undefined ? { editor: file.editor } : {}),
  };
  const text = serializeProject(snapshot);
  const dir = snapshotDirOf(projectPath);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${clean}.embeemap.json`);
  const existed = existsSync(path);
  writeFileSync(path, text);
  return {
    kind: "playtest-copy", name: clean, path, bytes: text.length, updated: existed,
    scope, brushes: doc.worldBrushes.length, ...(box ? { clipped, dropped } : {}),
  };
}

export interface PlaytestScoreArgs {
  run: string;
  reference?: string;
  size?: number;
}

/**
 * Score every shot-*.png in playtest/<run>/ against the reference overlay.
 * Read-only. path.json poses ride along per shot when present.
 */
export function playtestScoreOp(proj: LoadedProject, a: PlaytestScoreArgs): Record<string, unknown> {
  const size = a.size ?? 64;
  if (!Number.isInteger(size) || size < 8 || size > 256) {
    throw new CodedError("USAGE", "--size must be an integer 8..256");
  }
  if (typeof a.run !== "string" || !a.run || a.run.includes("..") || a.run.includes("/")) {
    throw new CodedError("USAGE", `--run must be a run folder name (got ${JSON.stringify(a.run)})`);
  }
  const refName = resolveReferenceName(proj, a.reference);
  const dir = join(dirname(proj.source), PLAYTEST_DIR, a.run);
  let files: string[];
  try {
    const st = statSync(dir);
    if (!st.isDirectory()) throw new Error("not a dir");
    files = readdirSync(dir).filter((f) => f.endsWith(".png")).sort();
  } catch {
    throw new CodedError("IO", `no playtest run "${a.run}" next to this project (want ${dir})`);
  }
  if (!files.length) throw new CodedError("USAGE", `playtest run "${a.run}" has no shot-*.png files`);
  const refRaw = (() => {
    const p = join(dirname(proj.source), "reference", refName);
    try {
      const d = decodePngGray(new Uint8Array(readFileSync(p)));
      return { gray: d.gray, w: d.w, h: d.h };
    } catch (e) {
      throw new CodedError("IO", `cannot read reference "${refName}": ${p} (${e instanceof Error ? e.message : String(e)})`);
    }
  })();
  let poses: Record<string, { pos: unknown; target: unknown }> = {};
  try {
    const meta = JSON.parse(readFileSync(join(dir, "path.json"), "utf8")) as { shots?: unknown };
    if (Array.isArray(meta.shots)) {
      for (const s of meta.shots as Array<{ name?: unknown; pos?: unknown; target?: unknown }>) {
        if (typeof s?.name === "string") poses[s.name] = { pos: s.pos, target: s.target };
      }
    }
  } catch { /* poses optional — scores stand alone */ }
  const grids: { name: string; gray: Uint8Array; w: number; h: number }[] = [];
  for (const f of files) {
    const p = join(dir, f);
    try {
      const d = decodePngGray(new Uint8Array(readFileSync(p)));
      grids.push({ name: f, gray: d.gray, w: d.w, h: d.h });
    } catch (e) {
      throw new CodedError("IO", `cannot decode shot ${p} as PNG (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  const scored = scorePlaytestRun(grids, refRaw);
  if (!scored) throw new CodedError("USAGE", `playtest run "${a.run}" has no scorable shots`);
  return {
    kind: "playtest-score",
    run: a.run, reference: refName, size,
    count: scored.count, mean: scored.mean,
    best: scored.best, worst: scored.worst,
    shots: scored.scores.map((score, i) => ({
      name: grids[i]!.name, score,
      pos: poses[grids[i]!.name]?.pos ?? null,
      target: poses[grids[i]!.name]?.target ?? null,
    })),
  };
}
