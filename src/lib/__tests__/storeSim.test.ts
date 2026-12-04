// Phase-4 play state: Play Here starts, pause/resume/dirty cycle, reset clears flags.
// Imports the real zustand store (no DOM needed — all deps are headless-safe).
import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import { brushBBox } from "../gizmo";
import { createBoxBrush } from "../paint";

describe("sim play state (Phase 4)", () => {
  it("Play Here starts the avatar above the given spawn, side kept", () => {
    const st = useProject.getState();
    const spawn = st.mapDoc.entities.find((e) => e.classname === "info_player_siegeteam1");
    expect(spawn?.origin).toBeDefined();
    st.simStartAt(spawn!.origin!);
    const sim = useProject.getState().sim;
    expect(sim.playing).toBe(true);
    expect(sim.paused).toBe(false);
    expect(sim.dirty).toBe(false);
    expect(sim.avatar).toEqual([spawn!.origin![0], spawn!.origin![1], spawn!.origin![2] + 40]);
    expect(sim.messages[0]).toMatch(/here/);
    st.simStop();
    expect(useProject.getState().sim.playing).toBe(false);
  });

  it("pause/resume/dirty cycle and reset clears flags", () => {
    const st = useProject.getState();
    st.simStart(1);
    expect(useProject.getState().sim.paused).toBe(false);
    st.simPause();
    expect(useProject.getState().sim.paused).toBe(true);
    st.simPause(); // idempotent
    expect(useProject.getState().sim.paused).toBe(true);
    st.simResume();
    expect(useProject.getState().sim.paused).toBe(false);
    st.simMarkDirty();
    expect(useProject.getState().sim.dirty).toBe(true);
    st.simResetPlay();
    const sim = useProject.getState().sim;
    expect(sim.playing).toBe(true);
    expect(sim.paused).toBe(false);
    expect(sim.dirty).toBe(false);
    st.simStop();
  });

  it("side switch restarts clean (no pause/dirty carried over)", () => {
    const st = useProject.getState();
    st.simStart(1);
    st.simPause();
    st.simMarkDirty();
    st.simStart(2);
    const sim = useProject.getState().sim;
    expect(sim.side).toBe(2);
    expect(sim.paused).toBe(false);
    expect(sim.dirty).toBe(false);
    st.simStop();
  });
});

describe("world brush selection (item 2)", () => {
  it("selects world brushes, unified with entity selection", () => {
    const st = useProject.getState();
    expect(st.mapDoc.worldBrushes.length).toBeGreaterThan(0);
    st.toggleWorldBrush(0, false);
    let s = useProject.getState();
    expect(s.selectedWorld).toEqual([0]);
    expect(s.selectedIds).toEqual([]);
    st.toggleWorldBrush(1, true);
    expect(useProject.getState().selectedWorld).toEqual([0, 1]);
    st.toggleWorldBrush(0, true);
    expect(useProject.getState().selectedWorld).toEqual([1]);
    // plain entity click clears world selection
    const eid = s.mapDoc.entities[0].id;
    st.toggleSelected(eid, false);
    s = useProject.getState();
    expect(s.selectedIds).toEqual([eid]);
    expect(s.selectedWorld).toEqual([]);
    // plain world click clears entity selection
    st.toggleWorldBrush(2, false);
    s = useProject.getState();
    expect(s.selectedWorld).toEqual([2]);
    expect(s.selectedIds).toEqual([]);
    st.clearSelection();
  });

  it("moves selected world brushes with the gizmo math", () => {
    const st = useProject.getState();
    const before = st.mapDoc.worldBrushes[0].planes[0].p1[0];
    st.toggleWorldBrush(0, false);
    st.moveSelected([8, 0, 0]);
    const after = useProject.getState();
    expect(after.mapDoc.worldBrushes[0].planes[0].p1[0]).toBe(before + 8);
    // unselected brushes untouched
    expect(after.mapDoc.worldBrushes[1].planes[0].p1[0]).toBe(
      st.mapDoc.worldBrushes[1].planes[0].p1[0]);
    st.clearSelection();
  });

  it("deletes with index fix-up and duplicates as deep copies", () => {
    const st = useProject.getState();
    const count = st.mapDoc.worldBrushes.length;
    st.toggleWorldBrush(0, true);
    st.toggleWorldBrush(1, true);
    st.deleteWorldBrush(0);
    let s = useProject.getState();
    expect(s.mapDoc.worldBrushes).toHaveLength(count - 1);
    expect(s.selectedWorld).toEqual([0]); // old index 1 shifted down
    const ni = st.duplicateWorldBrush(0);
    s = useProject.getState();
    expect(ni).toBe(count - 1);
    expect(s.mapDoc.worldBrushes).toHaveLength(count);
    expect(s.selectedWorld).toEqual([ni]);
    // deep copy: different plane array identities, same values
    expect(s.mapDoc.worldBrushes[ni].planes[0].p1).not.toBe(
      s.mapDoc.worldBrushes[0].planes[0].p1);
    expect(s.mapDoc.worldBrushes[ni].planes[0].p1).toEqual(
      s.mapDoc.worldBrushes[0].planes[0].p1);
    expect(st.duplicateWorldBrush(999)).toBe(-1);
    st.clearSelection();
    st.clearHistory();
  });
});

