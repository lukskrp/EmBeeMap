// Layer system: every visible thing belongs to a toggleable, lockable layer.
// Membership is DERIVED from classname/category (never stored in .map/.siege);
// visibility/lock state lives in the project file under editor.layers. See specs/workflow-spec.md (layers addendum).

export type LayerId =
  | "world" | "decor" | "triggers" | "spawns1" | "spawns2" | "objectives"
  | "func" | "logic" | "scripts" | "npcs" | "paths" | "lights" | "fx"
  | "markers" | "pickups" | "other" | "grid" | "bspref";

export interface LayerDef {
  id: LayerId;
  label: string;
  hint: string;
}

export const LAYER_DEFS: LayerDef[] = [
  { id: "world", label: "World Geometry", hint: "worldspawn brushes, misc_bsp, terrain" },
  { id: "decor", label: "Decor Models", hint: "misc_model*, skyportals, holograms" },
  { id: "triggers", label: "Trigger Volumes", hint: "trigger_* brush volumes" },
  { id: "spawns1", label: "Spawns · Team 1", hint: "siegeteam1 / attackers" },
  { id: "spawns2", label: "Spawns · Team 2", hint: "siegeteam2 / defenders" },
  { id: "objectives", label: "Objectives", hint: "siege objectives, items, siege_end" },
  { id: "func", label: "Func / Movers", hint: "func_button/door/breakable/usable/…" },
  { id: "logic", label: "Logic / Targets", hint: "target_delay/relay/counter…, timers" },
  { id: "scripts", label: "Scripts", hint: "target_scriptrunner" },
  { id: "npcs", label: "NPCs (sim)", hint: "NPC_*, spawners, vehicles" },
  { id: "paths", label: "Paths", hint: "path_corner chains" },
  { id: "lights", label: "Lights", hint: "light entities" },
  { id: "fx", label: "FX & Audio", hint: "fx_runner, speakers, weather" },
  { id: "markers", label: "Markers", hint: "intermission, teleporter dests, look targets" },
  { id: "pickups", label: "Pickups", hint: "resupply, gametype items" },
  { id: "other", label: "Other", hint: "anything unclassified (never hidden by logic)" },
  { id: "grid", label: "Grid", hint: "viewport grid + axes (not saved)" },
  { id: "bspref", label: "BSP Reference", hint: "read-only compiled-map ghost for tracing (session-only, never saved or picked)" }
];

export interface LayerState {
  visible: boolean;
  locked: boolean;
}

export type LayerStates = Record<LayerId, LayerState>;

export function defaultLayers(): LayerStates {
  const out = {} as LayerStates;
  for (const d of LAYER_DEFS) out[d.id] = { visible: true, locked: false };
  return out;
}

import { getEntityDef } from "./registry";

const SIDE_1 = /team1|attackers|_red|duel1|siege1/i;
const SIDE_2 = /team2|defenders|_blue|duel2|siege2/i;

/** Explicit overrides for spawn-table classes the registry doesn't detail. */
const CLASS_LAYER: Record<string, LayerId> = {
  misc_bsp: "world",
  terrain: "world",
  misc_G2model: "decor",
  misc_skyportal: "decor",
  misc_skyportal_orient: "decor",
  misc_cubemap: "decor",
  misc_hologram: "decor",
  misc_uipopup: "decor",
  misc_portal_surface: "decor",
  misc_portal_camera: "decor",
  misc_weather_zone: "fx",
  ref_tag: "markers",
  ref_tag_huge: "markers",
  target_speaker: "fx",
  target_screenshake: "fx",
  target_escapetrig: "logic",
  misc_teleporter_dest: "markers",
  path_corner: "paths",
  target_scriptrunner: "scripts",
  info_notnull: "markers",
  info_null: "markers",
  info_camp: "markers",
  info_player_intermission: "markers",
  info_player_intermission_red: "markers",
  info_player_intermission_blue: "markers",
  info_player_deathmatch: "markers",
  info_player_start: "markers",
  info_player_start_red: "markers",
  info_player_start_blue: "markers",
  info_player_duel: "markers",
  info_player_duel1: "markers",
  info_player_duel2: "markers",
  info_player_conquest: "markers",
  target_position: "markers",
  target_location: "markers",
  waypoint: "markers",
  waypoint_small: "markers",
  waypoint_navgoal: "markers",
  waypoint_navgoal_1: "markers",
  waypoint_navgoal_2: "markers",
  waypoint_navgoal_4: "markers",
  waypoint_navgoal_8: "markers",
  point_combat: "markers",
  misc_holocron: "pickups",
  gametype_item: "pickups",
  item_botroam: "pickups"
};

const CATEGORY_LAYER: Record<string, LayerId> = {
  Objectives: "objectives",
  Triggers: "triggers",
  "Triggers/MB2": "triggers",
  Func: "func",
  Targets: "logic",
  "Targets/Script": "scripts",
  "Targets/MB2": "logic",
  "MB2/Payload": "objectives",
  "MB2/Conquest": "logic",
  Pickups: "pickups",
  NPC: "npcs",
  Visual: "decor", // refined below: light -> lights, fx_runner -> fx
  System: "markers" // refined below
};

export function layerOf(classname: string): LayerId {
  if (classname === "worldspawn") return "world";
  if (classname === "light") return "lights";
  if (classname === "fx_runner" || classname === "fx_spacedust" || classname === "fx_rain" || classname === "fx_snow") return "fx";
  if (classname.startsWith("NPC_")) return "npcs";
  if (classname.startsWith("info_player_siegeteam") || classname.startsWith("info_player_payload") || classname.startsWith("info_player_conquest")) {
    if (SIDE_1.test(classname)) return "spawns1";
    if (SIDE_2.test(classname)) return "spawns2";
    return "markers";
  }
  if (classname in CLASS_LAYER) return CLASS_LAYER[classname];
  const def = getEntityDef(classname);
  if (def?.category && CATEGORY_LAYER[def.category]) {
    if (def.category === "Spawns/System") return "markers";
    if (def.category === "Spawns/Team1") return "spawns1";
    if (def.category === "Spawns/Team2") return "spawns2";
    return CATEGORY_LAYER[def.category];
  }
  return "other";
}
