// New-map creation: empty project or starter scenes. See specs/workflow-spec.md.
import type { EntityInstance, MapDoc } from "../types/entities";
import { boxBrush } from "./sample";

let n = 0;
const id = () => `new_${(++n).toString(36)}`;

function point(classname: string, origin: [number, number, number], fields: Record<string, string> = {}): EntityInstance {
  return { id: id(), classname, origin, fields: { classname, origin: `${origin[0]} ${origin[1]} ${origin[2]}`, ...fields } };
}

/** New-map presets (New dialog radios). All radio options stay playable fast. */
export type NewMapPreset = "empty" | "room" | "duel" | "outpost";

export const NEW_MAP_PRESETS: { id: NewMapPreset; label: string; hint: string }[] = [
  { id: "empty", label: "Empty", hint: "bare worldspawn — the checklist guides what to add" },
  { id: "room", label: "Room", hint: "2048² hollow box + light + intermission (mapping sandbox)" },
  { id: "duel", label: "Duel arena", hint: "1024² room + Team 1/2 spawns — press ▶ to play" },
  { id: "outpost", label: "Outpost", hint: "big room + platform, doorframe + spawns (brick showcase)" }
];

const WALL = "textures/kenney/orange_wall";
const FLOOR = "textures/kenney/orange_floor";

/** Hollow R×R×H box shell (floor + ceiling + 4 walls, T thick). */
function roomShell(R: number, H: number, T: number) {
  return [
    boxBrush([-R, -R, -T], [R, R, 0], FLOOR),
    boxBrush([-R, -R, H], [R, R, H + T], WALL),
    boxBrush([-R - T, -R, 0], [-R, R, H], WALL),
    boxBrush([R, -R, 0], [R + T, R, H], WALL),
    boxBrush([-R, -R - T, 0], [R, -R, H], WALL),
    boxBrush([-R, R, 0], [R, R + T, H], WALL)
  ];
}

/**
 * Fresh project seed.
 * - Empty: bare worldspawn. Validators (E1/E2) guide what to add next.
 * - Room: 2048x2048x256 hollow box + light + intermission camera.
 * - Duel: 1024x1024x256 room + both team spawns — playable in one click.
 * - Outpost: big room + platform + freestanding doorframe + spawns — playable,
 *   and every extra is a brick the mapper can copy.
 */
export function createEmptyMap(mapName: string, preset: NewMapPreset): MapDoc {
  if (preset === "empty") {
    return {
      mapName,
      worldspawn: { classname: "worldspawn", message: mapName },
      worldBrushes: [],
      entities: [],
      waypoints: { nodes: [] },
      cameraBookmarks: []
    };
  }
  if (preset === "duel") {
    const R = 512, H = 256, T = 16;
    return {
      mapName,
      worldspawn: { classname: "worldspawn", message: mapName, sky: "skies/yavin" },
      worldBrushes: roomShell(R, H, T),
      entities: [
        point("light", [0, 0, 220], { light: "1000", _color: "1 1 1" }),
        point("info_player_siegeteam1", [0, -350, 8], { targetname: "t1spawn" }),
        point("info_player_siegeteam2", [0, 350, 8], { targetname: "t2spawn" }),
        point("info_player_intermission", [0, -400, 64], { targetname: "inter_target" }),
        point("info_notnull", [0, 0, 64], { targetname: "inter_target" })
      ],
      waypoints: { nodes: [] },
      cameraBookmarks: []
    };
  }
  if (preset === "outpost") {
    const R = 1024, H = 256, T = 16;
    return {
      mapName,
      worldspawn: { classname: "worldspawn", message: mapName, sky: "skies/yavin" },
      worldBrushes: [
        ...roomShell(R, H, T),
        boxBrush([-256, -256, 0], [256, 256, 64], FLOOR), // platform (Floor-slab stack)
        boxBrush([-256, 384, 0], [256, 400, 128], WALL), // low wall to move around
        // freestanding doorframe (Doorway parts) at center-north
        boxBrush([-256, 300 - 8, 0], [-64, 300 + 8, 256], WALL),
        boxBrush([64, 300 - 8, 0], [256, 300 + 8, 256], WALL),
        boxBrush([-64, 300 - 8, 192], [64, 300 + 8, 256], WALL)
      ],
      entities: [
        point("light", [0, 0, 220], { light: "1000", _color: "1 1 1" }),
        point("info_player_siegeteam1", [-512, 0, 8], { targetname: "t1spawn" }),
        point("info_player_siegeteam2", [512, 0, 8], { targetname: "t2spawn" }),
        point("info_player_intermission", [0, -400, 64], { targetname: "inter_target" }),
        point("info_notnull", [0, 0, 64], { targetname: "inter_target" })
      ],
      waypoints: { nodes: [] },
      cameraBookmarks: []
    };
  }
  const R = 1024, H = 256, T = 16;
  return {
    mapName,
    worldspawn: { classname: "worldspawn", message: mapName, sky: "skies/yavin" },
    worldBrushes: roomShell(R, H, T),
    entities: [
      point("light", [0, 0, 220], { light: "1000", _color: "1 1 1" }),
      point("info_player_intermission", [0, -400, 64], { targetname: "inter_target" }),
      point("info_notnull", [0, 0, 64], { targetname: "inter_target" })
    ],
    waypoints: { nodes: [] },
    cameraBookmarks: []
  };
}
