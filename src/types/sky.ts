// Skybox model. Base-JKA skies are reference-only shader names (never bundled);
// generated skies are authored by EmBeeMap and packed from the project file.
// Pure data only — no DOM, no Tauri, safe for the headless CLI/MCP.

export interface SkyPalette {
  /** Top of the dome (#rrggbb). */
  zenith: string;
  /** Horizon band (#rrggbb). */
  horizon: string;
  /** Below the horizon (#rrggbb). */
  ground: string;
  /** Sun/moon disc (#rrggbb). */
  sun: string;
}

export type SkyClouds = "none" | "wispy" | "dense";

export interface GeneratedSky {
  /** Shader base name, safe [a-z0-9_-]+. Exported as skies/<name>. */
  name: string;
  /** Original natural-language prompt (kept for regeneration/audit). */
  description: string;
  palette: SkyPalette;
  stars: boolean;
  clouds: SkyClouds;
  seed: number;
}

/** Common base-JKA sky shader names. Reference-only: verify against scanned GameData before shipping. */
export const BUILTIN_SKIES = [
  "skies/yavin",
  "skies/bespin",
  "skies/tatooine",
  "skies/hoth",
  "skies/dagobah",
  "skies/endor",
  "skies/mustafar",
  "skies/naboo",
  "skies/coruscant",
  "skies/kashyyyk",
  "skies/space",
] as const;

export function skyShaderName(sky: GeneratedSky): string {
  return `skies/${sky.name}`;
}

/** Sanitize a user-supplied name into a safe shader base name. */
export function safeSkyName(raw: string): string | null {
  const v = raw.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return v && v.length <= 48 ? v : null;
}
