// B2 room detection v1 (2D): every empty cell gets a 360° enclosure score
// (16 rays; a ray counts as walled when it hits wall-height geometry, open
// when it leaves the padded grid). Cells scoring ≥270° walled are room
// cores; connected cores are rooms. Doorway gaps only leak a few rays, so
// rooms with doors stay rooms; open halls score lower on their long axis
// and read as corridors via the aspect rule.
//
// Pure + headless-safe (no THREE): takes world brushes, returns editor-only
// room records. Rendered as color fills in sketch view; click a fill to
// select its bounding brushes; listed in the Layers tab. Nothing runs until
// sketch mode is on (Viewport + Layers gate on the flag).
//
// v1 limits (documented, not bugs): single horizontal slice at eye height
// (minZ + 64); axis-aligned bbox occupancy (yawed walls read thicker);
// multi-story maps read the lowest story.
import type { MapDoc } from "../types/entities";
import { brushBBox } from "./gizmo";

export interface RoomQuad { x0: number; y0: number; x1: number; y1: number }
export interface RoomRect { minX: number; minY: number; maxX: number; maxY: number }

/** B3: a sealed doorway gap (small closed-minus-solid blob). */
export interface DoorGap {
  /** Editor-only id ("door-1"), deterministic per scan. */
  id: string;
  cx: number;
  cy: number;
  w: number;
  h: number;
  floorZ: number;
  cells: number;
}

export type RoomKind = "room" | "corridor" | "alcove";

export interface Room {
  /** Editor-only id, stable per doc ("room-1"); renumbers as the map changes. */
  id: string;
  /** "Room 1" / "Corridor 2" / "Alcove 1" (per-kind counters). */
  name: string;
  kind: RoomKind;
  /** World-space fill quads at floorZ + 1 (one mesh per room). */
  quads: RoomQuad[];
  areaU2: number;
  /** Map units are Q3 inches: 1 m² = 39.37² u². */
  areaM2: number;
  bbox: RoomRect;
  /** Mean 360° enclosure score of the room's cells (1 = fully walled). */
  enclosure: number;
  cx: number;
  cy: number;
  floorZ: number;
  /** World-brush indices bounding the room (click-select target). */
  brushIndices: number[];
}

export interface RoomScan {
  rooms: Room[];
  /** B3/B4: sealed doorway gaps (small plugs that split rooms). */
  doors: DoorGap[];
  /** B4: covering wall footprints at the slice (black rects in the export). */
  walls: RoomRect[];
  /** Grid + slice used, for the Layers readout and tests. */
  step: number;
  eyeZ: number;
  /** Human notes (slice height, grid coarsening, dropped scraps). */
  notes: string[];
}

/** Fill colors per room, cycled by index (deterministic). */
export const ROOM_COLORS: number[] = [
  0xF4C7C3, 0xF9E2AE, 0xC9E4C5, 0xBFD9E8,
  0xD9C7E7, 0xF5D5B8, 0xC5E3E3, 0xE8D5B7,
];

export const INCHES_PER_M = 39.37;
const EYE_ABOVE_MIN = 64;
const MIN_CELLS = 4; // smaller pockets are pillar gaps, not rooms
const CORE_SCORE = 0.75; // ≥270° walled → room core
const HALL_ENCLOSURE = 0.95; // near-sealed always reads as a room
const CORRIDOR_ASPECT = 2.5;
const CORRIDOR_MIN_AREA_U2 = 128 * 128;
const GRID_PAD_U = 256;
const MAX_DIM_SMALL_U = 4096;
const RAY_COUNT = 16;

/** Symmetric box dilation (radius r cells), straight sliding window. */
function dilateBox(src: Uint8Array, nx: number, ny: number, r: number): Uint8Array {
  const rows = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let hit = 0;
      for (let k = -r; k <= r && !hit; k++) {
        const xx = x + k;
        if (xx >= 0 && xx < nx && src[y * nx + xx]) hit = 1;
      }
      rows[y * nx + x] = hit;
    }
  }
  const out = new Uint8Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) {
      let hit = 0;
      for (let k = -r; k <= r && !hit; k++) {
        const yy = y + k;
        if (yy >= 0 && yy < ny && rows[yy * nx + x]) hit = 1;
      }
      out[y * nx + x] = hit;
    }
  }
  return out;
}

