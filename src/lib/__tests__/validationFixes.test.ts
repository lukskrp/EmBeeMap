// One-click validation fixes: descriptor wiring + pure applier + store round-trip.
import { describe, expect, it } from "vitest";
import { createEmptyMap } from "../newmap";
import { createEmptySiege } from "../../types/siege";
import { validateProject, type IssueFix } from "../validation";
import { applyValidationFix, type FixSnapshot } from "../validationFixes";
import { createBoxBrush } from "../paint";
import { useProject } from "../../store";

function emptySnap(): FixSnapshot {
  return { mapDoc: createEmptyMap("fix", "empty"), presets: [] };
}

function worldDoc(pairs: [string, number][]): FixSnapshot {
  // world brushes each carrying one texture, `count` faces wide (box = 6 faces).
  const snap = emptySnap();
  for (const [tex, count] of pairs) {
    for (let k = 0; k < count; k++) {
      snap.mapDoc.worldBrushes.push(createBoxBrush([k * 64, 0, 0], [k * 64 + 32, 32, 32], tex));
    }
  }
  return snap;
}

describe("fix descriptors", () => {
  it("E1/E2/E5 carry fixes with dry-run previews", () => {
    const doc = createEmptyMap("e", "empty");
    const issues = validateProject(doc, createEmptySiege("e", "T1", "T2"));
    const e1 = issues.find((i) => i.code === "E1");
    expect(e1?.fix).toMatchObject({ kind: "add-intermission" });
    const e2 = issues.filter((i) => i.code === "E2");
    expect(e2.length).toBe(2);
    for (const i of e2) expect(i.fix?.kind).toBe("top-up-spawns");
    // E5 with entity payload
    doc.entities.push({
      id: "t_hack", classname: "trigger_once", origin: [0, 0, 48],
      fields: { classname: "trigger_once", origin: "0 0 48", target: "ghost" },
    });
    const e5 = validateProject(doc, createEmptySiege("e", "T1", "T2")).find((i) => i.code === "E5");
    expect(e5?.fix).toMatchObject({ kind: "clear-target", payload: { entityId: "t_hack" } });
  });

  it("E13/W107/E16 fixes preview counts and need paint", () => {
    const snap = worldDoc([["textures/gone/wall", 2]]); // 12 faces
    const doc = snap.mapDoc;
    const issues = validateProject(doc, createEmptySiege("e", "T1", "T2"));
    const e13 = issues.find((i) => i.code === "E13");
    expect(e13?.fix).toMatchObject({ kind: "repoint-faces", needsPaintTexture: true });
    expect(e13?.fix?.label).toContain("12 face");
  });
});

