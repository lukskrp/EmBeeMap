// Procedural skybox authoring, shared by the editor and the headless CLI/MCP.
// EmBeeMap generates its own skies (no base-JKA asset redistribution): a small
// cubemap TGA + a sky shader whose `skyparms` references it. The project file
// stores only the compact recipe (GeneratedSky); bytes are derived at pack time.
//
// JKA/Q3 farbox skies use six separate images in env/: env/<name>_{up,ft,rt,bk,lf,dn}.tga.
// The project stores only this compact recipe; bytes are derived at pack time.
import { BUILTIN_SKIES, safeSkyName, skyShaderName, type GeneratedSky, type SkyClouds, type SkyPalette } from "../types/sky";

export interface SkyFile {
  path: string;
  data: Uint8Array;
}

/** Deterministic 32-bit string hash (FNV-1a) — same prompt always yields the same sky. */
export function skySeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

type Theme = { name: string; palette: SkyPalette; stars: boolean; clouds: SkyClouds };
const THEMES: Record<string, Theme> = {
  space: {
    name: "space", palette: { zenith: "#05060f", horizon: "#10142c", ground: "#020308", sun: "#dfe8ff" },
    stars: true, clouds: "none",
  },
  night: {
    name: "night", palette: { zenith: "#0a1233", horizon: "#20315f", ground: "#070c1c", sun: "#e6efff" },
    stars: true, clouds: "wispy",
  },
  desert: {
    name: "desert", palette: { zenith: "#1b56a8", horizon: "#e8b878", ground: "#8a6038", sun: "#fff3c4" },
    stars: false, clouds: "wispy",
  },
  ice: {
    name: "ice", palette: { zenith: "#29639c", horizon: "#c7e2f0", ground: "#6f8ba0", sun: "#ffffff" },
    stars: false, clouds: "dense",
  },
  forest: {
    name: "forest", palette: { zenith: "#1a5f7a", horizon: "#9ec9a4", ground: "#284833", sun: "#f6f2c8" },
    stars: false, clouds: "dense",
  },
  twilight: {
    name: "twilight", palette: { zenith: "#27224f", horizon: "#ee7f64", ground: "#3b2a3a", sun: "#ffd09a" },
    stars: true, clouds: "wispy",
  },
  storm: {
    name: "storm", palette: { zenith: "#39424e", horizon: "#78818b", ground: "#252b31", sun: "#c9d1d9" },
    stars: false, clouds: "dense",
  },
  temperate: {
    name: "yavin", palette: { zenith: "#193b78", horizon: "#86a9cc", ground: "#354a35", sun: "#fff0cd" },
    stars: false, clouds: "wispy",
  },
};

function themeFor(description: string): Theme {
  const q = description.toLowerCase();
  if (/\b(space|vacuum|orbit|starfield|deep space|void)\b/.test(q)) return THEMES.space;
  if (/\b(night|midnight|dark|moonlit|stars?)\b/.test(q)) return THEMES.night;
  if (/\b(desert|tatooine|sand|dune|arid|hot)\b/.test(q)) return THEMES.desert;
  if (/\b(ice|snow|hoth|frozen|glacier|arctic)\b/.test(q)) return THEMES.ice;
  if (/\b(jungle|forest|swamp|dagobah|kashyyyk|green|woodland)\b/.test(q)) return THEMES.forest;
  if (/\b(sunset|dusk|dawn|twilight|sunrise|evening)\b/.test(q)) return THEMES.twilight;
  if (/\b(storm|overcast|cloudy|rain|grey|gray|gloom)\b/.test(q)) return THEMES.storm;
  return THEMES.temperate;
}

/** Describe a sky in plain language → a compact, deterministic project recipe. */
export function skyFromDescription(description: string, nameHint?: string): GeneratedSky {
  const text = description.trim() || "temperate blue sky";
  const theme = themeFor(text);
  const seed = skySeed(text);
  const hint = nameHint ? safeSkyName(nameHint) : null;
  const name = hint ?? `gen_${theme.name}_${seed.toString(36).slice(-6)}`;
  let clouds = theme.clouds;
  if (/\b(clear|cloudless|crystal)\b/.test(text.toLowerCase())) clouds = "none";
  else if (/\b(cloudy|dense clouds|overcast)\b/.test(text.toLowerCase())) clouds = "dense";
  return {
    name,
    description: text,
    palette: { ...theme.palette },
    stars: theme.stars || /\bstars?\b/.test(text.toLowerCase()),
    clouds,
    seed,
  };
}

/** Resolve any worldspawn.sky value to a shader name (built-in, scanned, or generated). */
export function isKnownSky(shader: string, generated: GeneratedSky[], scannedShaders: Record<string, unknown>): boolean {
  const key = shader.toLowerCase();
  return (BUILTIN_SKIES as readonly string[]).includes(key)
    || Object.prototype.hasOwnProperty.call(scannedShaders, key)
    || generated.some((s) => skyShaderName(s).toLowerCase() === key);
}

function hexToRgb(hex: string): [number, number, number] {
  const v = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!v) return [128, 128, 128];
  const n = parseInt(v[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const mix = (a: number, b: number, t: number) => Math.round(a + (b - a) * t);
const mix3 = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
  mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t),
];

