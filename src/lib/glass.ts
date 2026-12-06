// Glass + breakable placeables: windows (transparent) in breakable and
// unbreakable versions, plus breakable crates. Brush entities (not world
// brushes) so breakables can die in-game via health. Unbreakables use
// func_static; breakable glass uses func_glass; breakable crates use
// func_breakable. Health default 10 (confirmed). Glass texture defaults to the
// conventional Q3 path textures/common/glass — re-pointable via face paint;
// the viewport renders any *glass*/*window* face translucent.
import type { Brush, EntityInstance } from "../types/entities";
import { boxBrush } from "./sample";
import { buildPlacedEntity } from "./palette";
import { rotateBrushYaw } from "./gizmo";

export type V3 = [number, number, number];

export type GlassKind = "func_glass" | "func_breakable" | "func_static";

export interface GlassDef {
  id: string;
  label: string;
  size: V3;
  description: string;
  texture: string;
  classname: GlassKind;
  breakable: boolean;
  health: number;
}

export const GLASS_TEXTURE = "textures/common/glass";

export const GLASS_DEFS: GlassDef[] = [
  {
    id: "window-pane", label: "Window pane", size: [128, 8, 128],
    description: "unbreakable · transparent · R+wheel rotates",
    texture: GLASS_TEXTURE, classname: "func_static", breakable: false, health: 0
  },
  {
    id: "window-wall", label: "Window wall", size: [512, 16, 256],
    description: "unbreakable · big glass wall · R+wheel rotates",
    texture: GLASS_TEXTURE, classname: "func_static", breakable: false, health: 0
  },
  {
    id: "window-breakable", label: "Window (breakable)", size: [128, 8, 128],
    description: "breakable glass · health 10 · shards on break",
    texture: GLASS_TEXTURE, classname: "func_glass", breakable: true, health: 10
  },
  {
    id: "crate-breakable", label: "Crate (breakable)", size: [64, 64, 64],
    description: "breakable crate · health 10 · fires target on break",
    texture: "textures/kenney/orange_floor", classname: "func_breakable", breakable: true, health: 10
  },
  {
    id: "supply-breakable", label: "Supply box (breakable)", size: [128, 64, 64],
    description: "long breakable crate · health 10 · R+wheel rotates",
    texture: "textures/kenney/orange_floor", classname: "func_breakable", breakable: true, health: 10
  }
];

export const glassRef = (id: string): string => `glass:${id}`;
export const isGlassRef = (ref: string): boolean => ref.startsWith("glass:");
export function glassIdFromRef(ref: string | null): string | null {
  if (!ref || !isGlassRef(ref)) return null;
  return ref.slice("glass:".length);
}
export function glassDef(id: string): GlassDef {
  const d = GLASS_DEFS.find((g) => g.id === id);
  if (!d) throw new Error(`unknown glass "${id}"`);
  return d;
}

const snap8 = (v: number): number => Math.round(v / 8) * 8;

/** Any face that should preview translucent in the viewport. */
export function isGlassTexture(tex: string): boolean {
  const k = tex.toLowerCase();
  return k.includes("glass") || k.includes("window");
}

/** Build the single-box brush for a glass/breakable drop (yaw-aware). */
export function buildGlassBrush(origin: V3, def: GlassDef, texture: string, yawDeg = 0): Brush {
  const [sx, sy, sz] = def.size;
  const min: V3 = [snap8(origin[0] - sx / 2), snap8(origin[1] - sy / 2), snap8(origin[2])];
  const max: V3 = [snap8(origin[0] + sx / 2), snap8(origin[1] + sy / 2), snap8(origin[2] + sz)];
  const b = boxBrush(min, max, texture || def.texture);
  return rotateBrushYaw(b, origin, yawDeg);
}

/** Full brush entity for the drop (fields carry health for breakables).
 * Origin stays at the world origin: see kits.ts brushEnt (this build offsets
 * brushes by +origin at compile and the game adds origin again). */
export function buildGlassEntity(origin: V3, def: GlassDef, texture: string, yawDeg = 0): EntityInstance {
  const brush = buildGlassBrush(origin, def, texture, yawDeg);
  const fields: Record<string, string> = {};
  if (def.breakable) fields["health"] = String(def.health);
  if (def.classname === "func_glass") fields["maxshards"] = "8";
  const inst = buildPlacedEntity(def.classname, [0, 0, 0], fields);
  inst.origin = [0, 0, 0];
  inst.fields["origin"] = "0 0 0";
  return { ...inst, brushes: [brush] };
}
