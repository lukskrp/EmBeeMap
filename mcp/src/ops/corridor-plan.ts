import { resolveDetail } from "./detail-options";
import type { LayoutOptions } from "./layout-options";

type Point = [number, number, number];
export const portalWidth = 160;
const widths = {
  narrow: { clearWidth: 128, shellWidth: 192 },
  medium: { clearWidth: 224, shellWidth: 320 },
  wide: { clearWidth: 384, shellWidth: 496 },
};
// Largest clear strip plus a recessed 64u prop and 8u margin on each side.
const maxBay = widths.wide.clearWidth + 2 * 72;
export const lanePitch = maxBay + 16;
const doorShell = 496; // full 160u single-leaf travel plus 8u end stops
const density = ["none", "low", "medium", "high"];

/** Separate streams for topology, per-area choices and future visual kits. */
function featureSeed(seed: number, id: string, feature: string) {
  let state = (seed ^ 2166136261) >>> 0;
  for (const c of `${id}:${feature}`) state = Math.imul(state ^ c.charCodeAt(0), 16777619) >>> 0;
  return state;
}

export function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

export function planRun(o: LayoutOptions, floor: number, index: number, origin: Point,
  sign: number, length: number, chamber: boolean) {
  const id = `deck${floor}_${sign < 0 ? "west" : "east"}_lane${index}`;
  const flooded = floor === 0 && index === 0 && o.water >= (sign < 0 ? 1 : 2);
  const role = flooded ? "maintenance" : index < o.main ? "main" : "alternative";
  const detail = resolveDetail(o, role);
  const { clearWidth, shellWidth } = widths[detail.corridorWidth];
  const mid = length / 2;
  const cargoOffset = Math.max(clearWidth / 2 + 32, flooded ? 192 : 0);
  const bayWidth = Math.max(shellWidth, 2 * (cargoOffset + 40));
  const seeds = {
    cargo: featureSeed(o.seed, id, "cargo"), supports: featureSeed(o.seed, id, "supports"),
    utilities: featureSeed(o.seed, id, "utilities"), lights: featureSeed(o.seed, id, "lights"),
  };
  // Distances increase from hub to spawn on either wing. Section boundaries
  // include the full depth of pockets and projecting spawn jambs.
  const sections: { kind: string; start: number; end: number; inside: number; requiredWidth: number }[] = [];
  function section(kind: string, end: number, inside: number, requiredWidth = clearWidth) {
    const start = sections.at(-1)?.end ?? -16;
    sections.push({ kind, start, end, inside, requiredWidth });
  }
  section("door", 16, doorShell, portalWidth);
  section("approach", 96, doorShell);
  section("run", mid - 248, shellWidth);
  section(chamber ? "neck" : "transition", mid - 232, bayWidth, chamber ? 256 : clearWidth);
  section(flooded ? "water" : "cargo", mid + 232, bayWidth);
  section(chamber ? "neck" : "transition", mid + 248, bayWidth, chamber ? 256 : clearWidth);
  section("run", length - 96, shellWidth);
  section("flare", length - 8, doorShell);
  section("spawn", length + 24, doorShell, o.spawnOpening);

  const exclusions = [
    { kind: "door-and-trigger", start: -96, end: 96 },
    { kind: flooded ? "water-exit-and-cargo" : "cargo-bay", start: mid - 248, end: mid + 248 },
    { kind: "spawn-approach", start: length - 96, end: length + 128 },
  ];
  // Keep the entire station (not only the centre) outside excluded ranges.
  const stations = [];
  const rng = randomStream(seeds.supports);
  for (const s of sections.filter(section => section.kind === "run")) {
    const n = Math.max(1, Math.floor((s.end - s.start) / 96));
    for (let k = 0; k < n; k++) {
      const at = 8 * Math.round((s.start + (k + 0.5) * (s.end - s.start) / n) / 8);
      const sides = detail.pillars === "paired" ? [-1, 1] : detail.pillars === "single" ? [rng() < .5 ? -1 : 1] : [];
      stations.push({ at, sides, depth: (shellWidth - clearWidth) / 2, halfLength: 16 });
    }
  }
  return { id, origin, sign, length, role, detail, chamber, flooded, clearWidth, shellWidth,
    bayWidth, cargoOffset, sections, exclusions, stations, seeds,
    headroom: { strip: 128, centre: 160, ceiling: 240 } };
}
export type PlannedRun = ReturnType<typeof planRun>;

/** Build the solid complement of all openings in each longitudinal slice.
 * Merge adjacent identical slabs to avoid needless BSP splits. */
export function dividers(runs: PlannedRun[], rim: number) {
  const ordered = [...runs].sort((a, b) => a.origin[1] - b.origin[1]);
  const walls: { start: number; end: number; low: number; high: number }[] = [];
  const errors: string[] = [];
  for (const [i, section] of ordered[0].sections.entries()) {
    const { start, end } = section;
    const gap = (low: number, high: number, label: string) => {
      if (high - low < 16) {
        errors.push(`${label} at ${start}: divider needs 16u, available ${high - low}u`);
        return;
      }
      const prev = walls.find(w => w.end === start && w.low === low && w.high === high);
      if (prev) prev.end = end;
      else walls.push({ start, end, low, high });
    };
    let low = -rim;
    for (const lane of ordered) {
      const half = lane.sections[i].inside / 2;
      gap(low, lane.origin[1] - half, lane.id);
      low = lane.origin[1] + half;
    }
    gap(low, rim, ordered[ordered.length - 1].id);
  }
  return { walls, errors };
}

export function cargoPlan(o: LayoutOptions, centre: Point, offset: number, random: () => number) {
  const slots: Point[] = [];
  for (const s of [-1, 1]) for (const dx of [-144, -48, 48, 144])
    slots.push([centre[0] + dx, centre[1] + s * offset, centre[2]]);
  const cargo = [];
  for (const kind of ["crates", "barrels"] as const) {
    for (let i = 0; i < density.indexOf(o[kind]); i++) {
      const at = slots.splice(Math.floor(random() * slots.length), 1)[0];
      cargo.push({ kind, at });
    }
  }
  return cargo;
}

export function planWings(o: LayoutOptions, lanes: number[], hall: number, run: number, rim: number, deck: number) {
  // Keep the v1 shuffle and sequential cargo stream byte-compatible. In v2
  // only the bay permutation consumes the topology stream.
  const random = randomStream(o.seed);
  const slots = Array.from({ length: 2 * o.routes * o.floors }, (_, i) => i);
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const bays = new Set(slots.slice(0, o.rooms - 3 * o.floors));
  return Array.from({ length: o.floors }, (_, f) => [-1, 1].map(s => {
    const z = f * deck;
    const corridors = lanes.map((y, i) => {
      const chamber = bays.has((2 * f + (s > 0 ? 1 : 0)) * o.routes + i);
      const section = o.version === 1 ? null : planRun(o, f, i, [s * hall, y, z], s, run, chamber);
      const cargo = !o.preferCorridors ? [] : cargoPlan(o, [s * (hall + run / 2), y, z],
        section?.cargoOffset ?? 192, section ? randomStream(section.seeds.cargo) : random);
      return { chamber, section, cargo };
    });
    const galleryCargo = o.preferCorridors ? [] : cargoPlan(o, [s * (hall + run + 368), rim - 128, z], 192,
      o.version === 1 ? random : randomStream(featureSeed(o.seed, `gallery_${f}_${s}`, "cargo")));
    const partition = o.version === 1 ? null : dividers(corridors.map(c => c.section!), rim);
    return { corridors, galleryCargo, partition };
  }));
}
