// LEGO bricks: fixed-size solid world-brush presets, dropped from the Toolbox.
// All sizes are on-grid multiples of 8. Bricks are structural world brushes,
// so they collide for free — the palette labels them "solid" and no extra flag
// or format change is needed anywhere.
import { createBoxBrush } from "./paint";
import { brushBBox, rotateBrushYaw } from "./gizmo";
import type { Brush } from "../types/entities";

export type V3 = [number, number, number];

export type BrickGroup = "structures" | "props";

export interface BrickDef {
  id: string;
  label: string;
  /** Place-tab subgroup: load-bearing geometry vs dressing. */
  group: BrickGroup;
  /** Overall footprint [sx, sy, sz] — display size and ghost centering. */
  size: V3;
  description: string;
  /** Sensible texture when no paint texture is armed. */
  texture: string;
  /** Default drop yaw (degrees, normalized to 30° stops like R+wheel). Explicit yaw always wins. */
  defaultYaw?: number;
  /**
   * Composite bricks (doorways): convex parts, each [size, offset] where the
   * offset is from the drop center (x/y) and above the drop Z. Omit for the
   * normal single-brick case (one part = the whole footprint). A part may
   * carry its own texture (e.g. lantern head); otherwise the drop texture
   * (or the def default) applies.
   */
  parts?: { size: V3; offset: V3; texture?: string }[];
}

export const BRICK_DEFS: BrickDef[] = [
  { id: "floor", label: "Floor slab", group: "structures", size: [512, 512, 16], description: "solid · stack for bigger floors", texture: "textures/kenney/orange_floor" },
  // Single Wall / Doorway: hold R + wheel for 12 yaw stops (90° = the old Y variants).
  { id: "wall", label: "Wall", group: "structures", size: [512, 16, 256], description: "solid · R+wheel rotates", texture: "textures/kenney/orange_wall" },
  { id: "cube", label: "Cube / pillar", group: "structures", size: [128, 128, 128], description: "solid · pillar or step", texture: "textures/kenney/orange_floor" },
  { id: "step", label: "Stair step", group: "structures", size: [128, 128, 64], description: "solid · half-height — stack for stairs", texture: "textures/kenney/orange_floor" },
  {
    id: "doorway", label: "Doorway", group: "structures", size: [512, 16, 256], description: "solid · 128×192 opening — drops 3 brushes · R+wheel rotates",
    texture: "textures/kenney/orange_wall",
    parts: [
      { size: [192, 16, 256], offset: [-160, 0, 0] },
      { size: [192, 16, 256], offset: [160, 0, 0] },
      { size: [128, 16, 64], offset: [0, 0, 192] }
    ]
  },
  { id: "tallpillar", label: "Tall pillar", group: "structures", size: [128, 128, 512], description: "solid · tall column — stack floors on it", texture: "textures/kenney/orange_wall" },
  { id: "partition", label: "Partition", group: "structures", size: [512, 16, 128], description: "solid · half-height divider · R+wheel rotates", texture: "textures/kenney/orange_wall" },
  {
    id: "windowwall", label: "Window wall", group: "structures", size: [512, 16, 256], description: "solid · window opening — drops 4 brushes · R+wheel rotates",
    texture: "textures/kenney/orange_wall",
    parts: [
      { size: [192, 16, 256], offset: [-160, 0, 0] },
      { size: [192, 16, 256], offset: [160, 0, 0] },
      { size: [128, 16, 96], offset: [0, 0, 0] },
      { size: [128, 16, 64], offset: [0, 0, 192] }
    ]
  },
  {
    id: "corner", label: "L corner", group: "structures", size: [256, 256, 256], description: "solid · L-bend corner — drops 2 brushes · R+wheel rotates",
    texture: "textures/kenney/orange_wall",
    parts: [
      { size: [256, 16, 256], offset: [0, 120, 0] },
      { size: [16, 240, 256], offset: [120, -8, 0] }
    ]
  },
  { id: "dais", label: "Dais", group: "structures", size: [256, 256, 32], description: "solid · raised platform", texture: "textures/kenney/orange_floor" },
  {
    id: "stairs", label: "Staircase", group: "structures", size: [512, 128, 128], description: "solid · 4-step run, climbs +X — drops 4 brushes · R+wheel rotates",
    texture: "textures/kenney/orange_floor",
    parts: [
      { size: [128, 128, 32], offset: [-192, 0, 0] },
      { size: [128, 128, 64], offset: [-64, 0, 0] },
      { size: [128, 128, 96], offset: [64, 0, 0] },
      { size: [128, 128, 128], offset: [192, 0, 0] }
    ]
  },
  { id: "crate", label: "Crate", group: "props", size: [64, 64, 64], description: "solid · dressing", texture: "textures/kenney/orange_floor" },
  { id: "supply", label: "Supply box", group: "props", size: [128, 64, 64], description: "solid · long crate, R+wheel rotates", texture: "textures/kenney/orange_floor" },
  { id: "counter", label: "Bar counter", group: "props", size: [256, 64, 96], description: "solid · 96-high counter · R+wheel rotates", texture: "textures/kenney/orange_floor" },
  {
    id: "table", label: "Table", group: "props", size: [128, 128, 80], description: "solid · pedestal table — drops 2 brushes",
    texture: "textures/kenney/orange_floor",
    parts: [
      { size: [128, 128, 16], offset: [0, 0, 64] },
      { size: [32, 32, 64], offset: [0, 0, 0] }
    ]
  },
  { id: "stool", label: "Stool", group: "props", size: [48, 48, 48], description: "solid · bar stool", texture: "textures/kenney/orange_floor" },
  {
    id: "booth", label: "Booth bench", group: "props", size: [128, 64, 96], description: "solid · seat + backrest — drops 2 brushes · R+wheel rotates",
    texture: "textures/kenney/orange_floor",
    parts: [
      { size: [128, 48, 48], offset: [0, -8, 0] },
      { size: [128, 16, 96], offset: [0, 24, 0] }
    ]
  },
  { id: "bollard", label: "Bollard", group: "props", size: [32, 32, 64], description: "solid · short post", texture: "textures/kenney/orange_floor" },
  { id: "bridge", label: "Plank bridge", group: "props", size: [256, 64, 16], description: "solid · spans gaps · R+wheel rotates", texture: "textures/kenney/orange_floor" },
  {
    id: "barrel", label: "Barrel", group: "props", size: [64, 64, 96], description: "solid · tapered stack — drops 3 brushes · R+wheel rotates",
    texture: "textures/kenney/orange_floor",
    parts: [
      { size: [48, 48, 32], offset: [0, 0, 0] },
      { size: [64, 64, 32], offset: [0, 0, 32] },
      { size: [48, 48, 32], offset: [0, 0, 64] }
    ]
  },
  {
    id: "lantern", label: "Lantern", group: "props", size: [32, 32, 96], description: "solid · diamond light-post: gold pole + teal mirror head (drops yawed 45°) — base under a light",
    texture: "textures/embeemap_starter/gold",
    defaultYaw: 45,
    parts: [
      { size: [16, 16, 64], offset: [0, 0, 0] },
      { size: [32, 32, 32], offset: [0, 0, 64], texture: "textures/embeemap_starter/teal" }
    ]
  }
];

