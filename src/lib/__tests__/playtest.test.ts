// E4 playtest: run scoring, selection bbox, copy-doc building.
import { describe, expect, it } from "vitest";
import {
  buildPlaytestCopyDoc,
  clearPlaytestRun,
  getPlaytestPath,
  getPlaytestShots,
  playtestRunStamp,
  playtestShotDue,
  playtestShotName,
  recordPlaytestSample,
  recordPlaytestShot,
  scorePlaytestRun,
  selectionBBox,
  startPlaytestRun,
} from "../playtest";
import { createEmptyMap } from "../newmap";
import { SCORE_GRID } from "../overlayScore";

function barGrid(w: number, _h: number, x0: number, x1: number, size = SCORE_GRID): Float64Array {
  const out = new Float64Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const wx = Math.floor((x + 0.5) * (w / size));
      out[y * size + x] = wx >= x0 && wx < x1 ? 255 : 0;
    }
  }
  return out;
}

describe("playtest scoring", () => {
  it("names runs and shots safely", () => {
    expect(playtestRunStamp(0)).toBe("run-0");
    expect(playtestShotName(0)).toBe("shot-001.png");
    expect(playtestShotName(399)).toBe("shot-400.png");
  });

  it("scores identical runs 100 and shifted runs lower", () => {
    const ref = { gray: barGrid(320, 200, 100, 140), w: SCORE_GRID, h: SCORE_GRID };
    const shots = [
      { name: "shot-001.png", gray: barGrid(320, 200, 100, 140), w: SCORE_GRID, h: SCORE_GRID },
      { name: "shot-002.png", gray: barGrid(320, 200, 148, 188), w: SCORE_GRID, h: SCORE_GRID },
    ];
    const r = scorePlaytestRun(shots, ref);
    expect(r).not.toBeNull();
    expect(r!.count).toBe(2);
    expect(r!.best!.name).toBe("shot-001.png");
    expect(r!.best!.score).toBe(100);
    expect(r!.worst!.name).toBe("shot-002.png");
    expect(r!.worst!.score).toBeLessThan(100);
    expect(r!.mean).toBeGreaterThan(0);
    expect(r!.mean).toBeLessThan(100);
    expect(scorePlaytestRun([], ref)).toBeNull();
  });
});

describe("playtest copy doc", () => {
  it("returns null bbox when nothing is selected", () => {
    const doc = createEmptyMap("pt", "empty");
    expect(selectionBBox(doc, [], [])).toBeNull();
    const whole = buildPlaytestCopyDoc(doc, [], []);
    expect(whole.doc).toBe(doc);
    expect(whole.label).toBe("whole map");
  });

  it("clips the selection and reports stats", () => {
    const doc = createEmptyMap("pt", "duel");
    const box = selectionBBox(doc, [0], []);
    expect(box).not.toBeNull();
    const { doc: clipped, label } = buildPlaytestCopyDoc(doc, [0], []);
    expect(clipped.worldBrushes.length).toBeLessThanOrEqual(doc.worldBrushes.length);
    expect(clipped.worldBrushes.length).toBeGreaterThan(0);
    expect(label).toMatch(/brushes/);
    // bookmarks survive the clip (return-to-view still works)
    expect(clipped.cameraBookmarks).toEqual([]);
  });
});

describe("playtest recorder", () => {
  it("samples the path on cadence and drops stale runs", () => {
    startPlaytestRun();
    expect(getPlaytestPath()).toEqual([]);
    expect(getPlaytestShots()).toEqual([]);
    expect(recordPlaytestSample([1, 2, 3], true)).toEqual({ path: true });
    expect(recordPlaytestSample([4, 5, 6], true)).toEqual({ path: false }); // throttled
    expect(recordPlaytestSample([7, 8, 9], false)).toEqual({ path: false }); // inactive
    expect(getPlaytestPath()).toEqual([[1, 2, 3]]);
    clearPlaytestRun();
    expect(getPlaytestPath()).toEqual([]);
    // cleared runs stay stopped until the next start
    expect(recordPlaytestSample([1, 2, 3], true)).toEqual({ path: false });
    startPlaytestRun();
  });

  it("banks screenshots on cadence with an in-memory fallback", () => {
    startPlaytestRun();
    expect(playtestShotDue()).toBe(true); // fresh run: cadence elapsed
    // null frame: backed off, nothing banked
    expect(recordPlaytestShot(null, [0, 0, 0], [0, 0, 0], null)).toBe(false);
    expect(playtestShotDue()).toBe(false);
    expect(getPlaytestShots()).toEqual([]);
    // direct record path (the viewport gates on playtestShotDue): grid + writeShot fire
    const gray = new Float64Array(64 * 64).fill(128);
    const wrote: string[] = [];
    expect(recordPlaytestShot(
      { gray, png: new Uint8Array([9]) },
      [1, 2, 3], [0, 0, 0],
      (name, bytes) => { wrote.push(`${name}:${bytes.length}`); }
    )).toBe(true);
    expect(getPlaytestShots()).toHaveLength(1);
    expect(getPlaytestShots()[0]).toMatchObject({ name: "shot-001.png", pos: [1, 2, 3], target: [0, 0, 0] });
    expect(wrote).toEqual(["shot-001.png:1"]);
    expect(playtestShotDue()).toBe(false); // just banked
    clearPlaytestRun();
    expect(getPlaytestShots()).toEqual([]);
  });
});
