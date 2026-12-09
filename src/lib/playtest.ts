// E4 snapshot playtest: path + screenshot recording during EmBeeSim runs,
// one-click cordon-clipped playtest copies (no q3map2), and scoring recorded
// shots against the reference overlay (C3 heuristic, same math).
// The recorder is module state fed by the viewport play loop; the store
// mirrors arrays for reactivity (journal watches doc slices only, so the
// mirrors never pollute undo). Headless-safe: no window access at import.
import type { MapDoc } from "../types/entities";
import { brushBBox, entityAnchor, type V3 } from "./gizmo";
import { buildCordonDoc, type CordonBox } from "./cordon";
import { scoreOverlay } from "./overlayScore";

/** Project subfolder holding one folder per recorded run. */
export const PLAYTEST_DIR = "playtest";
/** Avatar path sample cadence + screenshot cadence + per-run shot cap. */
export const PLAYTEST_PATH_EVERY_MS = 500;
export const PLAYTEST_SHOT_EVERY_MS = 3000;
export const PLAYTEST_MAX_SHOTS = 400;

export interface PlaytestShot {
  name: string;
  at: number;
  pos: V3;
  target: V3;
  grid: Float64Array;
}

export interface PlaytestRunScore {
  count: number;
  mean: number;
  best: { index: number; name: string; score: number } | null;
  worst: { index: number; name: string; score: number } | null;
  scores: number[];
}

/** Unique run folder stem (timestamped, collision-free by construction). */
export function playtestRunStamp(now = Date.now()): string {
  return `run-${now.toString(36)}`;
}

/** Zero-padded shot filename: shot-001.png … */
export function playtestShotName(i: number): string {
  return `shot-${String(i + 1).padStart(3, "0")}.png`;
}

/**
 * Score recorded shot grids against the reference grid (same C3 math).
 * Null when there is nothing to score.
 */
export interface PlaytestShotGrid {
  name: string;
  gray: ArrayLike<number>;
  w: number;
  h: number;
}

export function scorePlaytestRun(
  shots: PlaytestShotGrid[],
  ref: { gray: ArrayLike<number>; w: number; h: number }
): PlaytestRunScore | null {
  if (!shots.length) return null;
  const scores = shots.map((s) => scoreOverlay(s.gray, s.w, s.h, ref.gray, ref.w, ref.h).score);
  let best = 0, worst = 0;
  for (let i = 1; i < scores.length; i++) {
    if (scores[i]! > scores[best]!) best = i;
    if (scores[i]! < scores[worst]!) worst = i;
  }
  const mean = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10;
  return {
    count: scores.length, mean,
    best: { index: best, name: shots[best]!.name, score: scores[best]! },
    worst: { index: worst, name: shots[worst]!.name, score: scores[worst]! },
    scores,
  };
}

/**
 * Bbox of the current selection (world brushes + entity anchors), or null
 * when nothing is selected (caller plays the whole map then).
 */
export function selectionBBox(
  mapDoc: MapDoc,
  worldIndices: number[],
  entityIds: string[]
): CordonBox | null {
  let min: V3 | null = null;
  let max: V3 | null = null;
  const eat = (p: V3) => {
    if (!min || !max) { min = [...p] as V3; max = [...p] as V3; return; }
    for (let a = 0; a < 3; a++) {
      if (p[a] < min[a]) min[a] = p[a];
      if (p[a] > max[a]) max[a] = p[a];
    }
  };
  for (const i of worldIndices) {
    const bb = brushBBox(mapDoc.worldBrushes[i]);
    if (!bb) continue;
    eat(bb.min); eat(bb.max);
  }
  for (const id of entityIds) {
    const e = mapDoc.entities.find((x) => x.id === id);
    if (!e) continue;
    const a = entityAnchor(e);
    if (a) eat(a);
    for (const b of e.brushes ?? []) {
      const bb = brushBBox(b);
      if (!bb) continue;
      eat(bb.min); eat(bb.max);
    }
  }
  if (!min || !max) return null;
  return { min, max };
}

export interface PlaytestCopyBuild {
  doc: MapDoc;
  label: string;
}

/** Cordon-clip the selection (or the whole map when empty) for instant play. */
export function buildPlaytestCopyDoc(
  mapDoc: MapDoc,
  worldIndices: number[],
  entityIds: string[]
): PlaytestCopyBuild {
  const box = selectionBBox(mapDoc, worldIndices, entityIds);
  if (!box) return { doc: mapDoc, label: "whole map" };
  const r = buildCordonDoc(mapDoc, box);
  return {
    doc: r.mapDoc,
    label: `selection (${r.worldKept + r.worldClipped} brushes, ${r.entities} entities)`,
  };
}

// ---------- Recorder (module state, fed by the viewport play loop) ----------

let runStamp = playtestRunStamp();
let path: V3[] = [];
let shots: PlaytestShot[] = [];
let lastPathAt = 0;
let lastShotAt = 0;
let stopped = false;
let capped = false;

/** Fresh run (sim start / reset): clears path + shots, mints a new stamp. */
export function startPlaytestRun(): void {
  runStamp = playtestRunStamp();
  path = [];
  shots = [];
  lastPathAt = 0;
  lastShotAt = 0;
  stopped = false;
  capped = false;
}

/** Sim exit: freeze the throttles, keep the data for scoring/saving. */
export function stopPlaytestRun(): void {
  stopped = true;
}

export function clearPlaytestRun(): void {
  startPlaytestRun();
  stopped = true;
}

export function getPlaytestPath(): V3[] {
  return path;
}

export function getPlaytestShots(): PlaytestShot[] {
  return shots;
}

export function getPlaytestRunStamp(): string {
  return runStamp;
}

/**
 * Record one play tick's avatar position (path samples every 500ms).
 * Returns whether the caller should mirror into the store.
 */
export function recordPlaytestSample(avatar: V3, active: boolean): { path: boolean } {
  if (stopped || !active) return { path: false };
  const now = Date.now();
  if (now - lastPathAt < PLAYTEST_PATH_EVERY_MS) return { path: false };
  lastPathAt = now;
  path = [...path, [...avatar] as V3];
  return { path: true };
}

/** A screenshot is due (3s cadence, cap not hit, run live). */
export function playtestShotDue(now = Date.now()): boolean {
  if (stopped || capped || shots.length >= PLAYTEST_MAX_SHOTS) return false;
  return now - lastShotAt >= PLAYTEST_SHOT_EVERY_MS;
}

export interface PlaytestFrame {
  gray: Float64Array;
  png: Uint8Array | null;
}

/**
 * Store one captured frame (grid for in-app scoring, PNG bytes for the run
 * folder). Null frames back the cadence off without recording. The caller
 * owns all canvas access, so this file stays DOM-free (headless-safe).
 */
export function recordPlaytestShot(
  frame: PlaytestFrame | null,
  camPos: V3,
  camTarget: V3,
  writeShot: ((name: string, png: Uint8Array) => void) | null
): boolean {
  if (stopped || capped || shots.length >= PLAYTEST_MAX_SHOTS) return false;
  lastShotAt = Date.now();
  if (!frame) return false;
  const name = playtestShotName(shots.length);
  shots = [...shots, { name, at: Date.now(), pos: [...camPos] as V3, target: [...camTarget] as V3, grid: frame.gray }];
  if (shots.length >= PLAYTEST_MAX_SHOTS) capped = true;
  if (writeShot && frame.png) {
    try { writeShot(name, frame.png); } catch { /* shot kept in memory; disk copy skipped */ }
  }
  return true;
}