describe("applyValidationFix (pure)", () => {
  it("add-intermission drops the camera target", () => {
    const r = applyValidationFix(emptySnap(), { kind: "add-intermission", label: "x", preview: "y", payload: {} });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.mapDoc.entities.filter((e) => e.classname === "info_player_intermission")).toHaveLength(1);
    expect(r.applied).toMatch(/info_player_intermission/);
  });

  it("top-up-spawns fills to 16 continuing the row, errors when full", () => {
    const snap = emptySnap();
    snap.mapDoc.entities.push(
      { id: "s1", classname: "info_player_siegeteam1", origin: [-300, -350, 8], fields: { classname: "info_player_siegeteam1", origin: "-300 -350 8" } },
      { id: "s2", classname: "info_player_siegeteam1", origin: [-260, -350, 8], fields: { classname: "info_player_siegeteam1", origin: "-260 -350 8" } },
    );
    const fix: IssueFix = { kind: "top-up-spawns", label: "x", preview: "y", payload: { side: "1", want: 16 } };
    const r = applyValidationFix(snap, fix);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const spawns = r.snapshot.mapDoc.entities.filter((e) => e.classname === "info_player_siegeteam1");
    expect(spawns).toHaveLength(16);
    // continues the row: max existing x (-260) + 40, on the fresh row y=-440
    expect(spawns.map((e) => e.origin![0])).toContain(-220);
    const fresh = spawns.filter((e) => e.origin![1] === -440);
    expect(fresh).toHaveLength(14);
    expect(fresh.every((e) => e.origin![2] === 8)).toBe(true);
    // full roster refuses
    const full = applyValidationFix(r.snapshot, fix);
    expect(full.ok).toBe(false);
  });

  it("clear-target removes the key, errors when stale", () => {
    const snap = emptySnap();
    snap.mapDoc.entities.push({
      id: "t1", classname: "trigger_once", origin: [0, 0, 48],
      fields: { classname: "trigger_once", origin: "0 0 48", target: "ghost", targetname: "t" },
    });
    const fix: IssueFix = { kind: "clear-target", label: "x", preview: "y", payload: { entityId: "t1" } };
    const r = applyValidationFix(snap, fix);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const e = r.snapshot.mapDoc.entities.find((x) => x.id === "t1")!;
    expect(e.fields["target"]).toBeUndefined();
    expect(e.fields["targetname"]).toBe("t"); // siblings kept
    expect(applyValidationFix(r.snapshot, fix).ok).toBe(false); // stale
    expect(applyValidationFix(snap, { kind: "clear-target", label: "x", preview: "y", payload: { entityId: "nope" } }).ok).toBe(false);
  });

  it("repoint-faces swaps world + entity faces, needs paint", () => {
    const snap = worldDoc([["textures/gone/wall", 1]]);
    snap.mapDoc.entities.push({
      id: "e1", classname: "func_static", origin: [0, 0, 0],
      fields: { classname: "func_static", origin: "0 0 0" },
      brushes: [createBoxBrush([0, 0, 64], [32, 32, 96], "textures/gone/wall")],
    });
    const fix: IssueFix = { kind: "repoint-faces", label: "x", preview: "y", payload: { from: "textures/gone/wall" } };
    expect(applyValidationFix(snap, fix).ok).toBe(false); // no paint
    const r = applyValidationFix(snap, fix, { paintTexture: "textures/embeemap_starter/rock" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.applied).toContain("12 face"); // 6 world + 6 entity
    const all: string[] = [
      ...r.snapshot.mapDoc.worldBrushes.flatMap((b) => b.planes.map((p) => p.texture)),
      ...r.snapshot.mapDoc.entities.flatMap((e) => (e.brushes ?? []).flatMap((b) => b.planes.map((p) => p.texture))),
    ];
    expect(new Set(all)).toEqual(new Set(["textures/embeemap_starter/rock"]));
    expect(applyValidationFix(r.snapshot, fix, { paintTexture: "textures/embeemap_starter/rock" }).ok).toBe(false); // stale
  });

  it("retrigger-faces repaints to system/trigger", () => {
    const snap = emptySnap();
    snap.mapDoc.entities.push({
      id: "trig", classname: "trigger_once", origin: [0, 0, 48],
      fields: { classname: "trigger_once", origin: "0 0 48" },
      brushes: [createBoxBrush([0, 0, 0], [64, 64, 128], "textures/gone/wall")],
    });
    const fix: IssueFix = { kind: "retrigger-faces", label: "x", preview: "y", payload: { entityId: "trig" } };
    const r = applyValidationFix(snap, fix);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.applied).toContain("6 face");
    const texs = new Set(r.snapshot.mapDoc.entities[0].brushes![0].planes.map((p) => p.texture));
    expect(texs).toEqual(new Set(["system/trigger"]));
  });

  it("repoint-preset swaps the texture, needs paint", () => {
    const snap: FixSnapshot = {
      mapDoc: createEmptyMap("fix", "empty"),
      presets: [{ id: "pp", name: "P", category: "floor", textures: ["textures/gone/a", "textures/keep/b"], note: "", autoPack: true }],
    };
    const fix: IssueFix = { kind: "repoint-preset", label: "x", preview: "y", payload: { presetId: "pp", from: "textures/gone/a" } };
    expect(applyValidationFix(snap, fix).ok).toBe(false);
    const r = applyValidationFix(snap, fix, { paintTexture: "textures/embeemap_starter/rock" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.snapshot.presets[0].textures).toEqual(["textures/embeemap_starter/rock", "textures/keep/b"]);
    expect(applyValidationFix({ ...snap, presets: [{ ...snap.presets[0], id: "gone" }] }, fix, { paintTexture: "x" }).ok).toBe(false);
  });

  it("unknown kinds fail closed", () => {
    const r = applyValidationFix(emptySnap(), { kind: "nope" as unknown as IssueFix["kind"], label: "x", preview: "y", payload: {} });
    expect(r.ok).toBe(false);
  });
});

describe("applyIssueFix via store (journaled + undoable)", () => {
  it("top-up-spawns commits and undoes", () => {
    const st = () => useProject.getState();
    const before = st().mapDoc.entities.filter((e) => e.classname === "info_player_siegeteam1").length;
    const msg = st().applyIssueFix({ kind: "top-up-spawns", label: "top up", preview: "p", payload: { side: "1", want: 16 } });
    expect(msg).toMatch(/^Fixed:/);
    expect(st().mapDoc.entities.filter((e) => e.classname === "info_player_siegeteam1")).toHaveLength(16);
    st().undo();
    expect(st().mapDoc.entities.filter((e) => e.classname === "info_player_siegeteam1")).toHaveLength(before);
  });

  it("clear-target commits and undoes on a placed entity", () => {
    const st = () => useProject.getState();
    const id = st().placeEntityWithFields("trigger_once", [5000, 5000, 48], { target: "ghost-target" });
    const msg = st().applyIssueFix({ kind: "clear-target", label: "clear", preview: "p", payload: { entityId: id } });
    expect(msg).toMatch(/ghost-target/);
    expect(st().mapDoc.entities.find((e) => e.id === id)?.fields["target"]).toBeUndefined();
    st().undo(); // reverts the fix, not the placement
    expect(st().mapDoc.entities.find((e) => e.id === id)?.fields["target"]).toBe("ghost-target");
    st().undo(); // reverts the placement
    expect(st().mapDoc.entities.find((e) => e.id === id)).toBeUndefined();
  });

  it("repoint without armed paint refuses with guidance", () => {
    const st = () => useProject.getState();
    const prev = st().paintTexture;
    st().setPaintTexture(null);
    const msg = st().applyIssueFix({ kind: "repoint-faces", label: "x", preview: "y", needsPaintTexture: true, payload: { from: "a" } });
    expect(msg).toMatch(/Arm a paint texture/);
    st().setPaintTexture(prev);
  });
});
