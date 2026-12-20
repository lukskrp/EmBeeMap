import { boxBrush } from "../../../src/lib/sample";
import { buildKit } from "../../../src/lib/kits";
import { buildBrickBrushes, brickDef } from "../../../src/lib/bricks";
import type { MapDoc } from "../../../src/types/entities";
import { architecture } from "./architecture";
import { gameplay } from "./gameplay";
import type { LayoutOptions } from "./layout-options";
import type { LayoutGraph } from "./layout-scan";
import { type cargoPlan, lanePitch, planWings, portalWidth as portal } from "./corridor-plan";
import { corridorDetails, LIGHTING_STYLES, lightFixture, type DetailReport, type LightingStyle } from "./corridor-detail";

type Point = [number, number, number];
type Rect = [number, number, number, number];
const deck = 256, slab = 16, hall = 768;
const signs = [-1, 1];

/** Split a horizontal slab around an opening. No overlapping sealing box
 * behind doors, stairheads, lift platforms or the reactor pit. */
function subtract([x, y, X, Y]: Rect, [a, b, A, B]: Rect): Rect[] {
  const l = Math.max(a, x), r = Math.min(A, X), s = Math.max(b, y), n = Math.min(B, Y);
  if (l >= r || s >= n) return [[x, y, X, Y]];
  const pieces: Rect[] = [[x, y, l, Y], [r, y, X, Y], [l, y, r, s], [l, n, r, Y]];
  return pieces.filter(([u, v, U, V]) => u < U && v < V);
}

function plan(o: LayoutOptions) {
  const run = o.size === "small" ? 768 : o.size === "large" ? 1280 : 1024;
  const end = hall + run, X = end + 768, landing = end + 128;
  const pitch = o.version === 1 ? 512 : lanePitch;
  const lanes = [416, -416, 416 + pitch, -416 - pitch].slice(0, o.routes);
  const rim = Math.max(...lanes.map(Math.abs)) + (o.version === 1 ? 256 : pitch / 2 + 8), Y = rim + 256;
  const graph: LayoutGraph = { nodes: [], edges: [] };
  const holes: Rect[][] = Array.from({ length: o.floors }, () => []);
  const flights: { at: Point; kind: string }[] = [];
  const lifts: { at: Point; id: string }[] = [];
  const pits: { x: number; y: number; r: number }[] = [];
  function node(id: string, at: Point) { graph.nodes.push({ id, at }); return id; }
  function link(from: string, to: string, via: Point[] = [], kind = "walk") {
    graph.edges.push({ from, to, via, kind });
  }
  const base = (f: number, s: number) => `deck${f}_${s < 0 ? "west" : "east"}`;
  const hub = (f: number, s: number) => `${base(f, s)}_hub`;
  for (let f = 0; f < o.floors; f++) {
    const z = deck * f;
    for (const s of signs) {
      node(base(f, s), [s * landing, 0, z]);
      node(hub(f, s), [s * 512, 0, z]);
      for (const [i, y] of lanes.entries()) {
        const lane = node(`${base(f, s)}_lane${i}`, [s * (hall + run / 2), y, z]);
        link(base(f, s), lane, [[s * landing, y, z]], i < o.main ? "main" : "alternative");
        link(lane, hub(f, s), [[s * 512, y, z]]);
      }
    }
    for (const y of lanes) {
      const via: Point[] = [[-512, y, z], [512, y, z]];
      if (Math.abs(y) === 416 && o.curves) {
        const d = Math.sign(y);
        via.splice(0, 2, [-400, d * 224, z], [-272, d * 352, z], [0, y, z], [272, d * 352, z], [400, d * 224, z]);
      }
      link(hub(f, -1), hub(f, 1), via);
    }
    if (o.catwalks && f === Math.floor(o.floors / 2)) link(hub(f, -1), hub(f, 1), [], "catwalk");
    if (f === o.floors - 1) continue;
    // Alternate wings: the middle deck has a level landing between flights.
    const x = (f ? 1 : -1) * (hall + run / 2);
    for (const [kind, y] of [["stairs", rim + 128], ["ramp", -rim - 128]] as const) {
      if (!(kind === "stairs" ? o.stairs : o.ramps)) continue;
      flights.push({ kind, at: [x, y, z] });
      const a = x - run / 2, b = x + run / 2;
      holes[f + 1].push([a, y - 96, b, y + 96]);
      link(f ? hub(f, 1) : base(f, -1), f ? base(f + 1, 1) : hub(f + 1, -1),
        [[f ? 512 : -landing, y, z], [a, y, z], [b, y, z + deck],
          [f ? landing : -512, y, z + deck]], kind);
    }
  }
  for (let i = 0; i < o.lifts; i++) {
    const f = i % (o.floors - 1), s = signs[i], x = s * (X - 144), z = f * deck;
    lifts.push({ id: `lift${i}`, at: [x, 0, z] });
    holes[f].push([x - 96, -96, x + 96, 96]);
    holes[f + 1].push([x - 100, -100, x + 100, 100]);
    link(base(f, s), base(f + 1, s), [[x, 0, z], [x, 0, z + deck]], "lift");
  }
  for (let i = 0; i < o.pits; i++) {
    const r = i ? 96 : 224, y = i ? -rim - 128 : 0;
    pits.push({ x: 0, y, r });
    for (const floor of holes) floor.push([-r, y - r, r, y + r]);
  }
  const last = o.floors - 1;
  // Stand in the USE volume, 32 units in front of the solid console face.
  link(hub(last, 1), node("terminal", [640, -128, last * deck]));
  const start = Math.floor(o.floors / 2);
  const spawns = signs.flatMap(s => Array.from({ length: 16 }, (_, i) => {
    const at: Point = [s * (end + 224 + (i % 4) * 80), (Math.floor(i / 4) - 1.5) * 96, start * deck];
    link(base(start, s), node(`spawn_${s < 0 ? 1 : 2}_${i}`, at));
    return { s, at };
  }));
  const wings = planWings(o, lanes, hall, run, rim, deck);
  const reservations = o.version === 1 ? null : {
    stage: "planning",
    exclusions: [
      ...flights.map(({ kind, at }) => ({ kind, at, size: [run, 192, deck + 160] })),
      ...lifts.map(({ at }) => ({ kind: "lift-and-controls", at, size: [240, 240, deck + 160] })),
      ...pits.map(({ x, y, r }) => ({ kind: "shaft-rim", at: [x, y, 0], size: [2 * r + 64, 2 * r + 64, o.floors * deck] })),
      ...spawns.map(({ at }) => ({ kind: "spawn", at, size: [64, 64, 128] })),
      { kind: "objective-use", at: [640, -176, last * deck], size: [128, 128, 160] },
    ],
    runs: wings.flat().flatMap(w => w.corridors.map(c => ({ ...c.section!, cargo: c.cargo }))),
    galleryCargo: wings.flat().flatMap(w => w.galleryCargo),
    details: [] as (DetailReport & { id: string })[],
    errors: wings.flat().flatMap(w => w.partition!.errors),
  };
  if (reservations) graph.corridors = reservations.runs.map(({ id, origin, sign, sections }) => ({
    id, origin, sign, sections: sections.map(({ kind, start, end, requiredWidth }) => ({ kind, start, end, requiredWidth })),
  }));
  return { graph, holes, flights, lifts, pits, spawns, run, end, X, lanes, rim, Y, wings, reservations };
}

