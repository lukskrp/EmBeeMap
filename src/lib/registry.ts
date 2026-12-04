// Registry loader — imports the reviewed spec JSON as the single source of truth.
import type { EntityDef, EntityRegistry } from "../types/entities";
// @ts-ignore - resolveJsonModule covers this; path relative to src/lib
import registryJson from "../../specs/entity-registry.json";
import { NPC_ROSTER } from "./npcRoster";

export const registry = registryJson as unknown as EntityRegistry;

const defMap = new Map<string, EntityDef>(registry.entities.map((e) => [e.classname, e]));

/** Generic stand-in def for direct NPC_* classes from the fork's spawn table. */
const genericNpcDef: EntityDef = {
  classname: "NPC_*",
  category: "NPC",
  color: [0.2, 0.9, 0.9],
  kind: "point",
  bbox: [[-16, -16, -24], [16, 16, 40]],
  description: "Fork NPC class (spawn-table). Sim keys + death target supported like NPC_spawner.",
  keys: [
    { name: "target", type: "string", description: "Fired when this NPC dies." },
    { name: "targetname", type: "string" },
    { name: "count", type: "int", default: -1 },
    { name: "sim_behavior", type: "string", default: "guard", description: "EmBeeSim: guard | patrol | wander." },
    { name: "sim_radius", type: "string", default: "256" },
    { name: "sim_speed", type: "string", default: "120" },
    { name: "sim_path", type: "string", description: "EmBeeSim patrol: targetname of first path_corner." },
    { name: "sim_side", type: "side", default: "0" }
  ],
  graph: { node: true, role: "npc" }
};

export function getEntityDef(classname: string): EntityDef | undefined {
  const alias = (registry.aliases as Record<string, string>)[classname];
  const found = defMap.get(alias ?? classname) ?? defMap.get(classname);
  if (found) return found;
  if (classname === "NPC_spawner" || classname.startsWith("NPC_")) return { ...genericNpcDef, classname };
  return undefined;
}

export function isBrushKind(classname: string): boolean {
  return getEntityDef(classname)?.kind === "brush";
}

export function entityColor(classname: string, side?: string): [number, number, number] {
  if (side === "1") return [1, 0.15, 0.15];
  if (side === "2") return [0.25, 0.45, 1];
  return getEntityDef(classname)?.color ?? [0.7, 0.7, 0.7];
}

/** All placeable classnames: registry + full fork NPC roster. */
export function placeableClassnames(): string[] {
  const base = registry.entities.filter((e) => e.classname !== "worldspawn").map((e) => e.classname);
  const have = new Set(base);
  for (const n of NPC_ROSTER) {
    if (!have.has(n.classname)) { have.add(n.classname); base.push(n.classname); }
  }
  return base;
}

/** Roster grouped for the Actors palette (CIS droids, Wookiees, SWTOR note, ...). */
export function npcRosterGroups(): { group: string; names: string[]; hints: Record<string, string> }[] {
  const groups = new Map<string, { names: string[]; hints: Record<string, string> }>();
  for (const n of NPC_ROSTER) {
    let g = groups.get(n.group);
    if (!g) { g = { names: [], hints: {} }; groups.set(n.group, g); }
    g.names.push(n.classname);
    if (n.hint) g.hints[n.classname] = n.hint;
  }
  return [...groups.entries()].map(([group, g]) => ({ group, ...g }));
}
