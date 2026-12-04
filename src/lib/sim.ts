// EmBeeSim: the abstracted play-engine. Kinematic avatar + trigger volumes + ICARUS-free
// event propagation (mirrors G_UseTargets semantics, simplified) + NPC stand-ins.
// No ballistics, no AI, no navmesh — documented in specs/sim-spec.md.
import type { Brush, EntityInstance, MapDoc } from "../types/entities";
import { orientedPlanes } from "./paint";

export type V3 = [number, number, number];
export type SimSide = 1 | 2;

export type SimEvent =
  | { kind: "objective"; side: SimSide; index: number; done: boolean }
  | { kind: "message"; text: string }
  | { kind: "roundOver"; text: string }
  | { kind: "timeAdd"; seconds: number }
  | { kind: "log"; text: string };

export interface ObjectiveInfo {
  goalname?: string;
  message_team1?: string;
  message_team2?: string;
}
export type ObjectiveResolver = (side: SimSide, index: number) => ObjectiveInfo | undefined;
export type RoundOverResolver = (winner: SimSide) => string;

/** Point-in-convex-brush (oriented planes, skin tolerance). */
export function pointInBrush(p: V3, brush: Brush, skin = 0): boolean {
  const planes = orientedPlanes(brush);
  return planes.every((pl) => pl.n[0] * p[0] + pl.n[1] * p[1] + pl.n[2] * p[2] - pl.d <= skin);
}