export const brickRef = (id: string): string => `brick:${id}`;
export const isBrickRef = (ref: string): boolean => ref.startsWith("brick:");
export function brickIdFromRef(ref: string | null): string | null {
  if (!ref || !isBrickRef(ref)) return null;
  return ref.slice("brick:".length);
}
export function brickDef(id: string): BrickDef {
  const d = BRICK_DEFS.find((b) => b.id === id);
  if (!d) throw new Error(`unknown brick "${id}"`);
  return d;
}

const snap8 = (v: number): number => Math.round(v / 8) * 8;

/** Single-brick case (simple callers + tests). */
export function buildBrickBrush(origin: V3, size: V3, texture: string): Brush {
  return buildBrickBrushes(origin, { id: "once", label: "once", group: "structures", size, description: "", texture }, texture)[0];
}

/**
 * Plain-language name for a brush, for status bars and headers.
 * Exact brick footprints get their brick label ("Floor slab" — or the given
 * brick id, so a rotated Wall still reads "Wall"); anything else
 * gets its dimensions ("2048×2048×16 brush"); trigger-textured volumes report
 * as trigger volumes. Never null — falls back to "brush".
 */
export function describeBrush(brush: Brush, brickId?: string | null): string {
  if (brush.planes.some((p) => p.texture === "system/trigger")) return "trigger volume";
  if (brickId) {
    try { return brickDef(brickId).label; } catch { /* unknown id — fall through to dims */ }
  }
  const bb = brushBBox(brush);
  if (!bb) return "brush";
  const dims: V3 = [
    Math.round(bb.max[0] - bb.min[0]),
    Math.round(bb.max[1] - bb.min[1]),
    Math.round(bb.max[2] - bb.min[2])
  ];
  const brick = BRICK_DEFS.find((b) => b.size[0] === dims[0] && b.size[1] === dims[1] && b.size[2] === dims[2]);
  if (brick) return brick.label;
  return `${dims[0]}×${dims[1]}×${dims[2]} brush`;
}

/**
 * Every brush a brick drops: one for single bricks, all convex parts for
 * composites (doorways). Each part is centered on the drop's X/Y plus its
 * offset, with its base at the drop Z plus the part's Z offset (stacking works).
 * `yawDeg` rotates the whole set about the drop point (12 stops of 30°);
 * yawed brushes are legal Q3 planes that opt out of stretch logic downstream.
 * Throws on degenerate input (via createBoxBrush).
 */
export function buildBrickBrushes(origin: V3, def: BrickDef, texture: string, yawDeg = 0): Brush[] {
  const parts = def.parts ?? [{ size: def.size, offset: [0, 0, 0] as V3 }];
  return parts.map((p) => {
    const min: V3 = [
      snap8(origin[0] + p.offset[0] - p.size[0] / 2),
      snap8(origin[1] + p.offset[1] - p.size[1] / 2),
      snap8(origin[2] + p.offset[2])
    ];
    const max: V3 = [
      snap8(origin[0] + p.offset[0] + p.size[0] / 2),
      snap8(origin[1] + p.offset[1] + p.size[1] / 2),
      snap8(origin[2] + p.offset[2] + p.size[2])
    ];
    return rotateBrushYaw(createBoxBrush(min, max, p.texture ?? texture), origin, yawDeg);
  });
}
