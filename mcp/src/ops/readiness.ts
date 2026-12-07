// Read-only pack readiness: will this project ship a working .pk3?
// Runs the real pack assembler dry (no zip, no write) and classifies every
// used face texture statically: bundled CC0 (ships inside the pk3),
// base-game (resolves from the install — never redistributed), sky shader,
// engine system paths, or unknown (ships with nothing — attach it or
// re-texture). Complements validate: E13/E16 only fire with a scanned asset
// index, while this answers from the project alone.
import { buildPack } from "../../../src/lib/pack";
import { BUILTIN_PACK_TEXTURES } from "../../../src/lib/builtinTextures";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";

export interface ReadinessArgs {
  limit?: number;
}

export interface ReadinessFinding {
  severity: "warn" | "info";
  code: "TEXTURE" | "SKY" | "PACK" | "PRESET" | "MODEL";
  message: string;
}

const BUNDLED = new Set<string>(BUILTIN_PACK_TEXTURES);
const BASE_MARKERS_EXCLUDED = ["kashyyyk", "mymap", "custom", "embeemap_starter"];

type TexClass = "bundled" | "base" | "sky" | "system" | "unknown";

function classify(tex: string): TexClass {
  if (tex.startsWith("system/")) return "system";
  if (tex.includes("/skies/") || tex.startsWith("skies/")) return "sky";
  if (BUNDLED.has(`${tex}.jpg`)) return "bundled";
  if (tex.startsWith("gfx/")) return "base";
  if (tex.startsWith("textures/") && !BASE_MARKERS_EXCLUDED.some((m) => tex.includes(m))) return "base";
  return "unknown";
}

export function readinessOp(proj: LoadedProject, a: ReadinessArgs): Record<string, unknown> {
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  normalizeEditorArrays(proj.file);
  const f = proj.file;
  const mapName = f.mapDoc.mapName || f.siege.mapName || "mymap";

  // Texture census over world + entity brushes, classified statically.
  const byClass: Record<TexClass, number> = { bundled: 0, base: 0, sky: 0, system: 0, unknown: 0 };
  const unknownFaces = new Map<string, number>();
  const bundledFiles = new Set<string>();
  let totalFaces = 0;
  const addFaces = (brushes: { planes: { texture: string }[] }[] | undefined) => {
    for (const b of brushes ?? []) {
      for (const p of b.planes) {
        totalFaces++;
        const c = classify(p.texture);
        byClass[c]++;
        if (c === "unknown") unknownFaces.set(p.texture, (unknownFaces.get(p.texture) ?? 0) + 1);
        if (c === "bundled") bundledFiles.add(`${p.texture}.jpg`);
      }
    }
  };
  addFaces(f.mapDoc.worldBrushes);
  for (const e of f.mapDoc.entities) addFaces(e.brushes);

  // Sky status: generated ships with the pack, anything else must already
  // exist in the install (stock skies do), unset renders void.
  const skyValue = (f.mapDoc.worldspawn?.["sky"] ?? "").trim();
  const generated = (f.generatedSkies ?? []).map((g) => g.name);
  const skyStatus = !skyValue ? "unset"
    : generated.some((n) => skyValue === n || skyValue === `skies/${n}`) ? "generated" : "set";

  // Preset autoPack textures that resolve to nothing shippable.
  const presetFlags: string[] = [];
  for (const p of f.presets ?? []) {
    if (!p.autoPack) continue;
    for (const t of p.textures ?? []) {
      const c = classify(t);
      if (c === "unknown") presetFlags.push(`preset "${p.name}": "${t}" is not bundled or base-game — attach it or re-point the preset`);
    }
  }

  // Real assembler, dry: siege/teamconfig/sky errors + generated entry list.
  const build = buildPack(f.mapDoc, f.siege, f.teamConfigs as never, {
    includeMapSource: false,
    bsp: null,
    extras: [],
    arenaLongName: mapName,
    arenaType: "MB",
    arenaFraglimit: undefined,
    icarus: f.icarusScripts ?? [],
    presetFiles: [],
    generatedSkies: f.generatedSkies ?? [],
  });
  const generatedEntries = build.manifest.map((m) => m.path);
  const generatedBytes = build.manifest.reduce((s, m) => s + m.bytes, 0);

  // Placed models: static census only (bytes resolve from the session index in
  // the editor, never headless). Anything placed needs an editor pack to ship.
  const modelKeys = new Map<string, number>();
  for (const e of f.mapDoc.entities) {
    const m = e.fields["model"];
    if (typeof m === "string" && m.trim()) modelKeys.set(m.trim(), (modelKeys.get(m.trim()) ?? 0) + 1);
  }
  const packedOff = Object.entries((f.modelPack ?? {}) as Record<string, unknown>)
    .filter(([, v]) => v === false).map(([k]) => k);
  const findings: ReadinessFinding[] = [];
  if (modelKeys.size > 0) {
    findings.push({
      severity: "info", code: "MODEL",
      message: `${modelKeys.size} placed model(s) (${[...modelKeys.keys()].slice(0, 3).join(", ")}${modelKeys.size > 3 ? ", …" : ""}) — bytes resolve from the session index, so pack in the editor (Place → Imported models, pack:on)`,
    });
  }
  for (const k of packedOff) {
    findings.push({
      severity: "warn", code: "MODEL",
      message: `model "${k}" is pack:off and ships nothing — clients without the file see a missing model`,
    });
  }
  for (const [tex, n] of [...unknownFaces.entries()].sort((x, y) => y[1] - x[1]).slice(0, limit)) {
    findings.push({
      severity: "warn", code: "TEXTURE",
      message: `"${tex}" on ${n} face(s) ships with nothing (not bundled CC0, not base-game) — attach it in Pack or re-texture`,
    });
  }
  for (const m of presetFlags.slice(0, Math.max(0, limit - findings.length))) {
    findings.push({ severity: "warn", code: "PRESET", message: m });
  }
  if (skyStatus === "unset") {
    findings.push({ severity: "warn", code: "SKY", message: "worldspawn.sky is unset — the sky renders as void (set it in Map Setup → World)" });
  } else if (skyStatus === "set") {
    findings.push({ severity: "info", code: "SKY", message: `sky "${skyValue}" is not project-generated — it must already exist in GameData (stock skies do)` });
  }

  return {
    kind: "pack-readiness",
    mapName,
    sky: { value: skyValue || null, status: skyStatus },
    textures: { total: totalFaces, byClass, unknown: [...unknownFaces.keys()].sort().slice(0, limit) },
    entries: {
      generated: generatedEntries,
      generatedBytes,
      bundledFiles: [...bundledFiles].sort(),
      bsp: "attach the compiled .bsp at pack time (--bsp); clients cannot load the map without it",
    },
    presets: { total: (f.presets ?? []).length, autoPack: (f.presets ?? []).filter((p) => p.autoPack).length, flagged: presetFlags.length },
    models: { total: [...modelKeys.values()].reduce((a, b) => a + b, 0), distinct: [...modelKeys.keys()].sort().slice(0, limit), packOff: packedOff },
    findings,
    truncated: unknownFaces.size > limit,
    packErrors: build.errors,
    packWarnings: build.warnings,
  };
}