describe("undo / redo journal", () => {
  it("drops, undoes, redoes a placement", () => {
    const st = useProject.getState();
    st.clearHistory();
    const before = st.mapDoc.entities.length;
    const id = st.placeEntity("light", [10, 20, 30]);
    expect(useProject.getState().mapDoc.entities.length).toBe(before + 1);
    expect(useProject.getState().undoDepth).toBeGreaterThan(0);
    st.undo();
    const s2 = useProject.getState();
    expect(s2.mapDoc.entities.length).toBe(before);
    expect(s2.mapDoc.entities.some((e) => e.id === id)).toBe(false);
    expect(s2.redoDepth).toBeGreaterThan(0);
    expect(s2.selectedIds).toEqual([]); // selection cleared (entity may be gone)
    st.redo();
    const s3 = useProject.getState();
    expect(s3.mapDoc.entities.length).toBe(before + 1);
    expect(s3.mapDoc.entities.some((e) => e.id === id)).toBe(true);
    // cleanup: undo again so later tests start clean
    st.undo();
    expect(useProject.getState().mapDoc.entities.length).toBe(before);
    st.clearHistory();
    st.clearSelection();
  });

  it("a new edit clears the redo stack", () => {
    const st = useProject.getState();
    st.clearHistory();
    const before = st.mapDoc.entities.length;
    st.placeEntity("light", [0, 0, 0]);
    st.undo();
    expect(useProject.getState().redoDepth).toBeGreaterThan(0);
    st.placeEntity("light", [1, 1, 1]);
    expect(useProject.getState().redoDepth).toBe(0);
    st.undo();
    st.undo();
    expect(useProject.getState().mapDoc.entities.length).toBe(before);
    st.clearHistory();
    st.clearSelection();
  });

  it("moves undo back to the pre-drag origin", () => {
    const st = useProject.getState();
    const id = st.placeEntity("light", [0, 0, 64]);
    st.clearHistory();
    st.selectMultiple([id]);
    st.moveSelected([8, 16, 0]);
    expect(useProject.getState().mapDoc.entities.find((e) => e.id === id)?.origin).toEqual([8, 16, 64]);
    st.undo();
    expect(useProject.getState().mapDoc.entities.find((e) => e.id === id)?.origin).toEqual([0, 0, 64]);
    st.redo();
    expect(useProject.getState().mapDoc.entities.find((e) => e.id === id)?.origin).toEqual([8, 16, 64]);
    st.undo();
    st.deleteEntity(id);
    st.clearHistory();
    st.clearSelection();
  });

  it("collapses a typing burst into one undo step", () => {    const st = useProject.getState();
    const id = st.placeEntity("light", [0, 0, 64]);
    st.clearHistory();
    st.updateEntityField(id, "targetname", "a");
    st.updateEntityField(id, "targetname", "ab");
    st.updateEntityField(id, "targetname", "abc");
    expect(useProject.getState().undoDepth).toBe(1);
    st.undo();
    expect(useProject.getState().mapDoc.entities.find((e) => e.id === id)?.fields["targetname"]).toBeUndefined();
    st.deleteEntity(id);
    st.clearHistory();
    st.clearSelection();
  });
});

describe("resizeSelected (corner handles)", () => {
  it("expands a room: walls translate, slabs stretch, interiors hold", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.clearSelection();
    // self-contained room: floor slab + thin +x wall (+junk far away is untouched)
    st.addWorldBrush(createBoxBrush([-100, -100, 0], [100, 100, 16], "test/floor"));
    st.addWorldBrush(createBoxBrush([100, -100, 0], [116, 100, 128], "test/wall"));
    st.addWorldBrush(createBoxBrush([5000, 5000, 0], [5100, 5100, 64], "test/far"));
    st.clearHistory();
    const at = () => useProject.getState().mapDoc.worldBrushes;
    const fi = at().findIndex((b) => b.planes[0]?.texture === "test/floor");
    const wi = at().findIndex((b) => b.planes[0]?.texture === "test/wall");
    expect(fi).toBeGreaterThanOrEqual(0);
    expect(wi).toBeGreaterThanOrEqual(0);
    const before = JSON.stringify(at());
    st.toggleWorldBrush(fi, false);
    st.toggleWorldBrush(wi, true);
    st.resizeSelected([{ axis: 0, face: 116, delta: 64 }]);
    const after = useProject.getState().mapDoc.worldBrushes;
    // floor stretched only on +x (min untouched, max follows the moved wall)
    expect(brushBBox(after[fi])?.min).toEqual([-100, -100, 0]);
    expect(brushBBox(after[fi])?.max).toEqual([180, 100, 16]);
    // wall translated rigidly: same thickness, shifted +64
    expect(brushBBox(after[wi])?.min).toEqual([164, -100, 0]);
    expect(brushBBox(after[wi])?.max).toEqual([180, 100, 128]);
    // far junk untouched
    const gi = after.findIndex((b) => b.planes[0]?.texture === "test/far");
    expect(brushBBox(after[gi])).toEqual({ min: [5000, 5000, 0], max: [5100, 5100, 64] });
    expect(JSON.stringify(after)).not.toBe(before);
    st.undo(); // single undo step restores the room
    expect(JSON.stringify(useProject.getState().mapDoc.worldBrushes)).toBe(before);
    // cleanup own brushes (desc order — indices shift)
    for (const i of [gi, wi, fi].sort((a, b) => b - a)) useProject.getState().deleteWorldBrush(i);
    st.clearHistory();
    st.clearSelection();
  });

  it("rejects degenerate resizes as a no-op", () => {
    const st = useProject.getState();
    st.clearHistory();
    st.toggleWorldBrush(0, false);
    const before = JSON.stringify(st.mapDoc.worldBrushes);
    st.resizeSelected([{ axis: 0, face: 512, delta: -2000 }]);
    expect(JSON.stringify(useProject.getState().mapDoc.worldBrushes)).toBe(before);
    expect(useProject.getState().undoDepth).toBe(0);
    st.clearSelection();
  });
});
