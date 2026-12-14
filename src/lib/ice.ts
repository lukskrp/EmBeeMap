// Ice surface property: slippery faces for JKA/MB2.
// The engine reads slipperiness from the SHADER (surfaceparm slick ->
// SURF_SLICK 0x4000 -> bg_pmove friction skip), never from the .map — so ice
// is a generated surface, not just a texture: pale-blue pixels + a slick
// shader, staged for compile and packed into the .pk3 (same generated-asset
// route as AI skies). Verified end to end with the real q3map2 build, see
// specs/ice-spec.md. Faces opt in by carrying ICE_TEXTURE; DOM-free.
import type { MapDoc } from "../types/entities";
import { boxBrush } from "./sample";
import { buildPlacedEntity } from "./palette";
import { rotateBrushYaw } from "./gizmo";
import type { Brush, EntityInstance } from "../types/entities";

export type V3 = [number, number, number];

/** Full shader path as carried on faces, in exports, and in the index. */
export const ICE_TEXTURE = "textures/embeemap/ice";
/** GameData-relative pack path of the generated slick shader (JKA reads `shaders/`, not `scripts/`). */
export const ICE_SHADER_FILE = "shaders/embeemap_ice.shader";
/** GameData-relative pack path of the generated ice pixels. */
export const ICE_IMAGE_PATH = "textures/embeemap/ice.tga";
/** Viewport swatch/tint for ice faces (no asset thumbnail exists). */
export const ICE_BLUE = 0x9fd8ef;

/** True for the editor-owned ice surface (case-insensitive, like the index). */
export function isIceTexture(tex: string): boolean {
  return tex.trim().toLowerCase() === ICE_TEXTURE;
}

/** The generated slick shader. qer_editorimage points at our own pixels so
 * the shader never depends on a scanned asset. */
export function iceShaderText(): string {
  return `${ICE_TEXTURE}\n{\n  qer_editorimage ${ICE_IMAGE_PATH}\n  surfaceparm slick\n  {\n    map ${ICE_IMAGE_PATH}\n  }\n}\n`;
}

function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x + 1, 0x8da6b343) ^ Math.imul(y + 1, 0xd8163841) ^ seed) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12; h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967295;
}

/** Pale-blue ice pixels with frost noise + sparse cracks. Uncompressed 24-bit
 * TGA (BGR, bottom-up), same writer shape as the sky cubemap faces. */
export function iceTga(size = 128): Uint8Array {
  const data = new Uint8Array(18 + size * size * 3);
  data[2] = 2; // uncompressed truecolor
  data[12] = size & 255; data[13] = (size >> 8) & 255;
  data[14] = size & 255; data[15] = (size >> 8) & 255;
  data[16] = 24;
  let p = 18;
  for (let row = 0; row < size; row++) {
    const y = size - 1 - row; // TGA origin is bottom-left
    for (let x = 0; x < size; x++) {
      const n = hash2(x, y, 0x1ce);
      const crack = hash2(x >> 2, y >> 2, 0x5eed) > 0.986;
      const sparkle = !crack && n > 0.992;
      let r: number, g: number, b: number;
      if (crack) { r = 110; g = 160; b = 200; }
      else if (sparkle) { r = 240; g = 248; b = 252; }
      else {
        const w = Math.round((n - 0.5) * 22);
        r = 168 + w; g = 214 + w; b = 236 + w;
      }
      data[p++] = b; data[p++] = g; data[p++] = r; // BGR
    }
  }
  return data;
}

/** Derived files for the ice surface, in GameData-relative pack paths. */
export function icePackFiles(): { path: string; data: Uint8Array }[] {
  return [
    { path: ICE_IMAGE_PATH, data: iceTga() },
    { path: ICE_SHADER_FILE, data: new TextEncoder().encode(iceShaderText()) },
  ];
}

/** True when staged (prefix-less, see serializeMapForCompiler) map text
 * references the ice surface — the compile stager's trigger. */
export function mapTextUsesIce(mapText: string): boolean {
  return /(^|[\s("'])embeemap\/ice\b/.test(mapText);
}

/** True when any world or brush-entity face carries the ice surface. */
export function mapUsesIce(doc: MapDoc): boolean {
  for (const b of doc.worldBrushes) {
    for (const p of b.planes) if (isIceTexture(p.texture)) return true;
  }
  for (const e of doc.entities) {
    for (const b of e.brushes ?? []) {
      for (const p of b.planes) if (isIceTexture(p.texture)) return true;
    }
  }
  return false;
}

export interface IceDef {
  id: string;
  label: string;
  /** Footprint slab size (x, y, z). */
  size: V3;
  /** Non-ice faces (top face is always the ice surface). */
  texture: string;
  description: string;
}

/** Starter neutral for slab sides (ships with the editor, always resolvable). */
export const ICE_SLAB_SIDE = "textures/embeemap_starter/rock";

export const ICE_DEFS: IceDef[] = [
  {
    id: "ice-floor", label: "Ice floor slab", size: [256, 256, 16],
    texture: ICE_SLAB_SIDE,
    description: "slippery top face (surfaceparm slick) · sides rock · toggle Breakable for func_breakable"
  },
];

export const iceRef = (id: string): string => `ice:${id}`;
export const isIceRef = (ref: string): boolean => ref.startsWith("ice:");
export function iceIdFromRef(ref: string | null): string | null {
  if (!ref || !isIceRef(ref)) return null;
  return ref.slice("ice:".length);
}
export function iceDef(id: string): IceDef {
  const d = ICE_DEFS.find((g) => g.id === id);
  if (!d) throw new Error(`unknown ice "${id}"`);
  return d;
}

const snap8 = (v: number): number => Math.round(v / 8) * 8;

/** Slab brush with the +z (top) face pre-painted ice, sides neutral. */
export function buildIceBrush(origin: V3, def: IceDef, sideTexture: string, yawDeg = 0): Brush {
  const [sx, sy, sz] = def.size;
  const min: V3 = [snap8(origin[0] - sx / 2), snap8(origin[1] - sy / 2), snap8(origin[2])];
  const max: V3 = [snap8(origin[0] + sx / 2), snap8(origin[1] + sy / 2), snap8(origin[2] + sz)];
  const b = boxBrush(min, max, sideTexture || def.texture);
  // boxBrush plane 5 is the +z top face (see sample.ts order).
  if (b.planes[5]) b.planes[5] = { ...b.planes[5], texture: ICE_TEXTURE };
  return rotateBrushYaw(b, origin, yawDeg);
}

/** Breakable slab: func_breakable brush entity carrying health. Origin stays
 * at the world origin (same convention as glass brush entities). */
export function buildIceEntity(origin: V3, def: IceDef, sideTexture: string, yawDeg = 0, health = 10): EntityInstance {
  const brush = buildIceBrush(origin, def, sideTexture, yawDeg);
  const inst = buildPlacedEntity("func_breakable", [0, 0, 0], { health: String(health) });
  inst.origin = [0, 0, 0];
  inst.fields["origin"] = "0 0 0";
  return { ...inst, brushes: [brush] };
}