/** Push a point out of solid brushes (min-penetration resolve, 3 passes). */
export function pushOut(p: V3, brushes: Brush[], radius = 16): V3 {
  let [x, y, z] = p;
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const b of brushes) {
      const planes = orientedPlanes(b);
      let inside = true;
      let best = -Infinity;
      let bn: V3 | null = null;
      for (const pl of planes) {
        const d = pl.n[0] * x + pl.n[1] * y + pl.n[2] * z - pl.d;
        if (d > radius) { inside = false; break; }
        if (d > best) { best = d; bn = pl.n; }
      }
      if (inside && bn) {
        const push = radius - best;
        x += bn[0] * push; y += bn[1] * push; z += bn[2] * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return [x, y, z];
}

const num = (v: string | undefined, fb: number): number => {
  const n = parseFloat(v ?? "");
  return Number.isFinite(n) ? n : fb;
};

/**
 * Minimal event system. Fire semantics per entity kind:
 * - info_siege_objective/decomplete: objective on/off for side
 * - target_delay: fires target after wait/delay seconds
 * - target_relay: fan-out (honors RED_ONLY/BLUE_ONLY spawnflags + RANDOM pick-one)
 * - target_counter: fires target every `count` uses, then resets
 * - target_random: fires one random same-targetname entity
 * - target_print: message; target_siege_end: round over (winner = last objective side)
 * - target_activate/deactivate: toggles trigger targetnames (honors starts-off INACTIVE flag)
 * - info_payload_checkpoint / target_extend_time: timeAdd
 * - spawnflags INACTIVE (bit 7) starts a trigger disabled.
 */
export class SimEngine {
  time = 0;
  /** Phase 4: pause freezes sim time + scheduled events (the loop simply stops calling update). */
  paused = false;
  firedOnce = new Set<string>();
  counters = new Map<string, number>();
  disabled = new Set<string>();
  scheduled: { at: number; fn: () => void }[] = [];
  lastSide: SimSide = 1;

  constructor(
    public emit: (e: SimEvent) => void,
    public resolveObjective?: ObjectiveResolver,
    public resolveRoundOver?: RoundOverResolver
  ) {}

  update(dtMs: number) {
    if (this.paused) return; // frozen: no time advance, no scheduled fires
    this.time += dtMs;
    const due = this.scheduled.filter((s) => s.at <= this.time);
    this.scheduled = this.scheduled.filter((s) => s.at > this.time);
    for (const d of due) d.fn();
  }

  later(ms: number, fn: () => void) {
    this.scheduled.push({ at: this.time + ms, fn });
  }

  isActive(targetname: string | undefined): boolean {
    if (!targetname) return true;
    return !this.disabled.has(targetname);
  }

  /** INACTIVE-spawnflagged triggers start disabled. Call once per sim start. */
  prime(doc: MapDoc) {
    for (const e of doc.entities) {
      const flags = Number(e.fields["spawnflags"] ?? 0);
      if ((flags & (1 << 7)) !== 0 && e.fields["targetname"]) this.disabled.add(e.fields["targetname"]);
      // trigger_always fires on spawn in the real game
      if (e.classname === "trigger_always" && e.fields["target"]) this.fireTargetname(doc, e.fields["target"], this.lastSide, e.id);
    }
  }

  fireTargetname(doc: MapDoc, targetname: string, side: SimSide, sourceId = "") {
    const holders = doc.entities.filter((e) => e.fields["targetname"] === targetname);
    // RED_ONLY (bit0) = side 1 only, BLUE_ONLY (bit1) = side 2 only
    const eligible = holders.filter((e) => {
      const flags = Number(e.fields["spawnflags"] ?? 0);
      if ((flags & 1) !== 0 && side !== 1) return false;
      if ((flags & 2) !== 0 && side !== 2) return false;
      return true;
    });
    if (eligible.some((e) => (Number(e.fields["spawnflags"] ?? 0) & 4) !== 0)) {
      // RANDOM: exactly one fires
      const pick = eligible[Math.floor(Math.random() * eligible.length)];
      this.use(doc, pick, side, sourceId);
      return;
    }
    for (const e of eligible) this.use(doc, e, side, sourceId);
  }

  use(doc: MapDoc, e: EntityInstance, side: SimSide, _sourceId = "") {
    const f = e.fields;
    switch (e.classname) {
      case "info_siege_objective": {
        const obj = parseInt(f["objective"] ?? "", 10);
        const s = parseInt(f["side"] ?? "", 10);
        if (!obj || (s !== 1 && s !== 2)) { this.emit({ kind: "log", text: `objective entity ${e.id} missing side/objective — ignored` }); return; }
        const sd = s as SimSide;
        this.lastSide = sd;
        this.emit({ kind: "objective", side: sd, index: obj, done: true });
        const info = this.resolveObjective?.(sd, obj);
        this.emit({ kind: "message", text: (sd === 1 ? info?.message_team1 : info?.message_team2) || `Team ${sd} completed Objective ${obj}` });
        if (f["target"]) this.fireTargetname(doc, f["target"], side);
        return;
      }
      case "info_siege_decomplete": {
        const obj = parseInt(f["objective"] ?? "", 10);
        const s = parseInt(f["side"] ?? "", 10);
        if (obj && (s === 1 || s === 2)) {
          this.emit({ kind: "objective", side: s as SimSide, index: obj, done: false });
          this.emit({ kind: "message", text: `Team ${s} Objective ${obj} re-opened` });
        }
        return;
      }
      case "target_siege_end": {
        const text = this.resolveRoundOver?.(this.lastSide) ?? `Round over — Team ${this.lastSide} takes it`;
        this.emit({ kind: "roundOver", text });
        return;
      }
      case "target_delay": {
        const ms = num(f["wait"] ?? f["delay"], 1) * 1000;
        if (f["target"]) this.later(ms, () => this.fireTargetname(doc, f["target"]!, side));
        return;
      }
      case "target_relay": {
        if (f["target"]) this.fireTargetname(doc, f["target"], side);
        return;
      }
      case "target_random": {
        if (f["target"]) {
          const holders = doc.entities.filter((x) => x.fields["targetname"] === f["target"]);
          if (holders.length) this.use(doc, holders[Math.floor(Math.random() * holders.length)], side);
        }
        return;
      }
      case "target_counter": {
        const threshold = Math.max(1, parseInt(f["count"] ?? "2", 10) || 2);
        const n = (this.counters.get(e.id) ?? 0) + 1;
        if (n >= threshold) {
          this.counters.set(e.id, 0);
          if (f["target"]) this.fireTargetname(doc, f["target"], side);
        } else {
          this.counters.set(e.id, n);
          this.emit({ kind: "log", text: `counter ${f["targetname"] || e.id}: ${n}/${threshold}` });
        }
        return;
      }
      case "target_print":
        this.emit({ kind: "message", text: f["message"] || "(blank target_print)" });
        return;
      case "target_speaker":
        this.emit({ kind: "log", text: `sound: ${f["noise"] || f["soundSet"] || "(none)"}` });
        return;
      case "target_activate":
        if (f["target"]) { this.disabled.delete(f["target"]); this.emit({ kind: "log", text: `activated ${f["target"]}` }); }
        return;
      case "target_deactivate":
        if (f["target"]) { this.disabled.add(f["target"]); this.emit({ kind: "log", text: `deactivated ${f["target"]}` }); }
        return;
      case "info_payload_checkpoint":
      case "target_extend_time": {
        const secs = parseInt(f["timeToAdd"] ?? "0", 10) || 0;
        if (secs > 0) this.emit({ kind: "timeAdd", seconds: secs });
        this.emit({ kind: "message", text: f["message"] || `+${secs}s` });
        if (f["target"]) this.fireTargetname(doc, f["target"], side);
        return;
      }
      case "target_scriptrunner":
        this.emit({ kind: "log", text: `script ${(f["usescript"] || "(none)")} — compile the .ibi to test for real` });
        if (f["target"]) this.fireTargetname(doc, f["target"], side);
        return;
      case "func_button":
      case "func_door":
      case "func_usable":
      case "func_train":
      case "func_timer":
      case "func_breakable":
      case "func_glass":
      case "func_plat":
      case "func_rotating":
      case "func_bobbing":
      case "func_pendulum":
        this.emit({ kind: "log", text: `activated ${e.classname}${f["targetname"] ? ` (${f["targetname"]})` : ""}` });
        if (f["target"]) this.fireTargetname(doc, f["target"], side);
        return;
      default:
        this.emit({ kind: "log", text: `${e.classname} fired (no sim behavior — visual only)` });
        return;
    }
  }
}

/** Resolve a patrol path: entity with targetname == start, then follow target links. */
export function resolvePath(doc: MapDoc, start: string): V3[] {
  const pts: V3[] = [];
  const seen = new Set<string>();
  let cur = doc.entities.find((e) => e.fields["targetname"] === start);
  let guard = 0;
  while (cur && cur.origin && guard++ < 64) {
    if (seen.has(cur.id)) break;
    seen.add(cur.id);
    pts.push(cur.origin);
    const next = cur.fields["target"];
    cur = next ? doc.entities.find((e) => e.fields["targetname"] === next && e.id !== cur!.id) : undefined;
  }
  return pts;
}
