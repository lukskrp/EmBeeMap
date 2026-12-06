import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import { brickDef } from "../bricks";
import { createBoxBrush } from "../paint";
import { brushBBox } from "../gizmo";

const S = () => useProject.getState();

function reset() {
  S().clearHistory();
  S().clearSelection();
  S().cancelCopy();
  S().cancelPlacement();
  S().setTool("select");
}

describe("copy stamp tool", () => {
  it("refuses to arm with an empty selection", () => {
    reset();
    expect(S().armCopy()).toBe(false);
    expect(S().copyGhost).toBeNull();
    expect(S().tool).toBe("select");
  });

  it("picks up the selection and switches to the copy tool", () => {
    reset();
    const id = S().placeEntity("light", [100, 200, 64]);
    S().selectMultiple([id]);
    expect(S().armCopy()).toBe(true);
    const ghost = useProject.getState().copyGhost!;
    expect(ghost.entities).toHaveLength(1);
    expect(ghost.worldBrushes).toHaveLength(0);
    expect(ghost.anchor).toEqual([100, 200, 64]);
    expect(useProject.getState().tool).toBe("copy");
    S().deleteEntity(id);
    reset();
  });

  it("stamps an entity clone at the drop with a fresh id (one undo step)", () => {
    reset();
    const id = S().placeEntity("light", [100, 200, 64]);
    S().selectMultiple([id]);
    S().armCopy();
    S().clearHistory();
    const base = useProject.getState().mapDoc.entities.length;
    S().stampCopy([300, 200, 64]);
    const after = useProject.getState();
    expect(after.mapDoc.entities).toHaveLength(base + 1);
    const clone = after.mapDoc.entities[after.mapDoc.entities.length - 1];
    expect(clone.origin).toEqual([300, 200, 64]);
    expect(clone.fields["origin"]).toBe("300 200 64");
    expect(clone.id).not.toBe(id);
    expect(after.selectedIds).toEqual([clone.id]);
    expect(after.undoDepth).toBe(1);
    after.undo();
    expect(useProject.getState().mapDoc.entities).toHaveLength(base);
    expect(useProject.getState().selectedIds).toHaveLength(0);
    S().deleteEntity(id);
    reset();
  });

  it("remaps targetnames so clones link each other, never the source", () => {
    reset();
    const a = S().placeEntityWithFields("trigger_once", [0, 0, 48], { targetname: "hack", target: "obj1" });
    const b = S().placeEntityWithFields("info_siege_objective", [0, 0, 140], { targetname: "obj1" });
    S().selectMultiple([a, b]);
    S().armCopy();
    S().stampCopy([1000, 0, 48]);
    const after = useProject.getState();
    const clones = after.mapDoc.entities.slice(-2);
    const [ca, cb] = clones;
    expect(ca.fields["targetname"]).not.toBe("hack");
    expect(cb.fields["targetname"]).not.toBe("obj1");
    expect(ca.fields["target"]).toBe(cb.fields["targetname"]); // link preserved between clones
    // source pair untouched
    const src = after.mapDoc.entities.filter((e) => e.id === a || e.id === b);
    expect(src.find((e) => e.id === a)?.fields["target"]).toBe("obj1");
    after.undo();
    S().deleteEntity(a);
    S().deleteEntity(b);
    reset();
  });

  it("stamps world brushes translated, tinted null, selected", () => {
    reset();
    S().addWorldBrush(createBoxBrush([0, 0, 0], [64, 64, 16], "test/copy"));
    const idx = useProject.getState().mapDoc.worldBrushes.length - 1;
    const base = idx + 1;
    S().toggleWorldBrush(idx, false);
    S().armCopy();
    S().stampCopy([500, 0, 8]); // anchor [32,32,8] → delta [468,-32,0]: stacks on the floor
    const after = useProject.getState();
    expect(after.mapDoc.worldBrushes).toHaveLength(base + 1);
    expect(brushBBox(after.mapDoc.worldBrushes[idx + 1])).toEqual({ min: [468, -32, 0], max: [532, 32, 16] });
    expect(after.brushTint[idx + 1] ?? null).toBeNull();
    expect(after.selectedWorld).toEqual([idx + 1]);
    after.undo();
    expect(useProject.getState().mapDoc.worldBrushes).toHaveLength(base);
    S().deleteWorldBrush(idx);
    reset();
  });

  it("stamps with yaw: rotates offsets, shifts facing, records provenance", () => {
    reset();
    const id = S().placeEntityWithFields("NPC_Stormtrooper", [0, 0, 64], { angle: "0" });
    S().selectMultiple([id]);
    S().armCopy();
    S().stampCopy([200, 0, 64], 90);
    const after = useProject.getState();
    const clone = after.mapDoc.entities[after.mapDoc.entities.length - 1];
    // anchor was the origin itself → stays, facing turns with the arrangement
    // (+24 NPC ground lift rides along through the copy)
    expect(clone.origin).toEqual([200, 0, 88]);
    expect(clone.fields["angle"]).toBe("90");
    expect(clone.fields["origin"]).toBe("200 0 88");
    after.undo();
    S().deleteEntity(id);
    reset();
  });

  it("marks yawed world-brick drops and keeps yaw through copy", () => {
    reset();
    const idxs = S().placeBrick(brickDef("wall"), [0, 0, 0], "textures/kenney/orange_wall", 90);
    expect(idxs).toHaveLength(1);
    expect(useProject.getState().brushSrc[idxs[0]]).toEqual({ brick: "wall", yaw: 90 });
    // yaw-0 drops still record the brick (for its label)
    const flat = S().placeBrick(brickDef("wall"), [600, 0, 0], "textures/kenney/orange_wall", 0);
    expect(useProject.getState().brushSrc[flat[0]]).toEqual({ brick: "wall", yaw: 0 });
    // copy preserves provenance with the new yaw added (stamped clear of the room)
    S().toggleWorldBrush(idxs[0], false);
    S().armCopy();
    S().stampCopy([0, 600, 128], 30);
    expect(useProject.getState().brushSrc[useProject.getState().mapDoc.worldBrushes.length - 1]).toEqual({ brick: "wall", yaw: 120 });
    useProject.getState().undo(); // drop the stamp
    // rigid: a corner drag translates the yawed wall instead of stretching it
    const w0 = brushBBox(useProject.getState().mapDoc.worldBrushes[idxs[0]])!;
    expect(w0.max[1] - w0.min[1]).toBeCloseTo(512, 5); // 90° wall spans Y
    S().toggleWorldBrush(idxs[0], false);
    S().resizeSelected([{ axis: 1, face: w0.max[1], delta: 64 }]);
    const moved = brushBBox(useProject.getState().mapDoc.worldBrushes[idxs[0]])!;
    expect(moved.min[1]).toBeCloseTo(w0.min[1] + 64, 5);
    expect(moved.max[1]).toBeCloseTo(w0.max[1] + 64, 5);
    expect(moved.max[1] - moved.min[1]).toBeCloseTo(w0.max[1] - w0.min[1], 5);
    S().undo();
    S().deleteWorldBrush(useProject.getState().mapDoc.worldBrushes.length - 1);
    S().deleteWorldBrush(useProject.getState().mapDoc.worldBrushes.length - 1);
    reset();
  });

  it("keeps mixed entity+brush offsets relative to the shared anchor", () => {
    reset();
    const eid = S().placeEntity("light", [0, 0, 64]);
    S().addWorldBrush(createBoxBrush([0, 0, 0], [64, 64, 16], "test/copy2"));
    const wi = useProject.getState().mapDoc.worldBrushes.length - 1;
    S().selectMultiple([eid]);
    S().toggleWorldBrush(wi, true);
    S().armCopy();
    const anchor = useProject.getState().copyGhost!.anchor;
    expect(anchor).toEqual([32, 32, 32]);
    S().stampCopy([132, 32, 32]); // +100 x
    const after = useProject.getState();
    const clone = after.mapDoc.entities[after.mapDoc.entities.length - 1];
    expect(clone.origin).toEqual([100, 0, 64]);
    const wb = brushBBox(after.mapDoc.worldBrushes[after.mapDoc.worldBrushes.length - 1])!;
    expect(wb.min[0]).toBe(100);
    after.undo();
    S().deleteEntity(eid);
    S().deleteWorldBrush(wi);
    reset();
  });

  it("blocks overlapping drops by default; the toggle allows them", () => {
    reset();
    expect(S().allowOverlap).toBe(false);
    // slab stacked exactly on the room floor: faces touch, allowed
    const a = S().placeBrick(brickDef("floor"), [0, 0, 0], "x");
    expect(a).toHaveLength(1);
    // the identical drop would sink 16u into it: blocked, no doc change, no history
    const depth = useProject.getState().undoDepth;
    const b = S().placeBrick(brickDef("floor"), [0, 0, 0], "x");
    expect(b).toEqual([]);
    expect(useProject.getState().mapDoc.worldBrushes).toHaveLength(6 + 1);
    expect(useProject.getState().toast?.text).toMatch(/overlap/);
    expect(useProject.getState().undoDepth).toBe(depth);
    // direct query agrees
    expect(S().wouldOverlap(createBoxBrush([0, 0, 16], [64, 64, 32], "x"))).toBe(false);
    expect(S().wouldOverlap(createBoxBrush([0, 0, -8], [64, 64, 8], "x"))).toBe(true);
    // opt in: the same drop goes through
    S().setAllowOverlap(true);
    expect(useProject.getState().allowOverlap).toBe(true);
    const c = S().placeBrick(brickDef("floor"), [0, 0, 0], "x");
    expect(c).toHaveLength(1);
    S().setAllowOverlap(false);
    S().undo();
    S().undo();
    expect(useProject.getState().mapDoc.worldBrushes).toHaveLength(6);
    reset();
  });

  it("snaps near-touching drops flush instead of hovering or blocking", () => {
    reset();
    // Wall dropped 4u outside the room's east wall (outer face x=1040) docks flush.
    const a = S().placeBrick(brickDef("wall"), [1300, 0, 0], "x");
    expect(a).toHaveLength(1);
    expect(brushBBox(S().mapDoc.worldBrushes[a[0]])).toEqual({ min: [1040, -8, 0], max: [1552, 8, 256] });
    // ...but a 28u interpenetration still blocks
    S().setAllowOverlap(false);
    const blocked = S().placeBrick(brickDef("wall"), [1268, 0, 0], "x");
    expect(blocked).toHaveLength(0);
    S().undo(); // remove the docked wall
    reset();
  });

  it("allowOverlap skips contact snap (legacy placement, grid snap still applies)", () => {
    reset();
    S().setAllowOverlap(true);
    // 4u above the floor: no contact magnet; the ever-present 8-grid still snaps
    const a = S().placeBrick(brickDef("floor"), [0, 0, 4], "x");
    expect(a).toHaveLength(1);
    expect(brushBBox(S().mapDoc.worldBrushes[a[0]])?.min).toEqual([-256, -256, 8]);
    S().undo();
    S().setAllowOverlap(false);
    reset();
  });

  it("toggles the overlap rule with persistence", () => {
    reset();
    expect(S().allowOverlap).toBe(false);
    S().setAllowOverlap(true);
    expect(useProject.getState().allowOverlap).toBe(true);
    S().setAllowOverlap(false);
    expect(useProject.getState().allowOverlap).toBe(false);
    reset();
  });

  it("leaving copy/place disarms (select never carries anything)", () => {
    reset();
    const id = S().placeEntity("light", [0, 0, 64]);
    S().selectMultiple([id]);
    S().armPlacement("light");
    expect(S().tool).toBe("place");
    S().setTool("select");
    expect(S().placeArmed).toBeNull();
    S().armCopy();
    expect(S().copyGhost).not.toBeNull();
    S().setTool("move");
    expect(S().copyGhost).toBeNull();
    expect(S().tool).toBe("move");
    S().deleteEntity(id);
    reset();
  });
});