export function facility(o: LayoutOptions) {
  const { graph, holes, flights, lifts, pits, spawns, run, end, X, lanes, rim, Y, wings, reservations } = plan(o);
  const top = deck * o.floors - slab;
  const doc: MapDoc = {
    mapName: o.name, worldspawn: { classname: "worldspawn", message: o.name, sky: "skies/yavin", ambient: "18" },
    worldBrushes: [], entities: [], waypoints: { nodes: [] }, layoutGraph: graph,
    cameraBookmarks: [],
  };
  const wall = `textures/kenney/${o.color}_wall`, floor = `textures/kenney/${o.color}_floor`;
  const ceiling = `textures/kenney/${o.color}_ceil`;
  const accent = "textures/kenney/orange_wall";
  const counts: Record<string, number> = { rooms: 3 * o.floors, crates: 0, barrels: 0 };
  const count = (k: string) => { counts[k] = (counts[k] ?? 0) + 1; };
  const box = (a: Point, b: Point, texture = wall) => { doc.worldBrushes.push(boxBrush(a, b, texture)); };
  function detail(brush: MapDoc["worldBrushes"][number]) {
    // MAP compile hint only. These brushes do not seal or partition the map.
    if (o.version === 2) for (const plane of brush.planes) plane.contents = (plane.contents ?? 0) | 0x08000000;
    doc.worldBrushes.push(brush);
  }
  function solid(kind: string, at: Point, params: Record<string, unknown>) {
    doc.worldBrushes.push(...architecture({ kind, at, texture: wall, ...params }));
    count(kind);
  }
  function kit(kind: string, id: string, at: Point, params: Record<string, unknown>) {
    const parts = gameplay({ kind, id, at, ...params });
    doc.worldBrushes.push(...parts.brushes);
    doc.entities.push(...parts.entities);
    count(kind);
  }
  function point(classname: string, origin: Point, fields: Record<string, string>) {
    doc.entities.push({ classname, id: `facility_${doc.entities.length}`, origin,
      fields: { classname, origin: origin.join(" "), ...fields } });
  }
  function light(x: number, y: number, z: number, color = "0.8 0.9 1", intensity = 750, style?: LightingStyle) {
    point("light", [x, y, z + 192], { light: String(intensity), _color: color });
    if (style) {
      doc.worldPatches ??= [];
      doc.worldPatches.push(lightFixture(style, [x, y, z]));
    }
  }
  // Structural shell. Only the shaft walls extend below the maintenance deck.
  box([-X, -Y, top], [X, Y, top + slab], `textures/kenney/${o.color}_ceil`);
  for (const s of signs) {
    box([s * (X + 8) - 8, -Y, -slab], [s * (X + 8) + 8, Y, top + slab]);
    box([-X - slab, s * (Y + 8) - 8, -slab], [X + slab, s * (Y + 8) + 8, top + slab]);
  }
  for (const [i, { x, y, r }] of pits.entries()) {
    kit("shaft", `pit${i}`, [x, y, -slab], { length: 2 * r, width: 2 * r, height: 768 });
  }
  function dress(cargo: ReturnType<typeof cargoPlan>) {
    for (const { kind, at } of cargo) {
      buildBrickBrushes(at, brickDef(kind === "crates" ? "crate" : "barrel"), accent).forEach(detail);
      count(kind);
    }
  }
  // A bulkhead is three solids with an actual opening, never a wall hidden
  // behind a mover. All dimensions below are clear interior dimensions.
  function bulkhead(x: number, y: number, z: number, width: number, pockets = false, inside = 496) {
    for (const s of signs) {
      const a = y + s * width / 2, b = y + s * inside / 2;
      for (const [lo, hi] of pockets ? [[-16, -8], [8, 16]] : [[-8, 8]]) {
        box([x + lo, Math.min(a, b), z], [x + hi, Math.max(a, b), z + 240]);
      }
    }
    box([x - 8, y - width / 2, z + 160], [x + 8, y + width / 2, z + 240], accent);
  }
  for (let f = 0; f < o.floors; f++) {
    const z = f * deck;
    let slabs: Rect[] = [[-X, -Y, X, Y]];
    for (const cut of holes[f]) slabs = slabs.flatMap(rect => subtract(rect, cut));
    for (const [x, y, u, v] of slabs) box([x, y, z - slab], [u, v, z], floor);
    for (const s of signs) {
      const x = s * (hall + run / 2);
      const deckLamp = o.version === 2
        ? LIGHTING_STYLES[wings[f][0].corridors[0].section!.detail.lightingStyle] : null;
      light(s * (end + 320), 0, z, deckLamp?.color, deckLamp?.intensity);
      light(s * 496, 0, z, deckLamp?.color, deckLamp?.intensity);
      // Fill the spine between independent routes; retain clear end galleries.
      const wing = wings[f][s < 0 ? 0 : 1];
      if (wing.partition) {
        for (const w of wing.partition.walls) {
          const a = s * (hall + w.start), b = s * (hall + w.end);
          box([Math.min(a, b), w.low, z], [Math.max(a, b), w.high, z + 240]);
        }
      } else {
        const sorted = [...lanes].sort((a, b) => a - b);
        let prev = -rim;
        const divider = (a: number, b: number) => {
          if (b > a) box([x - run / 2 - 8, a, z], [x + run / 2 + 8, b, z + 240]);
        };
        for (const y of sorted) { divider(prev, y - 248); prev = y + 248; }
        divider(prev, rim);
      }
      for (const side of signs) {
        const y = side * (rim + 128);
        const flight = flights.find(t => t.at[0] === x && t.at[1] === y && (t.at[2] === z || t.at[2] + deck === z));
        if (!flight) box([x - run / 2, y - 128, z], [x + run / 2, y + 128, z + 240]);
        else light(x, y, z + (flight.at[2] === z ? 64 : 0));
      }
      for (const [i, y] of lanes.entries()) {
        bulkhead(s * end, y, z, o.spawnOpening);
        bulkhead(s * hall, y, z, portal, o.doors !== "none");
        // Colour-code approaches from the two starting galleries.
        const trim = s < 0 ? "textures/kenney/green_wall" : "textures/kenney/red_wall";
        const frame = s * (end + 16);
        for (const d of signs) {
          const jamb = y + d * (o.spawnOpening / 2 + 8);
          detail(boxBrush([frame - 8, jamb - 8, z], [frame + 8, jamb + 8, z + 160], trim));
        }
        detail(boxBrush([frame - 8, y - o.spawnOpening / 2 - 16, z + 160],
          [frame + 8, y + o.spawnOpening / 2 + 16, z + 176], trim));
        light(s * (end + 80), y, z, s < 0 ? "0.35 0.9 0.7" : "1 0.42 0.32");
        if (o.version === 1 && o.preset === "temple-interior") {
          solid("arch", [s * (hall + 112), y, z], { length: 48, width: 336, height: 224,
            thickness: 32, segments: 12, texture: "textures/kenney/light_wall" });
        }
        if (o.doors !== "none") kit("door", `gate_${f}_${s < 0 ? "w" : "e"}_${i}`,
          [s * hall, y, z], { width: portal, height: 160, mode: o.doors });
        const { chamber, section, cargo } = wing.corridors[i];
        if (chamber) {
          // A wider central bay between narrower necks.
          for (const d of signs) bulkhead(x + d * 240, y, z, 256, false, section?.bayWidth);
          count("rooms");
        }
        const lamp = section ? LIGHTING_STYLES[section.detail.lightingStyle] : null;
        light(x + (section ? 64 : 0), y, z, lamp?.color, lamp?.intensity, section?.detail.lightingStyle);
        if (section) {
          const { brushes, report } = corridorDetails(section, { wall, ceiling, accent });
          brushes.forEach(detail);
          reservations?.details.push({ id: section.id, ...report });
        }
        dress(cargo);
        if (f === 0 && i === 0 && (s < 0 ? o.water >= 1 : o.water >= 2)) {
          kit("water", `pool_${s < 0 ? "w" : "e"}`, [x, y, z], { length: 464, width: 304, height: 112 });
        }
      }
      dress(wing.galleryCargo);
    }
    for (const s of signs) {
      light(0, s * 400, z, f === 0 ? "0.3 0.7 1" : "1 0.55 0.3");
      if (o.curves) solid("curve", [0, 0, z], { radius: 624, thickness: 32, height: 240,
        start: s > 0 ? 56 : 236, angle: 68, segments: 6 });
    }
    const crossing = o.catwalks && f === Math.floor(o.floors / 2);
    if (o.circular) {
      for (const sx of signs) for (const sy of signs) {
        const at: Point = [sx * 368, sy * 576, z];
        solid("cylinder", [at[0], at[1], z + 32], { radius: 48, height: 176, segments: 8, texture: "textures/kenney/light_wall" });
        for (const h of [0, 208]) solid("cylinder", [at[0], at[1], z + h],
          { radius: 56, height: 32, segments: 8, texture: accent });
      }
      solid("ring", [0, 0, z + 208], { radius: 512, thickness: 48, height: 32, segments: 16, texture: accent });
      if (o.pits) solid("ring", [0, 0, z], { radius: 336, thickness: 112, height: 8, segments: 16, texture: accent });
      else if (!crossing) solid("cylinder", [0, 0, z], { radius: 144, height: 16, segments: 16, texture: accent });
    }
    if (crossing) {
      const bearing = o.circular && o.pits ? 8 : 0;
      box([-336, -64, z + bearing], [336, 64, z + 16], "textures/kenney/light_floor");
      for (const s of signs) box([-288, s * 60 - 4, z + 16], [288, s * 60 + 4, z + 56], accent);
      count("catwalk");
    }
    doc.cameraBookmarks!.push({ name: `Deck ${f + 1}`, pos: [-560, 0, z + 144], target: [0, 0, z + 48] });
  }
  for (const { kind, at } of flights) solid(kind, at, { length: run, width: 192, height: deck,
    ...(kind === "stairs" ? { steps: 16 } : {}), texture: floor });
  for (const { at, id } of lifts) {
    const [x, y, z] = at;
    box([x - 112, y - 112, z - 32], [x + 112, y + 112, z - 16], floor);
    kit("elevator", id, at, { width: 192, length: 192, height: deck });
  }
  const mainZ = Math.floor(o.floors / 2) * deck;
  for (const { s, at: [x, y, z] } of spawns) {
    point(`info_player_siegeteam${s < 0 ? 1 : 2}`, [x, y, z + 32],
      { angle: s < 0 ? "0" : "180" });
  }
  point("info_player_intermission", [-560, 0, mainZ + 144], { angle: "0" });
  const terminal = buildKit("hack-terminal", [640, -176, top - 240], { stem: "control", side: 1 });
  for (const [i, ent] of terminal.entities.entries()) {
    ent.id = `control_${i}`;
    if (ent.classname === "func_usable") {
      for (const b of ent.brushes ?? []) for (const p of b.planes) p.texture = "textures/kenney/light_door";
    }
    doc.entities.push(ent);
  }
  return { doc, counts, graph, reservations };
}
