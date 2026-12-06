// inspect: read-only project summary (counts, bbox, sides present).
import { unionBBox } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { ok, type Envelope } from "../envelope";

export interface InspectData {
  mapName: string;
  worldBrushes: number;
  entities: number;
  entitiesByClass: Record<string, number>;
  bbox: { min: [number, number, number]; max: [number, number, number] } | null;
  spawns: { team1: number; team2: number };
  intermissions: number;
  objectives: number;
}

export function inspectOp(proj: LoadedProject): Envelope<InspectData> {
  const { mapDoc } = proj.file;
  const entitiesByClass: Record<string, number> = {};
  for (const e of mapDoc.entities) entitiesByClass[e.classname] = (entitiesByClass[e.classname] ?? 0) + 1;
  const bb = unionBBox(mapDoc.worldBrushes);
  return ok({
    mapName: mapDoc.mapName,
    worldBrushes: mapDoc.worldBrushes.length,
    entities: mapDoc.entities.length,
    entitiesByClass: Object.fromEntries(Object.entries(entitiesByClass).sort(([a], [b]) => (a < b ? -1 : 1))),
    bbox: bb ? { min: [...bb.min] as [number, number, number], max: [...bb.max] as [number, number, number] } : null,
    spawns: {
      team1: entitiesByClass["info_player_siegeteam1"] ?? 0,
      team2: entitiesByClass["info_player_siegeteam2"] ?? 0,
    },
    intermissions:
      (entitiesByClass["info_player_intermission"] ?? 0) +
      (entitiesByClass["info_player_intermission_red"] ?? 0) +
      (entitiesByClass["info_player_intermission_blue"] ?? 0),
    objectives:
      (entitiesByClass["info_siege_objective"] ?? 0) +
      (entitiesByClass["info_siege_decomplete"] ?? 0),
  });
}
