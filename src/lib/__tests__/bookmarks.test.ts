// C2 camera bookmarks: normalize/add/delete, store save-go-cycle, and
// neutrality (no validation codes, no .map export leakage).
import { describe, expect, it } from "vitest";
import {
  MAX_BOOKMARKS,
  addBookmark,
  deleteBookmark,
  nextBookmarkName,
  normalizeBookmarks,
} from "../bookmarks";
import { serializeMap } from "../mapParser";
import { validateProject } from "../validation";
import { useProject } from "../../store";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { reportCameraPose } from "../cameraRig";

const V = (x: number, y: number, z: number): [number, number, number] => [x, y, z];

describe("camera bookmarks", () => {
  it("normalizes loads: missing, garbage, and bad entries", () => {
    expect(normalizeBookmarks(undefined)).toEqual([]);
    expect(normalizeBookmarks(null)).toEqual([]);
    expect(normalizeBookmarks({})).toEqual([]);
    expect(normalizeBookmarks([
      { name: "Base", pos: [0, 0, 64], target: [0, 0, 0] },
      { name: "  ", pos: [0, 0, 0], target: [0, 0, 0] },
      { name: "Bad", pos: [0, 0], target: [0, 0, 0] },
      { name: 7, pos: [0, 0, 0], target: [0, 0, 0] },
      "nope",
    ])).toEqual([{ name: "Base", pos: [0, 0, 64], target: [0, 0, 0] }]);
  });

  it("auto-names gap-tolerantly and suffixes duplicates", () => {
    expect(nextBookmarkName([])).toBe("View");
    expect(nextBookmarkName([{ name: "View", pos: V(0, 0, 0), target: V(0, 0, 0) }])).toBe("View 2");
    const r = addBookmark([], "", V(1, 2, 3), V(0, 0, 0));
    expect(r.name).toBe("View");
    const r2 = addBookmark(r.list, "View", V(0, 0, 0), V(0, 0, 0));
    expect(r2.name).toBe("View 2");
    const r3 = addBookmark(r2.list, "  Base  ", V(0, 0, 0), V(0, 0, 0));
    expect(r3.name).toBe("Base");
    expect(deleteBookmark(r3.list, "View")).toHaveLength(2);
    expect(deleteBookmark(r3.list, "nope")).toHaveLength(3);
  });

  it("refuses past the cap without touching the list", () => {
    let list = normalizeBookmarks([]);
    for (let i = 0; i < MAX_BOOKMARKS; i++) {
      list = addBookmark(list, `V${i}`, V(i, 0, 0), V(0, 0, 0)).list;
    }
    expect(list).toHaveLength(MAX_BOOKMARKS);
    const r = addBookmark(list, "One more", V(0, 0, 0), V(0, 0, 0));
    expect(r.name).toBeNull();
    expect(r.list).toHaveLength(MAX_BOOKMARKS);
  });

  it("store saves, cycles, goes, and deletes (fallback framing headless)", () => {
    const st = () => useProject.getState();
    const blank = () => ({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: createEmptyMap("bkm", "empty"),
      siege: createEmptySiege("bkm", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
    } as never);
    st().loadProject(blank());
    expect(st().mapDoc.cameraBookmarks).toEqual([]);
    // distinct live poses (headless tests drive the feed directly)
    reportCameraPose([10, 20, 30], [0, 0, 0]);
    st().saveCameraBookmark();
    reportCameraPose([40, 50, 60], [1, 2, 3]);
    st().saveCameraBookmark("Base");
    expect((st().mapDoc.cameraBookmarks ?? []).map((b) => b.name)).toEqual(["View", "Base"]);
    // go-to jumps the camera to the exact stored pose
    st().gotoCameraBookmark("Base");
    const jump = st().cameraJump;
    expect(jump).not.toBeNull();
    expect(jump!.pos).toEqual((st().mapDoc.cameraBookmarks ?? [])[1].pos);
    expect(jump!.target).toEqual((st().mapDoc.cameraBookmarks ?? [])[1].target);
    // cycle walks in order and wraps
    st().cycleCameraBookmark();
    const first = st().cameraJump;
    st().cycleCameraBookmark();
    const second = st().cameraJump;
    expect(first!.pos).not.toEqual(second!.pos);
    st().cycleCameraBookmark();
    expect(st().cameraJump!.pos).toEqual(first!.pos);
    st().deleteCameraBookmark("View");
    expect((st().mapDoc.cameraBookmarks ?? []).map((b) => b.name)).toEqual(["Base"]);
    st().loadProject(blank());
  });

  it("restores bookmarks from old-shaped project files", () => {
    const st = () => useProject.getState();
    const doc = createEmptyMap("bkmload", "empty") as unknown as Record<string, unknown>;
    doc["cameraBookmarks"] = [
      { name: "A", pos: [10, 20, 30], target: [0, 0, 0] },
      { name: "", pos: [0, 0, 0], target: [0, 0, 0] },
    ];
    st().loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: doc, siege: createEmptySiege("bkmload", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
    } as never);
    expect(st().mapDoc.cameraBookmarks).toEqual([{ name: "A", pos: [10, 20, 30], target: [0, 0, 0] }]);
    st().loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: createEmptyMap("bkmload2", "empty"), siege: createEmptySiege("bkmload2", "T1", "T2"),
      teamConfigs: {}, icarusScripts: [], presets: [],
    } as never);
  });

  it("bookmarks are validation- and export-neutral", () => {
    const siege = createEmptySiege("w", "Team1", "Team2");
    const bare = { ...createEmptyMap("w", "empty"), worldBrushes: [] };
    const marked = { ...bare, cameraBookmarks: [{ name: "V", pos: V(1, 2, 3), target: V(0, 0, 0) }] };
    expect(validateProject(marked, siege).map((i) => i.code).sort())
      .toEqual(validateProject(bare, siege).map((i) => i.code).sort());
    expect(serializeMap(marked)).toBe(serializeMap(bare));
  });
});