/** Closing = dilate then erode (erode = dilate-the-background, inverted). */
function closeGrid(src: Uint8Array, nx: number, ny: number, r: number): Uint8Array {
  const dil = dilateBox(src, nx, ny, r);
  const bg = new Uint8Array(nx * ny);
  for (let i = 0; i < bg.length; i++) bg[i] = dil[i] ? 0 : 1;
  const dilBg = dilateBox(bg, nx, ny, r);
  const out = new Uint8Array(nx * ny);
  for (let i = 0; i < out.length; i++) out[i] = dilBg[i] ? 0 : 1;
  return out;
}

export function detectRooms(mapDoc: MapDoc): RoomScan {
  const notes: string[] = [];
  const bbs = mapDoc.worldBrushes.map((b) => {
    try { return brushBBox(b); } catch { return null; }
  });
  const valid = bbs.map((bb, i) => (bb ? i : -1)).filter((i) => i >= 0);
  if (!valid.length) return { rooms: [], doors: [], walls: [], step: 16, eyeZ: 0, notes: ["no world brushes"] };

  let minZ = Infinity;
  for (const i of valid) minZ = Math.min(minZ, bbs[i]!.min[2]);
  const eyeZ = minZ + EYE_ABOVE_MIN;
  notes.push(`slice z=${eyeZ}`);

  const covering = valid.filter((i) => bbs[i]!.min[2] <= eyeZ && eyeZ <= bbs[i]!.max[2]);
  if (!covering.length) {
    return { rooms: [], doors: [], walls: [], step: 16, eyeZ, notes: [...notes, "no wall-height geometry at eye level"] };
  }

  let ux0 = Infinity, uy0 = Infinity, ux1 = -Infinity, uy1 = -Infinity;
  for (const i of covering) {
    const bb = bbs[i]!;
    ux0 = Math.min(ux0, bb.min[0]); uy0 = Math.min(uy0, bb.min[1]);
    ux1 = Math.max(ux1, bb.max[0]); uy1 = Math.max(uy1, bb.max[1]);
  }
  const maxDim = Math.max(ux1 - ux0, uy1 - uy0);
  const step = maxDim > MAX_DIM_SMALL_U ? 32 : 16;
  if (step > 16) notes.push(`large map — ${step}u grid`);
  const x0 = Math.floor((ux0 - GRID_PAD_U) / step) * step;
  const y0 = Math.floor((uy0 - GRID_PAD_U) / step) * step;
  const nx = Math.max(8, Math.ceil((ux1 + GRID_PAD_U - x0) / step));
  const ny = Math.max(8, Math.ceil((uy1 + GRID_PAD_U - y0) / step));

  // Occupancy at the slice: cell centers inside any covering brush bbox.
  const solid = new Uint8Array(nx * ny);
  for (let iy = 0; iy < ny; iy++) {
    const cy = y0 + (iy + 0.5) * step;
    for (let ix = 0; ix < nx; ix++) {
      const cx = x0 + (ix + 0.5) * step;
      for (const i of covering) {
        const bb = bbs[i]!;
        if (cx >= bb.min[0] && cx <= bb.max[0] && cy >= bb.min[1] && cy <= bb.max[1]) {
          solid[iy * nx + ix] = 1;
          break;
        }
      }
    }
  }
  const solidAt = (wx: number, wy: number): boolean => {
    const ix = Math.floor((wx - x0) / step), iy = Math.floor((wy - y0) / step);
    if (ix < 0 || iy < 0 || ix >= nx || iy >= ny) return false; // off-grid = open
    return solid[iy * nx + ix] === 1;
  };

  // Door plugs: morphological closing seals ≤128u doorway gaps. Only SMALL
  // sealed blobs count as plugs (real doors); big filled regions are narrow
  // halls/courts whose guts must survive — size is the only local signal
  // that separates a door from a hall at the same scale. Plugs split
  // door-connected spaces without eroding anything (no shrink anywhere).
  const CLOSE_R = 4; // cells at 16u step = 64u seal radius
  const closed = closeGrid(solid, nx, ny, step > 16 ? 2 : CLOSE_R);
  const plugMax = step > 16 ? 100 : 400; // max cells of a real door plug
  const doors: DoorGap[] = [];
  const plugSeen = new Uint8Array(nx * ny);
  const plug = new Uint8Array(nx * ny);
  for (let c = 0; c < nx * ny; c++) {
    if (closed[c] === 0 || solid[c] !== 0 || plugSeen[c]) continue;
    const blob: number[] = [];
    plugSeen[c] = 1;
    const st = [c];
    while (st.length) {
      const q = st.pop()!;
      blob.push(q);
      const qx = q % nx, qy = (q / nx) | 0;
      const nb = [
        qx > 0 ? q - 1 : -1, qx < nx - 1 ? q + 1 : -1,
        qy > 0 ? q - nx : -1, qy < ny - 1 ? q + nx : -1,
      ];
      for (const n of nb) {
        if (n >= 0 && closed[n] && !solid[n] && !plugSeen[n]) { plugSeen[n] = 1; st.push(n); }
      }
    }
    if (blob.length <= plugMax) {
      for (const q of blob) plug[q] = 1;
      // B3: record the doorway gap (bbox + centroid + floor) for markers/export.
      let dminX = Infinity, dminY = Infinity, dmaxX = -Infinity, dmaxY = -Infinity;
      for (const q of blob) {
        const ix = q % nx, iy = (q / nx) | 0;
        dminX = Math.min(dminX, x0 + ix * step); dminY = Math.min(dminY, y0 + iy * step);
        dmaxX = Math.max(dmaxX, x0 + (ix + 1) * step); dmaxY = Math.max(dmaxY, y0 + (iy + 1) * step);
      }
      let dfloor = minZ;
      for (const i of valid) {
        const bb = bbs[i]!;
        if (bb.max[2] > eyeZ || bb.max[2] <= dfloor) continue;
        if (bb.max[0] < dminX || bb.min[0] > dmaxX || bb.max[1] < dminY || bb.min[1] > dmaxY) continue;
        dfloor = bb.max[2];
      }
      doors.push({
        id: `door-${doors.length + 1}`,
        cx: (dminX + dmaxX) / 2, cy: (dminY + dmaxY) / 2,
        w: dmaxX - dminX, h: dmaxY - dminY,
        floorZ: dfloor, cells: blob.length,
      });
    }
    else notes.push(`kept 1 wide opening unplugged (${blob.length} cells)`);
  }
  const blocked = new Uint8Array(nx * ny);
  for (let c = 0; c < nx * ny; c++) blocked[c] = solid[c] || plug[c] ? 1 : 0;

  // 16 rays, half-cell march: walled = hits geometry, open = leaves the grid.
  const dirs: Array<[number, number]> = [];
  for (let k = 0; k < RAY_COUNT; k++) {
    const a = (k / RAY_COUNT) * Math.PI * 2;
    dirs.push([Math.cos(a), Math.sin(a)]);
  }
  const march = step / 2;
  const scoreCell = (ix: number, iy: number): number => {
    const cx = x0 + (ix + 0.5) * step, cy = y0 + (iy + 0.5) * step;
    let walled = 0;
    for (const [dx, dy] of dirs) {
      let x = cx, y = cy;
      for (let s = 0; s < (nx + ny) * 2; s++) {
        x += dx * march; y += dy * march;
        if (x < x0 || y < y0 || x >= x0 + nx * step || y >= y0 + ny * step) break; // open
        if (solidAt(x, y)) { walled++; break; }
      }
    }
    return walled / RAY_COUNT;
  };

  const score = new Float32Array(nx * ny).fill(-1);
  const core = new Uint8Array(nx * ny);
  for (let c = 0; c < nx * ny; c++) {
    if (blocked[c]) continue;
    const s = scoreCell(c % nx, (c / nx) | 0);
    score[c] = s;
    if (s >= CORE_SCORE) core[c] = 1;
  }

  // Connected cores over the plugged topology (4-connectivity).
  // Border-touching components are outside.
  const seen = new Uint8Array(nx * ny);
  const comps: number[][] = [];
  for (let c = 0; c < nx * ny; c++) {
    if (!core[c] || seen[c]) continue;
    const comp: number[] = [];
    let border = false;
    seen[c] = 1;
    const st = [c];
    while (st.length) {
      const q = st.pop()!;
      comp.push(q);
      const qx = q % nx, qy = (q / nx) | 0;
      if (qx === 0 || qy === 0 || qx === nx - 1 || qy === ny - 1) border = true;
      const nb = [
        qx > 0 ? q - 1 : -1, qx < nx - 1 ? q + 1 : -1,
        qy > 0 ? q - nx : -1, qy < ny - 1 ? q + nx : -1,
      ];
      for (const n of nb) {
        if (n >= 0 && core[n] && !seen[n] && !blocked[n]) { seen[n] = 1; st.push(n); }
      }
    }
    if (border) notes.push(`dropped 1 outside region (${comp.length} cells)`);
    else if (comp.length < MIN_CELLS) notes.push(`dropped 1 scrap (${comp.length} cells)`);
    else comps.push(comp);
  }

  // Deterministic order: bottom-to-top, left-to-right by first cell.
  comps.sort((a, b) => {
    const ax = a[0] % nx, ay = (a[0] / nx) | 0, bx = b[0] % nx, by = (b[0] / nx) | 0;
    return ay - by || ax - bx;
  });

  const rooms: Room[] = [];
  const kindCount: Record<RoomKind, number> = { room: 0, corridor: 0, alcove: 0 };
  comps.forEach((comp, gi) => {
    let sum = 0;
    let cminX = Infinity, cminY = Infinity, cmaxX = -Infinity, cmaxY = -Infinity;
    for (const c of comp) {
      sum += score[c];
      const ix = c % nx, iy = (c / nx) | 0;
      const wx0 = x0 + ix * step, wy0 = y0 + iy * step;
      cminX = Math.min(cminX, wx0); cminY = Math.min(cminY, wy0);
      cmaxX = Math.max(cmaxX, wx0 + step); cmaxY = Math.max(cmaxY, wy0 + step);
    }
    const enclosure = sum / comp.length;
    const areaU2 = comp.length * step * step;
    const w = cmaxX - cminX, h = cmaxY - cminY;
    const aspect = Math.min(w, h) > 0 ? Math.max(w, h) / Math.min(w, h) : 1;
    let kind: RoomKind = "room";
    if (enclosure < HALL_ENCLOSURE && aspect >= CORRIDOR_ASPECT) {
      kind = "corridor"; // open-ended hall: walled on the long sides only
    } else if (enclosure < CORE_SCORE) {
      kind = aspect >= CORRIDOR_ASPECT || areaU2 >= CORRIDOR_MIN_AREA_U2 ? "corridor" : "alcove";
    }
    kindCount[kind]++;

    const quads = comp.map((c) => {
      const ix = c % nx, iy = (c / nx) | 0;
      return { x0: x0 + ix * step, y0: y0 + iy * step, x1: x0 + (ix + 1) * step, y1: y0 + (iy + 1) * step };
    });

    // Floor = highest top surface at/below eye overlapping the room.
    let floorZ = minZ;
    for (const i of valid) {
      const bb = bbs[i]!;
      if (bb.max[2] > eyeZ || bb.max[2] <= floorZ) continue;
      if (bb.max[0] < cminX || bb.min[0] > cmaxX || bb.max[1] < cminY || bb.min[1] > cmaxY) continue;
      floorZ = bb.max[2];
    }

    // Bounding walls: covering brushes touching the room bbox (±1 cell).
    const brushIndices: number[] = [];
    for (const i of covering) {
      const bb = bbs[i]!;
      if (bb.max[0] < cminX - step || bb.min[0] > cmaxX + step) continue;
      if (bb.max[1] < cminY - step || bb.min[1] > cmaxY + step) continue;
      brushIndices.push(i);
    }

    rooms.push({
      id: `room-${gi + 1}`,
      name: `${kind === "room" ? "Room" : kind === "corridor" ? "Corridor" : "Alcove"} ${kindCount[kind]}`,
      kind,
      quads,
      areaU2,
      areaM2: areaU2 / (INCHES_PER_M * INCHES_PER_M),
      bbox: { minX: cminX, minY: cminY, maxX: cmaxX, maxY: cmaxY },
      enclosure,
      cx: (cminX + cmaxX) / 2,
      cy: (cminY + cmaxY) / 2,
      floorZ,
      brushIndices,
    });
  });

  // B4: covering wall footprints at the slice (black rects in the export).
  const walls: RoomRect[] = covering.map((i) => {
    const bb = bbs[i]!;
    return { minX: bb.min[0], minY: bb.min[1], maxX: bb.max[0], maxY: bb.max[1] };
  });

  return { rooms, doors, walls, step, eyeZ, notes };
}
