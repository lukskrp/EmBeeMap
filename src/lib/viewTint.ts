// Editor-only view tint for world brushes (never exported to game files).
// Default green replaces the old grey so the viewport reads "solid" at a glance;
// triggers keep their own translucent green, so the default here is a muted sage.
export const DEFAULT_WORLD_TINT = "#6AA86A";

/** Legacy grey first for back-compat eyeballs, then the working palette. */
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
