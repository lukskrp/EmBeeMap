import { describe, expect, it } from "vitest";
import { pointInBrush, pushOut, resolvePath, SimEngine, type SimEvent } from "../sim";
import { createBoxBrush } from "../paint";
import { NPC_ROSTER } from "../npcRoster";
import { getEntityDef } from "../registry";
import { validateProject } from "../validation";
import { assetIndex } from "../assets";
import type { EntityInstance } from "../../types/entities";

let n = 0;
const ent = (classname: string, fields: Record<string, string> = {}): EntityInstance => {
  const o = fields["origin"]?.split(/\s+/).map(Number);
  const origin = o && o.length === 3 && o.every(Number.isFinite) ? (o as [number, number, number]) : undefined;
  return { id: `t${n++}`, classname, origin, fields: { classname, ...fields } };
};
const docOf = (entities: EntityInstance[]) => ({ mapName: "t", worldspawn: {}, worldBrushes: [], entities, waypoints: { nodes: [] } });

describe("sim engine", () => {
  it("propagates trigger -> objective with siege messages", () => {
    const events: SimEvent[] = [];
    const eng = new SimEngine((e) => events.push(e),
      (side, index) => side === 1 && index === 1
        ? { goalname: "Slice", message_team1: "Sliced!", message_team2: "They sliced!" }
        : undefined);
    const doc = docOf([
      ent("trigger_once", { targetname: "hack", target: "obj1" }),
      ent("info_siege_objective", { targetname: "obj1", objective: "1", side: "1" })
    ]);
    const trig = doc.entities[0];
    eng.fireTargetname(doc, trig.fields["target"]!, 1);
    expect(events).toContainEqual({ kind: "objective", side: 1, index: 1, done: true });
    expect(events).toContainEqual({ kind: "message", text: "Sliced!" });
  });

  it("counter fires every N uses, relay honors team flags, delay defers", () => {
    const events: SimEvent[] = [];
    const eng = new SimEngine((e) => events.push(e));
    const doc = docOf([
      ent("target_counter", { targetname: "c", target: "go", count: "2" }),
      ent("target_print", { targetname: "go", message: "boom" }),
      ent("target_relay", { targetname: "r", target: "go", spawnflags: "1" }), // RED_ONLY
      ent("target_delay", { targetname: "d", target: "go", wait: "2" })
    ]);
    const messages = () => events.filter((e) => e.kind === "message");
    eng.fireTargetname(doc, "c", 1);
    expect(messages()).toHaveLength(0); // 1/2 — only a console log so far
    eng.fireTargetname(doc, "c", 1);
    expect(events).toContainEqual({ kind: "message", text: "boom" });
    eng.fireTargetname(doc, "r", 2); // BLUE hitting RED_ONLY relay
    expect(events.filter((e) => e.kind === "message")).toHaveLength(1);
    eng.fireTargetname(doc, "d", 1);
    expect(events.filter((e) => e.kind === "message")).toHaveLength(1);
    eng.update(2000);
    expect(events.filter((e) => e.kind === "message")).toHaveLength(2);
  });

  it("primes INACTIVE triggers off and fires trigger_always at start", () => {
    const events: SimEvent[] = [];
    const eng = new SimEngine((e) => events.push(e));
    const doc = docOf([
      ent("trigger_multiple", { targetname: "t", target: "p", spawnflags: "128" }),
      ent("target_print", { targetname: "p", message: "hi" }),
      ent("trigger_always", { target: "p" })
    ]);
    eng.prime(doc);
    expect(eng.isActive("t")).toBe(false);
    expect(events).toContainEqual({ kind: "message", text: "hi" });
  });

  it("pause freezes scheduled events and time, resume flushes them", () => {
    const events: SimEvent[] = [];
    const eng = new SimEngine((e) => events.push(e));
    const doc = docOf([
      ent("target_counter", { targetname: "c", target: "go", count: "2" }),
      ent("target_print", { targetname: "go", message: "boom" }),
      ent("target_delay", { targetname: "d", target: "go", wait: "2" })
    ]);
    const messages = () => events.filter((e) => e.kind === "message");
    eng.fireTargetname(doc, "c", 1); // 1/2 — counter state held
    eng.fireTargetname(doc, "d", 1); // print scheduled in 2s of sim time
    eng.paused = true;
    eng.update(60_000);
    expect(messages()).toHaveLength(0); // frozen: no scheduled fire, no time advance
    expect(eng.time).toBe(0);
    eng.paused = false;
    eng.update(2000); // time runs again from 0 — the frozen 2s elapses now
    expect(events).toContainEqual({ kind: "message", text: "boom" });
    eng.fireTargetname(doc, "c", 1); // 2/2 — counter state survived the pause
    expect(events.filter((e) => e.kind === "message")).toHaveLength(2);
  });

  it("resolves patrol chains and stops at loops", () => {
    const a = ent("path_corner", { targetname: "p1", target: "p2", origin: "0 0 0" });
    const b = ent("path_corner", { targetname: "p2", target: "p3", origin: "100 0 0" });
    const c = ent("path_corner", { targetname: "p3", target: "p1", origin: "100 100 0" });
    const pts = resolvePath(docOf([a, b, c]), "p1");
    expect(pts).toHaveLength(3);
    expect(resolvePath(docOf([a]), "nope")).toEqual([]);
  });

  it("pushes points out of solid brushes", () => {
    const b = createBoxBrush([-64, -64, 0], [64, 64, 128], "x");
    expect(pointInBrush([0, 0, 64], b)).toBe(true);
    expect(pointInBrush([0, 0, 200], b)).toBe(false);
    const out = pushOut([0, 0, 64], [b]);
    expect(pointInBrush(out, b, 0.01)).toBe(false);
    expect(pushOut([500, 500, 500], [b])).toEqual([500, 500, 500]);
  });
});

