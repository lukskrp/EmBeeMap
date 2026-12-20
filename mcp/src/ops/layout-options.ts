import { CodedError } from "../envelope";
import { BLOCKOUT, DETAIL_CHOICES, type DetailOptions } from "./detail-options";

// Each profile supplies defaults, never constraints on explicit overrides.
const profiles = {
  "imperial-facility":     { floors: 2, routes: 2, color: "dark", doors: "automatic-double", elevators: 1 },
  "underground-bunker":    { floors: 1, routes: 2, color: "green", doors: "button", size: "small" },
  "spaceship-interior":    { floors: 2, routes: 2, color: "light", doors: "automatic", curves: true, size: "small" },
  "industrial-complex":    { floors: 2, routes: 3, color: "orange", doors: "automatic", water: 1, elevators: 2, pit: 1 },
  "reactor-complex":       { floors: 3, routes: 2, color: "dark", doors: "automatic-double", water: 1, elevators: 2, pit: 1, curves: true },
  "research-laboratory":   { floors: 2, routes: 3, color: "light", doors: "button", elevators: 1 },
  "temple-interior":       { floors: 2, routes: 2, color: "orange", doors: "none", curves: true, size: "large" },
  "sewer-network":         { floors: 1, routes: 3, color: "green", doors: "none", water: 2, curves: true },
  "hangar-complex":        { floors: 1, routes: 4, color: "light", doors: "automatic-double", size: "large" },
  "vertical-stronghold":   { floors: 3, routes: 2, color: "green", doors: "button", elevators: 2, pit: 1 },
};
export type Preset = keyof typeof profiles;
export const presetNames = Object.keys(profiles) as Preset[];
type Profile = { floors: number; routes: number; color: string; doors: string;
  water?: number; pit?: number; elevators?: number; curves?: boolean; size?: string };

export function usage(message: string): never { throw new CodedError("USAGE", message); }
function options(value: unknown, group: string, keys: string): Record<string, unknown> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) usage(`${group} must be an object`);
  for (const k of Object.keys(value)) if (!keys.split(" ").includes(k)) usage(`unknown ${group} option: ${k}`);
  return value as Record<string, unknown>;
}
function choice<T extends string>(v: unknown, fallback: T, keys: readonly T[], label: string): T {
  if (v === undefined) return fallback;
  if (typeof v !== "string" || !(keys as readonly string[]).includes(v)) usage(`${label} must be one of ${keys.join(", ")}`);
  return v as T;
}
function detailOptions(value: unknown): DetailOptions {
  const keys = Object.keys(DETAIL_CHOICES) as (keyof DetailOptions)[];
  const raw = options(value, "detailing", keys.join(" "));
  const detail = Object.fromEntries(keys.map(key => {
    const choices = DETAIL_CHOICES[key];
    return [key, choice(raw[key], choices[0], choices, `detailing.${key}`)];
  })) as DetailOptions;
  if (detail.level === "blockout") {
    for (const key of Object.keys(BLOCKOUT) as (keyof typeof BLOCKOUT)[]) {
      if (detail[key] !== "auto" && detail[key] !== BLOCKOUT[key]) {
        usage(`detailing.${key} must be auto or ${BLOCKOUT[key]} for blockout`);
      }
    }
  }
  return detail;
}
function integer(v: unknown, fallback: number, min: number, max: number, label: string) {
  if (v === undefined) return fallback;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) usage(`${label} must be an integer ${min}..${max}`);
  return v;
}
function flag(v: unknown, fallback: boolean, label: string) {
  if (v === undefined) return fallback;
  if (typeof v !== "boolean") usage(`${label} must be boolean`);
  return v;
}
export function layoutOptions(input: unknown) {
  const o = options(input, "layout file", "version name preset seed size floors layout architecture gameplay dressing detailing");
  const version = integer(o.version, 2, 1, 2, "version");
  if (version === 1 && Object.hasOwn(o, "detailing")) usage("detailing requires layout version 2");
  const detailing = detailOptions(o.detailing);
  const preset = choice(o.preset, "imperial-facility", presetNames, "preset");
  const p: Profile = profiles[preset];
  const name = o.name === undefined ? preset.replaceAll("-", "_") : o.name;
  if (typeof name !== "string" || !/^[a-zA-Z0-9_-]{1,48}$/.test(name)) usage("invalid map name (1..48 letters, digits, _ or -)");
  const floors = integer(o.floors, p.floors, 1, 3, "floors");
  const l = options(o.layout, "layout", "rooms mainRoutes alternativeRoutes spawnOpeningScale");
  const main = integer(l.mainRoutes, p.routes, 1, 4, "mainRoutes");
  const routes = main + integer(l.alternativeRoutes, 0, 0, 4 - main, "alternativeRoutes");
  const scale = l.spawnOpeningScale === undefined ? 1.75 : l.spawnOpeningScale;
  if (typeof scale !== "number" || !(scale >= 1 && scale <= 2.5)) usage("spawnOpeningScale must be 1..2.5");
  const a = options(o.architecture, "architecture", "stairs ramps curvedCorridors circularChambers catwalks");
  const g = options(o.gameplay, "gameplay", "doors elevators waterReservoirs lethalShafts");
  const d = options(o.dressing, "dressing", "crates barrels preferCorridors preserveTraversal");
  const density = ["none", "low", "medium", "high"];
  if (!flag(d.preserveTraversal, true, "preserveTraversal")) usage("preserveTraversal must be true");
  const stairs = flag(a.stairs, floors > 1, "stairs");
  const ramps = flag(a.ramps, floors > 1, "ramps");
  const lifts = integer(g.elevators, floors > 1 ? p.elevators ?? 0 : 0, 0, floors > 1 ? 2 : 0, "elevators");
  if (floors === 1 && (stairs || ramps)) usage("vertical connectors require multiple floors");
  if (floors > 1 && !stairs && !ramps && lifts < floors - 1) usage("each deck needs a connector");
  const pits = integer(g.lethalShafts, p.pit ?? 0, 0, 2, "lethalShafts");
  const catwalks = flag(a.catwalks, pits > 0, "catwalks");
  return {
    version, detailing, name, preset, floors, main, routes, stairs, ramps, lifts, pits, catwalks, color: p.color,
    seed: integer(o.seed, 1, 0, 0xffffffff, "seed"),
    size: choice(o.size, p.size ?? "medium", ["small", "medium", "large"], "size"),
    rooms: integer(l.rooms, 3 * floors + routes, 3 * floors, (3 + routes * 2) * floors, "rooms"),
    spawnOpening: 8 * Math.round(20 * scale),
    curves: flag(a.curvedCorridors, !!p.curves, "curvedCorridors"),
    circular: flag(a.circularChambers, !!p.curves, "circularChambers"),
    doors: choice(g.doors, p.doors, ["none", "automatic", "automatic-double", "button"], "doors"),
    water: integer(g.waterReservoirs, p.water ?? 0, 0, 2, "waterReservoirs"),
    crates: choice(d.crates, "none", density, "crates"),
    barrels: choice(d.barrels, "none", density, "barrels"),
    preferCorridors: flag(d.preferCorridors, true, "preferCorridors"),
  };
}
export type LayoutOptions = ReturnType<typeof layoutOptions>;
