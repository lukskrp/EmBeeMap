// Editor-only view tint for world brushes (never exported to game files).
// Default green replaces the old grey so the viewport reads "solid" at a glance;
// triggers keep their own translucent green, so the default here is a muted sage.
export const DEFAULT_WORLD_TINT = "#6AA86A";
/** Fallback base under textured faces when tint-in-textured is OFF.
 * Earthy clay brown: missing/slow thumbnails read as soil, never green. */
export const NEUTRAL_TEXTURED_BASE = "#B07A5A";

/** B1 sketch view: architect-diagram paper fill for every world brush.
 * Tint and textures are ignored — layout is the whole story. */
export const SKETCH_PAPER = "#E9E4D8";

/** B1 sketch view: dark-slate edges + paper viewport background. */
export const SKETCH_INK = 0x1F2937;
export const SKETCH_BACKGROUND = "#EFEAE0";

/** Selection blue (fill + edge), shared by scene build + highlight pass. */
export const SELECTION_BLUE = 0x60a5fa;

/** Legacy grey lives in the working palette below for back-compat eyeballs. */
export const TINT_PRESETS: string[] = [
  "#6AA86A", // sage green (default)
  "#C9B99A", // khaki beige
  "#8A8F98", // legacy grey
  "#D6C48F", // sand
  "#B07A5A", // clay
  "#6A8AB0", // slate blue
  "#9A8AC9", // lavender
  "#8A9A5B", // olive
  "#A65D3A", // rust
  "#5BA3A3", // teal
  "#E8DCC0", // cream
  "#4A5568"  // dark slate
];

import { ICE_BLUE } from "./ice";

/** Normalize "#abc" / "abc" / "#AABBCC" to uppercase "#AABBCC". Null on garbage. */
export function normalizeHex(raw: string): string | null {
  const s = raw.trim().replace(/^#/, "");
  const full = s.length === 3 ? s.split("").map((c) => c + c).join("") : s;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return `#${full.toUpperCase()}`;
}

/** "#6AA86A" -> 0x6AA86A. Assumes normalized input. */
export function hexToInt(hex: string): number {
  return parseInt(hex.slice(1), 16);
}

/** Resolve a stored tint (null = default green) to an int. Garbage falls back to default. */
export function tintToInt(tint: string | null | undefined): number {
  if (tint) {
    try { return hexToInt(tint); } catch { /* fall through to default */ }
  }
  return hexToInt(DEFAULT_WORLD_TINT);
}

/**
 * Option A resolver: which base color a world brush gets.
 * - Sketch mode (B1 architect view): always paper — tint and textures ignored.
 * - Flat mode (textures OFF): always the tint (tint IS the flat view).
 * - Textured mode + toggle ON: tint under the faces (legacy look).
 * - Textured mode + toggle OFF (default): clay-brown earth tone so true paint reads.
 */
export function worldBaseColor(opts: {
  showTextures: boolean;
  tintInTextured: boolean;
  tint: string | null | undefined;
  sketch?: boolean;
}): number {
  if (opts.sketch) return hexToInt(SKETCH_PAPER);
  if (!opts.showTextures || opts.tintInTextured) return tintToInt(opts.tint);
  return hexToInt(NEUTRAL_TEXTURED_BASE);
}

/**
 * Overlay fallback: the color a per-face textured overlay shows while its
 * thumbnail loads — and forever when the texture can't be resolved (no asset
 * root, missing file). Non-glass faces blend into the brush base (clay when
 * unselected, blue when selected) instead of flashing white; glass stays
 * white-translucent so the glass look never changes; ice faces read pale
 * blue (the surface-property visual) but still flash blue on selection.
 */
export function overlayFallbackColor(opts: {
  selected: boolean;
  tint: number;
  glassy: boolean;
  icy?: boolean;
}): number {
  if (opts.glassy) return 0xffffff;
  if (opts.icy) return opts.selected ? SELECTION_BLUE : ICE_BLUE;
  return opts.selected ? SELECTION_BLUE : opts.tint;
}

/**
 * Matching edge rule: selected is always blue; sketch mode is always ink;
 * flat mode is always black; textured mode follows the tint only when the
 * toggle is ON, else black.
 */
export function worldEdgeColor(opts: {
  showTextures: boolean;
  tintInTextured: boolean;
  tint: string | null | undefined;
  selected: boolean;
  sketch?: boolean;
}): number {
  if (opts.selected) return SELECTION_BLUE;
  if (opts.sketch) return SKETCH_INK;
  if (!opts.showTextures || !opts.tintInTextured) return 0x000000;
  return tintToInt(opts.tint);
}