/** Cheap deterministic hash noise; no random state shared between faces. */
function noise(seed: number, face: number, x: number, y: number): number {
  let h = (seed ^ Math.imul(face + 1, 0x9e3779b9) ^ Math.imul(x + 1, 0x85ebca6b) ^ Math.imul(y + 1, 0xc2b2ae35)) >>> 0;
  h ^= h >>> 16; h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15; h = Math.imul(h, 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function facePixel(sky: GeneratedSky, face: number, x: number, y: number, size: number): [number, number, number] {
  const zen = hexToRgb(sky.palette.zenith);
  const hor = hexToRgb(sky.palette.horizon);
  const gnd = hexToRgb(sky.palette.ground);
  const sun = hexToRgb(sky.palette.sun);
  const ny = Math.min(1, Math.max(0, (y + 0.5) / size));
  let c: [number, number, number] = ny < 0.5 ? mix3(zen, hor, ny * 2) : mix3(hor, gnd, (ny - 0.5) * 2);

  if (face === 5) c = mix3(gnd, zen, (1 - ny) * 0.35); // downward face stays dark

  if (sky.clouds !== "none" && face !== 5) {
    const band = Math.sin(x * 0.055 + face * 1.7) * Math.cos(y * 0.043 + face) + Math.sin((x + y) * 0.021) * 0.7;
    const density = sky.clouds === "dense" ? 0.28 : 0.12;
    const t = Math.max(0, Math.min(1, (band + noise(sky.seed, face, x >> 2, y >> 2) * 0.9 - 0.35) * density));
    c = mix3(c, [235, 238, 242], t);
  }
  if (sky.stars && face !== 5 && ny < 0.75) {
    const n = noise(sky.seed ^ 0x5a17, face, x, y);
    if (n > 0.9965) {
      const bright = 150 + Math.floor(noise(sky.seed, face, x, y + 7) * 105);
      c = [bright, bright, Math.min(255, bright + 12)];
    }
  }
  if (face === 3 && ny > 0.18 && ny < 0.42) { // sun on the "right" face
    const dx = x - size * 0.66, dy = y - size * 0.3;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (d < size * 0.1) c = mix3(c, sun, 1 - d / (size * 0.1));
  }
  return c;
}

/** Uncompressed 24-bit TGA writer (BGR, bottom-up) — no dependencies, works in Node + browser. */
export function skyTga(sky: GeneratedSky, faceSize = 128): Uint8Array {
  const width = faceSize * 4, height = faceSize * 3;
  const header = new Uint8Array(18);
  header[2] = 2; // uncompressed truecolor
  header[12] = width & 255; header[13] = (width >> 8) & 255;
  header[14] = height & 255; header[15] = (height >> 8) & 255;
  header[16] = 24;
  const data = new Uint8Array(18 + width * height * 3);
  data.set(header);
  let p = 18;
  for (let row = 0; row < height; row++) {
    const topRow = height - 1 - row; // TGA origin is bottom-left
    for (let col = 0; col < width; col++) {
      const faceCol = Math.floor(col / faceSize);
      const faceRow = Math.floor(topRow / faceSize);
      let c: [number, number, number] = [0, 0, 0];
      if (faceRow === 0 && faceCol === 1) c = facePixel(sky, 0, col % faceSize, topRow % faceSize, faceSize);
      else if (faceRow === 1) c = facePixel(sky, faceCol + 1, col % faceSize, topRow % faceSize, faceSize);
      else if (faceRow === 2 && faceCol === 1) c = facePixel(sky, 5, col % faceSize, topRow % faceSize, faceSize);
      data[p++] = c[2]; data[p++] = c[1]; data[p++] = c[0]; // BGR
    }
  }
  return data;
}

// JKA/Q3 farbox loads six separate images: env/<name>_{rt,lf,ft,bk,up,dn}.tga.
export const SKY_FACES = [
  { suffix: "up", index: 0 }, { suffix: "ft", index: 1 }, { suffix: "rt", index: 2 },
  { suffix: "bk", index: 3 }, { suffix: "lf", index: 4 }, { suffix: "dn", index: 5 },
] as const;

/** One face as an uncompressed 24-bit TGA (bottom-up BGR). */
export function skyFaceTga(sky: GeneratedSky, face: number, size = 128): Uint8Array {
  const data = new Uint8Array(18 + size * size * 3);
  data[2] = 2; data[12] = size & 255; data[13] = (size >> 8) & 255;
  data[14] = size & 255; data[15] = (size >> 8) & 255; data[16] = 24;
  let p = 18;
  for (let row = 0; row < size; row++) {
    const y = size - 1 - row; // TGA origin is bottom-left
    for (let x = 0; x < size; x++) {
      const c = facePixel(sky, face, x, y, size);
      data[p++] = c[2]; data[p++] = c[1]; data[p++] = c[0];
    }
  }
  return data;
}

export function skyShaderText(sky: GeneratedSky): string {
  return `${skyShaderName(sky)}\n{\n  qer_editorimage env/${sky.name}_ft.tga\n  skyparms env/${sky.name} 128 -\n  surfaceparm noimpact\n  surfaceparm nolightmap\n  surfaceparm nomarks\n  surfaceparm sky\n  q3map_globaltexture\n}\n`;
}

/** All derived files for a generated sky, in GameData-relative pack paths. */
export function skyPackFiles(sky: GeneratedSky): SkyFile[] {
  return [
    ...SKY_FACES.map((f) => ({ path: `env/${sky.name}_${f.suffix}.tga`, data: skyFaceTga(sky, f.index) })),
    { path: `scripts/${sky.name}.shader`, data: new TextEncoder().encode(skyShaderText(sky)) },
  ];
}

/** Base-JKA sky names + scanned shader keys + generated skies, for editor pickers/CLI list. */
export function availableSkies(generated: GeneratedSky[], scannedShaders: Record<string, unknown>): string[] {
  const out = new Set<string>(BUILTIN_SKIES);
  for (const k of Object.keys(scannedShaders)) if (k.startsWith("skies/")) out.add(k);
  for (const s of generated) out.add(skyShaderName(s));
  return [...out].sort();
}
