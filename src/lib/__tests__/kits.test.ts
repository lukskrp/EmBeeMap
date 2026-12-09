// Objective kits: pre-linked entity sets, unique stems, and end-to-end sim chains.
// Each kit must complete in the headless sim exactly as EmBeeSim would run it.
import { describe, expect, it } from "vitest";
import {
  buildKit, isKitRef, KIT_DEFS, kitBase, kitDef, kitIdFromRef, kitRef, uniqueStem,
  type KitId
} from "../kits";
import { SimEngine, type SimEvent } from "../sim";
import type { EntityInstance } from "../../types/entities";

const docOf = (entities: EntityInstance[]) => ({ mapName: "t", worldspawn: {}, worldBrushes: [], entities, waypoints: { nodes: [] } });

function engineFor(events: SimEvent[], indexBySide: Partial<Record<1 | 2, number[]>> = { 1: [1, 2, 3] }) {
  return new SimEngine(
    (e) => events.push(e),
    (side, index) => (indexBySide[side] ?? []).includes(index)
      ? { goalname: `obj${index}`, message_team1: `done ${index}`, message_team2: `enemy ${index}` }
      : undefined);
}

describe("objective kits", () => {
  it("stems stay unique across drops", () => {
    expect(uniqueStem([], "hack")).toBe("hack");
    const { entities } = buildKit("hack-terminal", [0, 0, 0], { stem: "hack", side: 1 });
    expect(uniqueStem(entities, "hack")).toBe("hack2");
    const more = buildKit("hack-terminal", [0, 0, 0], { stem: "hack2", side: 1 });
    expect(uniqueStem([...entities, ...more.entities], "hack")).toBe("hack3");
  });

  it("round-trips kit refs", () => {
    for (const k of KIT_DEFS) {
      expect(isKitRef(kitRef(k.id))).toBe(true);
      expect(kitIdFromRef(kitRef(k.id))).toBe(k.id);
      expect(kitDef(k.id).footprint.length).toBe(3);
    }
    expect(isKitRef("light")).toBe(false);
    expect(isKitRef(null)).toBe(false);
    expect(kitIdFromRef("kit:nope")).toBeNull();
    expect(kitBase("hack-terminal")).toBe("hack");
  });

  it("hack terminal: trigger target completes the objective", () => {
    const events: SimEvent[] = [];
    const eng = engineFor(events);
    const { entities, groupName } = buildKit("hack-terminal", [0, 0, 64], { stem: "hack", side: 1 });
    expect(groupName).toBe("Hack hack");
    expect(entities).toHaveLength(3);
    const trig = entities.find((e) => e.classname === "trigger_once")!;
    expect(trig.fields["spawnflags"]).toBe("4"); // USE_BUTTON
    expect(trig.fields["usetime"]).toBe("5000");
    const obj = entities.find((e) => e.classname === "info_siege_objective")!;
    expect(trig.fields["target"]).toBe(obj.fields["targetname"]);
    const doc = docOf(entities);
    eng.fireTargetname(doc, trig.fields["target"]!, 1);
    expect(events).toContainEqual({ kind: "objective", side: 1, index: 1, done: true });
    expect(events).toContainEqual({ kind: "message", text: "done 1" });
  });

  it("capture point: single Team capture completes, defenders recap fires the decomplete", () => {    const events: SimEvent[] = [];
    const eng = engineFor(events);
    const { entities } = buildKit("capture-point", [0, 0, 0], { stem: "cap", side: 2 });
    expect(entities).toHaveLength(4);
    const trig = entities.find((e) => e.classname === "trigger_capture")!;
    const counter = entities.find((e) => e.classname === "target_counter")!;
    const decomp = entities.find((e) => e.classname === "info_siege_decomplete")!;
    // Attack/defend wiring: only the owning side's captures tick the counter (target3),
    // defender recaps fire the decomplete (target4), generic target stays empty.
    expect(trig.fields["target3"]).toBe(counter.fields["targetname"]);
    expect(trig.fields["target4"]).toBe(decomp.fields["targetname"]);
    expect(trig.fields["target"] ?? "").toBe("");
    expect(trig.fields["usetime"]).toBe("5000");
    expect(counter.fields["count"]).toBe("1");
    const doc = docOf(entities);
    const objectives = () => events.filter((e) => e.kind === "objective");
    eng.fireTargetname(doc, counter.fields["targetname"]!, 2);
    expect(objectives()).toContainEqual({ kind: "objective", side: 2, index: 2, done: true });
  });

  it("kit brush entities carry world-origin origins (this q3map2 build offsets by +origin)", () => {
    for (const kit of ["hack-terminal", "capture-point", "payload-checkpoint"] as const) {
      const { entities } = buildKit(kit, [100, 200, 8], { stem: "o", side: 1 });
      for (const e of entities) {
        if (e.brushes?.length) {
          expect(e.origin).toEqual([0, 0, 0]);
          expect(e.fields["origin"]).toBe("0 0 0");
        }
      }
    }
  });

  it("payload checkpoint: trigger extends time and completes the objective", () => {
    const events: SimEvent[] = [];
    const eng = engineFor(events);
    const { entities } = buildKit("payload-checkpoint", [0, 0, 0], { stem: "check", side: 1 });
    expect(entities).toHaveLength(4);
    const trig = entities.find((e) => e.classname === "trigger_once")!;
    const extend = entities.find((e) => e.classname === "target_extend_time")!;
    expect(trig.fields["target"]).toBe(extend.fields["targetname"]);
    expect(extend.fields["timeToAdd"]).toBe("30");
    const marker = entities.find((e) => e.classname === "info_payload_checkpoint")!;
    expect(marker.fields["timeToAdd"]).toBe("30");
    expect(marker.fields["message"]).toContain("+30s");
    const doc = docOf(entities);
    eng.fireTargetname(doc, trig.fields["target"]!, 1);
    expect(events).toContainEqual({ kind: "timeAdd", seconds: 30 });
    expect(events).toContainEqual({ kind: "objective", side: 1, index: 3, done: true });
  });

  it("kit targetnames never collide with the live map", () => {
    const kits: KitId[] = ["hack-terminal", "capture-point", "payload-checkpoint"];
    let entities: EntityInstance[] = [];
    for (const k of kits) {
      const stem = uniqueStem(entities, kitBase(k));
      entities = [...entities, ...buildKit(k, [0, 0, 0], { stem, side: 1 }).entities];
    }
    const names = entities.map((e) => e.fields["targetname"]).filter(Boolean);
    expect(new Set(names).size).toBe(names.length);
    // every target (incl. team-split capture targets) resolves to a live targetname
    const live = new Set(names);
    for (const e of entities) {
      for (const k of ["target", "target3", "target4"]) {
        if (e.fields[k]) expect(live.has(e.fields[k]), `${e.classname} ${k} dangles`).toBe(true);
      }
    }
  });
});
