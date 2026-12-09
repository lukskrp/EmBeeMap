// Sample project: blocky room + Team1/Team2 spawns + hack terminal chain.
// Map units are Q3 inches. Room interior 2048x2048x256, floor at z=0.
import type { Brush, EntityInstance, MapDoc } from "../types/entities";
import { createEmptySiege, type SiegeDef } from "../types/siege";

let n = 0;
const id = (p: string) => `${p}_${(++n).toString(36)}`;

// Axis-aligned box brush from min/max. Texture per-face override via post-edit.
export function boxBrush(min: [number, number, number], max: [number, number, number], tex: string): Brush {
  const [x0, y0, z0] = min, [x1, y1, z1] = max;
  const P = (x: number, y: number, z: number): [number, number, number] => [x, y, z];
  const plane = (a: [number, number, number], b: [number, number, number], c: [number, number, number]) => ({
    p1: a, p2: b, p3: c, texture: tex, xOff: 0, yOff: 0, rotation: 0, xScale: 1, yScale: 1
  });
  return {
    planes: [
      plane(P(x0, y0, z0), P(x0, y1, z0), P(x0, y1, z1)), // -x
      plane(P(x1, y0, z0), P(x1, y1, z1), P(x1, y1, z0)), // +x
      plane(P(x0, y0, z0), P(x0, y0, z1), P(x1, y0, z1)), // -y
      plane(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1)), // +y
      plane(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0)), // floor -z
      plane(P(x0, y0, z1), P(x0, y1, z1), P(x1, y1, z1))  // ceiling +z
    ]
  };
}

const ent = (classname: string, origin: [number, number, number], fields: Record<string, string> = {}, brushes?: Brush[]): EntityInstance => ({
  id: id(classname),
  classname,
  origin,
  fields: { classname, origin: `${origin[0]} ${origin[1]} ${origin[2]}`, ...fields },
  brushes
});

export function buildSampleMap(mapName: string): MapDoc {
  const R = 1024, H = 256, T = 16;
  const wall = "textures/yavin/wall01";
  const floor = "textures/yavin/floor01";
  const trig = "system/trigger";
  const worldBrushes: Brush[] = [
    boxBrush([-R, -R, -T], [R, R, 0], floor),          // floor slab
    boxBrush([-R, -R, H], [R, R, H + T], wall),        // ceiling slab
    boxBrush([-R - T, -R, 0], [-R, R, H], wall),       // walls
    boxBrush([R, -R, 0], [R + T, R, H], wall),
    boxBrush([-R, -R - T, 0], [R, -R, H], wall),
    boxBrush([-R, R, 0], [R, R + T, H], wall)
  ];
  return {
    mapName,
    worldspawn: { classname: "worldspawn", message: "EmBeeMap sample", sky: "skies/yavin" },
    worldBrushes,
    entities: [
      ent("light", [0, 0, 220], { light: "1000", _color: "1 1 1" }),
      ent("info_player_intermission", [0, -400, 64], { targetname: "inter_target" }),
      ent("info_notnull", [0, 0, 64], { targetname: "inter_target" }),
      ...[-300, -100, 100, 300].flatMap((x, i) => [
        ent("info_player_siegeteam1", [x, -350, 8], { targetname: `t1spawn_${i}` }),
        ent("info_player_siegeteam2", [x, 350, 8], { targetname: `t2spawn_${i}` })
      ]),
      // Hack terminal: func_usable brush + trigger_once (USE_BUTTON, 5s) -> objective 1 (side 1)
      ent("func_usable", [0, 0, 64], { targetname: "terminal", teamuser: "1" },
        [boxBrush([-48, -16, 0], [48, 16, 96], "textures/yavin/console01")]),
      ent("trigger_once", [0, 0, 48], {
        targetname: "hack_trigger", target: "obj1", teamuser: "1", usetime: "5000", spawnflags: "4"
      }, [boxBrush([-64, -64, 0], [64, 64, 128], trig)]),
      ent("info_siege_objective", [0, 0, 140], { targetname: "obj1", objective: "1", side: "1", icon: "gfx/mp/terminal" }),
      ent("info_siege_objective", [0, 380, 64], { targetname: "obj2", objective: "1", side: "2", icon: "gfx/mp/defend" }),
      ent("target_siege_end", [0, 0, 200], { targetname: "siegeend" }),
      ent("misc_resupply_health", [-400, 0, 8], {}),
      ent("misc_resupply_ammo", [400, 0, 8], {})
    ],
    waypoints: { nodes: [] },
    cameraBookmarks: []
  };
}

export function buildSampleSiege(mapName: string): SiegeDef {
  const s = createEmptySiege(mapName, "Rebels", "Imperials");
  s.missionname = "Sample Map (EmBeeMap)";
  s.mapgraphic = "gfx/mp/mplevels/samplemap/samplemaplayout";
  const r = s.blocks["Rebels"];
  r.RequiredObjectives = 1; r.Timed = 300; r.UseTeam = "Samplemap_Rebels";
  r.TeamIcon = "gfx/2d/mp_rebel_symbol_3";
  r.briefing = "Slice the generator console (hold USE 5s), then survive.";
  r.wonround = "We sliced it!"; r.lostround = "The Empire stopped us!";
  r.roundover_target = "siegeend";
  r.Objectives = [
    { index: 1, goalname: "ACCOMPLISH: Slice generator", final: 0, message_team1: "Generator sliced!", message_team2: "Rebels sliced the generator!", objdesc: "Hold USE on the console for 5s.", objgfx: "gfx/mp/mplevels/samplemap/rebelobjective1" }
  ];
  const b = s.blocks["Imperials"];
  b.RequiredObjectives = 1; b.UseTeam = "Samplemap_Imperials";
  b.TeamIcon = "gfx/2d/mp_imp_symbol_3";
  b.briefing = "Defend the generator.";
  b.wonround = "Rebels stopped!"; b.lostround = "They sliced it...";
  b.roundover_target = "siegeend";
  b.Objectives = [
    { index: 1, goalname: "ACCOMPLISH: Defend generator", final: 1, message_team1: "We failed!", message_team2: "Generator defended!", objdesc: "Stop the Rebels.", objgfx: "gfx/mp/mplevels/deathstar/empireobjective1" }
  ];
  return s;
}
