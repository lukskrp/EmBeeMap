// Toolbox palette data: searchable placeables for mouse-first entity/NPC drops.
// Point entities only — brush volumes come from box paint (Phase B) and objective
// kits (Phase 3), which will register as first-class entries in this same palette.
// NPC entries place direct NPC_* spawn markers carrying sim_side + sim_behavior
// (locked decision: NPCs are spawn metadata, never animated in the editor).
import type { EntityInstance } from "../types/entities";
import { getEntityDef, placeableClassnames } from "./registry";
import { NPC_ROSTER } from "./npcRoster";

export type V3 = [number, number, number];

export interface PaletteEntry {
  kind: "entity" | "npc";
  classname: string;
  /** NPC roster group (CIS Droids, Heroes, …) or registry category. */
  category: string;
  hint: string;
}

export function isNpcClassname(classname: string): boolean {
  return classname === "NPC_spawner" || classname.startsWith("NPC_");
}

/**
 * Every droppable thing, deterministic order: registry point entities by category,
 * then roster NPCs by roster group. Brush kinds + worldspawn are excluded.
 */
export function buildPalette(): PaletteEntry[] {
  const out: PaletteEntry[] = [];
  for (const c of placeableClassnames()) {
    if (isNpcClassname(c)) continue; // roster section owns NPCs (incl. NPC_spawner)
    const def = getEntityDef(c);
    if (!def || def.kind === "brush") continue;
    out.push({ kind: "entity", classname: c, category: def.category ?? "Other", hint: def.description ?? "" });
  }
  out.sort((a, b) => a.category.localeCompare(b.category) || a.classname.localeCompare(b.classname));
  const seen = new Set(out.map((e) => e.classname));
  for (const n of NPC_ROSTER) {
    if (seen.has(n.classname)) continue;
    seen.add(n.classname);
    out.push({ kind: "npc", classname: n.classname, category: `NPC · ${n.group}`, hint: n.hint });
  }
  if (!seen.has("NPC_spawner")) {
    out.push({ kind: "npc", classname: "NPC_spawner", category: "NPC · Spawners", hint: "generic spawner — set npc_type by hand" });
  }
  return out;
}

/** Case-insensitive substring match over classname + hint + category. Empty query passes all. */
export function filterPalette(entries: PaletteEntry[], query: string): PaletteEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return entries;
  return entries.filter((e) =>
    e.classname.toLowerCase().includes(q) ||
    e.hint.toLowerCase().includes(q) ||
    e.category.toLowerCase().includes(q));
}

/** Extra fields stamped on an NPC drop from the at-drop-time side/behavior pickers. */
export function npcDropFields(side: 1 | 2 | 0, behavior: string): Record<string, string> {
  const b = ["guard", "patrol", "wander"].includes(behavior) ? behavior : "guard";
  return { sim_side: String(side), sim_behavior: b };
}

let n = 0;

/** NPC spawn-marker floor offset: JKA NPC origins sit ~24u above their feet,
 * so a ground-level drop must be raised or they spawn clipped into the floor. */
export const NPC_GROUND_LIFT = 24;

/** Pure entity construction for a palette drop (store commits the result). */
export function buildPlacedEntity(
  classname: string,
  origin: V3,
  extraFields: Record<string, string> = {}
): EntityInstance {
  n += 1;
  const id = `e_p${Date.now().toString(36)}${n.toString(36)}`;
  const lift = isNpcClassname(classname) ? NPC_GROUND_LIFT : 0;
  const o: V3 = [Math.round(origin[0]), Math.round(origin[1]), Math.round(origin[2] + lift)];
  return {
    id,
    classname,
    origin: o,
    fields: { classname, origin: `${o[0]} ${o[1]} ${o[2]}`, ...extraFields }
  };
}
