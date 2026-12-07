// Phase 3: saved stamps + mirroring. Pure fragment math plus store round-trips
// (save/place/undo, mirror duplicate, repeat-last-drop). Imports the real
// zustand store (headless-safe); each file gets fresh module state in vitest.
import { describe, expect, it } from "vitest";
import { useProject } from "../../store";
import { brickDef } from "../bricks";
import { createBoxBrush } from "../paint";
import { brushBBox } from "../gizmo";
import {
  buildStampPlacement, captureStampFragment, isStampRef, mirrorBrush, mirrorFragmentEntities,
  mirrorPoint, mirrorYaw, remapTargetnames, stampFootprint, stampIdFromRef, stampRef, uniqueStampName,
} from "../stamps";

const S = () => useProject.getState();

function reset() {
  S().clearHistory();
  S().clearSelection();
  S().cancelCopy();
  S().cancelPlacement();
  S().setTool("select");
}

function boxAt(x: number, y: number, z: number) {
  return createBoxBrush([x, y, z], [x + 64, y + 64, z + 32], "textures/embeemap_starter/rock");
}

describe("stamp fragments (pure)", () => {
  it("captures anchor/size from content", () => {
    const frag = captureStampFragment(
      [{ id: "l1", classname: "light", fields: { classname: "light", origin: "100 200 64" }, origin: [100, 200, 64] }],
      [boxAt(0, 0, 0)],
      [null]
    );
    expect(frag).not.toBeNull();
    expect(frag!.anchor).toEqual([50, 100, 32]);
    expect(stampFootprint(frag!)).toEqual([100, 200, 64]);
    expect(captureStampFragment([], [], [])).toBeNull();
  });

  it("places with contact rules, fresh ids, and remapped links", () => {
    const doc = { entities: [] as never[], worldBrushes: [] as never[] };
    const frag = captureStampFragment(
      [
        { id: "t0", classname: "trigger_once", fields: { classname: "trigger_once", origin: "0 0 48", targetname: "t", target: "o" }, origin: [0, 0, 48] as [number, number, number] },
        { id: "o0", classname: "info_siege_objective", fields: { classname: "info_siege_objective", origin: "0 0 140", targetname: "o" }, origin: [0, 0, 140] as [number, number, number] },
      ],
      [boxAt(0, 0, 0)],
      [null]
    )!;
    const taken = [{ id: "x", classname: "light", origin: [0, 0, 0] as [number, number, number], fields: { classname: "light", origin: "0 0 0", targetname: "t" } }];
    const r = buildStampPlacement(doc as never, false, frag, taken as never[], [1000, 1000, 70]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [trig, obj] = r.placement.entities;
    expect(trig.id).not.toBe(obj.id);
    expect(trig.fields["targetname"]).not.toBe("t");
    expect(trig.fields["target"]).toBe(obj.fields["targetname"]);
    expect(r.placement.worldBrushes).toHaveLength(1);
    // overlap blocks without allowOverlap (32u deep, past the 8u snap)
    const blocked = buildStampPlacement(
      { entities: [], worldBrushes: [boxAt(1000, 1000, 0)] } as never, false, frag, taken as never[], [1000, 1000, 70]);
    expect(blocked.ok).toBe(false);
    const forced = buildStampPlacement(
      { entities: [], worldBrushes: [boxAt(1000, 1000, 0)] } as never, true, frag, taken as never[], [1000, 1000, 70]);
    expect(forced.ok).toBe(true);
  });

  it("mirrors points, yaws, and brush winding", () => {
    expect(mirrorPoint([10, 20, 30], "x", 100)).toEqual([190, 20, 30]);
    expect(mirrorPoint([10, 20, 30], "y", 100)).toEqual([10, 180, 30]);
    expect(mirrorYaw(0, "x")).toBe(180);
    expect(mirrorYaw(90, "x")).toBe(90);
    expect(mirrorYaw(90, "y")).toBe(270);
    const b = mirrorBrush(boxAt(0, 0, 0), "x", 100);
    const bb = brushBBox(b)!;
    expect([bb.min[0], bb.max[0]]).toEqual([136, 200]); // 0..64 mirrored about x=100
    // double mirror restores the brush exactly
    const back = mirrorBrush(b, "x", 100);
    expect(back.planes).toEqual(boxAt(0, 0, 0).planes);
  });

  it("mirrors point entities fully, brush entities keep origin", () => {
    const [pt] = mirrorFragmentEntities(
      [{ classname: "light", fields: { classname: "light", angle: "90", origin: "10 0 64" } as Record<string, string>, origin: [10, 0, 64] as [number, number, number] }], "x", 100);
    expect(pt.origin).toEqual([190, 0, 64]);
    expect(pt.fields["angle"]).toBe("90"); // 180-90
    expect(pt.fields["origin"]).toBe("190 0 64");
    const [br] = mirrorFragmentEntities(
      [{ classname: "func_static", fields: { classname: "func_static", origin: "0 0 0" } as Record<string, string>, origin: [0, 0, 0] as [number, number, number], brushes: [boxAt(0, 0, 0)] }], "x", 100);
    expect(br.origin).toEqual([0, 0, 0]);
    const bb = brushBBox(br.brushes![0])!;
    expect([bb.min[0], bb.max[0]]).toEqual([136, 200]);
  });

  it("remaps targetnames with forward refs", () => {
    const { entities, stems } = remapTargetnames(
      [
        { classname: "a", fields: { targetname: "t", target: "o" } },
        { classname: "b", fields: { targetname: "o" } },
      ],
      [{ fields: { targetname: "t" } }],
      (() => { let n = 0; return () => `n${n++}`; })()
    );
    expect(entities[0].fields["targetname"]).not.toBe("t");
    expect(entities[0].fields["target"]).toBe(entities[1].fields["targetname"]);
    expect(stems.size).toBe(2);
  });

  it("names stamps uniquely and parses refs", () => {
    expect(uniqueStampName(["stamp", "stamp2"], "stamp")).toBe("stamp3");
    expect(uniqueStampName([], "  ")).toBe("stamp");
    expect(isStampRef("stamp:foo")).toBe(true);
    expect(isStampRef("kit:foo")).toBe(false);
    expect(stampIdFromRef("stamp:foo")).toBe("foo");
    expect(stampRef("foo")).toBe("stamp:foo");
  });
});

describe("stamps via store", () => {
  it("saves the selection, places it, and undoes", () => {
    reset();
    const ids = S().placeBrick(brickDef("floor"), [0, 0, 0], "textures/embeemap_starter/rock");
    expect(ids.length).toBeGreaterThan(0);
    S().toggleWorldBrush(ids[0], false);
    const eid = S().placeEntity("light", [32, 32, 128]);
    S().selectMultiple([eid]);
    const name = S().saveStamp("hut");
    expect(name).toBe("hut");
    expect(S().stamps["hut"].worldBrushes).toHaveLength(1);
    S().clearHistory();
    const before = S().mapDoc.entities.length;
    expect(S().placeStamp("hut", [2000, 2000, 0])).toBe(true);
    expect(S().mapDoc.entities.length).toBe(before + 1);
    expect(S().mapDoc.worldBrushes.length).toBeGreaterThan(ids.length);
    S().undo();
    expect(S().mapDoc.entities.length).toBe(before);
    S().deleteEntity(eid);
    S().deleteWorldBrush(ids[0]);
    S().deleteStamp("hut");
    reset();
  });

  it("saves a picked-up copy and repeats the last drop", () => {
    reset();
    const id = S().placeEntity("light", [100, 200, 64]);
    S().selectMultiple([id]);
    expect(S().armCopy()).toBe(true);
    const name = S().saveStamp();
    expect(name).toMatch(/^stamp/);
    expect(S().stamps[name!].entities).toHaveLength(1);
    // drop it, then repeat
    expect(S().placeStamp(name!, [3000, 3000, 64])).toBe(true);
    S().setLastDrop({ ref: `stamp:${name}`, texture: null });
    S().cancelPlacement();
    expect(S().repeatLastDrop()).toBe(true);
    expect(S().placeArmed).toBe(`stamp:${name}`);
    S().deleteEntity(id);
    S().deleteStamp(name!);
    reset();
  });

  it("mirror-copies the selection with fresh links", () => {
    reset();
    const t = S().placeEntityWithFields("trigger_once", [100, 0, 48], { targetname: "gate", target: "obj9" });
    const o = S().placeEntityWithFields("info_siege_objective", [100, 0, 140], { targetname: "obj9", objective: "1", side: "1" });
    S().selectMultiple([t, o]);
    const before = S().mapDoc.entities.length;
    expect(S().mirrorSelection("x")).toBe(true);
    expect(S().mapDoc.entities.length).toBe(before + 2);
    const copies = S().mapDoc.entities.slice(before);
    const trig = copies.find((e) => e.classname === "trigger_once")!;
    const obj = copies.find((e) => e.classname === "info_siege_objective")!;
    expect(trig.fields["targetname"]).not.toBe("gate");
    expect(trig.fields["target"]).toBe(obj.fields["targetname"]);
    S().undo();
    expect(S().mapDoc.entities.length).toBe(before);
    S().deleteEntity(t);
    S().deleteEntity(o);
    reset();
  });
});