describe("npc roster", () => {
  it("every fork spawn-table entry resolves to an editable def with sim keys", () => {
    expect(NPC_ROSTER.length).toBeGreaterThan(60);
    for (const n of NPC_ROSTER) {
      const def = getEntityDef(n.classname);
      expect(def, n.classname).toBeDefined();
      for (const k of ["sim_behavior", "sim_radius", "sim_speed", "sim_path", "sim_side"]) {
        expect(def!.keys.some((x) => x.name === k), `${n.classname} missing ${k}`).toBe(true);
      }
    }
    const names = NPC_ROSTER.map((n) => n.classname);
    expect(names).toContain("NPC_Droid_Mark1");
    expect(names).toContain("NPC_Chewbacca");
  });
});

describe("E16 preset validation", () => {
  it("warns on missing preset textures (builtins keep the index live from first launch)", () => {
    const doc = { mapName: "e", worldspawn: {}, worldBrushes: [], entities: [], waypoints: { nodes: [] } } as unknown as Parameters<typeof validateProject>[0];
    const siege = { mapName: "e", teams: { team1: "A", team2: "B" }, blocks: {} } as unknown as Parameters<typeof validateProject>[1];
    const presets = [{ id: "p", name: "P", category: "floor" as const, textures: ["textures/nope/x"], autoPack: true }];
    // builtins are always registered, so the gate is live even with no scanned roots
    expect(Object.keys(assetIndex.textures).length).toBeGreaterThan(0);
    expect(validateProject(doc, siege, [], presets).filter((i) => i.code === "E16")).toHaveLength(1);
    assetIndex.textures["textures/real/y"] = [];
    expect(validateProject(doc, siege, [], presets).filter((i) => i.code === "E16")).toHaveLength(1);
    expect(validateProject(doc, siege, [], []).filter((i) => i.code === "E16")).toHaveLength(0);
    delete assetIndex.textures["textures/real/y"];
  });
});
