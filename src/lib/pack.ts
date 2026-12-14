// .pk3 packer — .pk3 files are plain ZIPs with GameData-relative paths.
// Layout for an MB2 map (see specs/pack-spec.md):
//   maps/<map>.bsp            (attached from compile output — clients need this)
//   maps/<map>.siege          (generated)
//   scripts/<map>.arena       (generated menu listing)
//   ext_data/mb2/teamconfig/<UseTeam>.mbtc  (from team editor, one per side)
//   scripts/*.ibi             (attached ICARUS, optional)
//   gfx/...                   (attached images, optional)

import { zipSync, unzipSync } from "fflate";
import type { MapDoc } from "../types/entities";
import type { SiegeDef } from "../types/siege";
import type { TeamConfig } from "../types/teamconfig";
import { exportSiege } from "./siegeExport";
import { serializeMbtc } from "./mbtc";
import { serializeMap } from "./mapParser";
import { serializeWaypointNetwork, WAYPOINT_EXPORT_LIMIT } from "./waypoints";
import type { IcarusScript } from "../types/icarus";
import { exportBlueprint, exportGuide } from "./icarus";
import { skyPackFiles } from "./sky";
import { icePackFiles, mapUsesIce } from "./ice";
import { safeSkyName } from "../types/sky";
import type { GeneratedSky } from "../types/sky";

export interface PackExtra {
  /** GameData-relative path, e.g. "scripts/myscript.ibi" or "gfx/mp/mplevels/mymap/layout.jpg" */
  path: string;
  data: Uint8Array;
}

export interface PackOptions {
  includeMapSource: boolean;
  bsp?: { fileName: string; data: Uint8Array } | null;
  extras: PackExtra[];
  arenaLongName: string;
  arenaType: string;
  arenaFraglimit?: number;
  /** ICARUS-lite blueprints to pack (scripts/<name>.eib + .txt guide each). */
  icarus?: IcarusScript[];
  /** Preset texture bytes resolved from the asset index (auto-added, listed separately). */
  presetFiles?: PackExtra[];
  /** Session-imported model bytes (+ .skin sidecars), pack-on-demand toggled in Place. */
  modelFiles?: PackExtra[];
  /** Scenario audio bytes (worldspawn.music + roundover sounds), pack-on-demand toggled in Scen. config. */
  audioFiles?: PackExtra[];
  /** AI/procedural skies: shader + cubemap TGA are derived from their recipes. */
  generatedSkies?: GeneratedSky[];
}

export interface PackManifestItem {
  path: string;
  bytes: number;
  source: "generated" | "attached";
  note?: string;
}

export function arenaText(mapName: string, longName: string, type = "MB", fraglimit?: number): string {
  // Mirrors real MB2 arena files (scripts/*.arena), e.g. type "MB" + fraglimit 10.
  const lines = [`{`, `\tmap "${mapName}"`, `\tlongname "${longName}"`];
  if (fraglimit != null) lines.push(`\tfraglimit ${fraglimit}`);
  lines.push(`\ttype "${type}"`, `}`);
  return lines.join("\n") + "\n";
}

export interface PackBuild {
  entries: Record<string, Uint8Array>;
  manifest: PackManifestItem[];
  errors: string[];
  warnings: string[];
}

/** Assemble all pack entries from project state. Pure + testable; IO lives in PackPanel. */
export function buildPack(
  mapDoc: MapDoc,
  siege: SiegeDef,
  teamConfigs: Record<string, TeamConfig>,
  opts: PackOptions
): PackBuild {
  const errors: string[] = [];
  const warnings: string[] = [];
  const entries: Record<string, Uint8Array> = {};
  const manifest: PackManifestItem[] = [];
  const enc = new TextEncoder();
  const put = (path: string, data: Uint8Array | string, source: PackManifestItem["source"], note?: string) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data;
    entries[path] = bytes;
    manifest.push({ path, bytes: bytes.length, source, note });
  };

  const siegeRes = exportSiege(siege);
  errors.push(...siegeRes.errors);
  warnings.push(...siegeRes.warnings);
  put(`maps/${siege.mapName}.siege`, siegeRes.text, "generated");

  put(`scripts/${siege.mapName}.arena`, arenaText(siege.mapName, opts.arenaLongName || siege.mapName, opts.arenaType || "MB", opts.arenaFraglimit), "generated");

  const useTeams = [siege.blocks[siege.teams.team1]?.UseTeam, siege.blocks[siege.teams.team2]?.UseTeam].filter(Boolean) as string[];
  for (const ut of new Set(useTeams)) {
    const cfg = teamConfigs[ut];
    if (!cfg) {
      errors.push(`UseTeam "${ut}" has no team config (create it in the Teams tab)`);
      continue;
    }
    const res = serializeMbtc(cfg);
    errors.push(...res.errors);
    warnings.push(...res.warnings);
    put(`ext_data/mb2/teamconfig/${ut}.mbtc`, res.text, "generated");
  }

  for (const sky of opts.generatedSkies ?? []) {
    if (!safeSkyName(sky.name)) {
      errors.push(`generated sky "${sky.name}": bad shader name`);
      continue;
    }
    for (const f of skyPackFiles(sky)) put(f.path, f.data, "generated", `AI sky: ${sky.description}`);
  }

  // Ice surface: the slick shader + generated pixels ride the pack whenever a
  // face carries the surface (world or brush-entity). Engine reads `shaders/`.
  if (mapUsesIce(mapDoc)) {
    for (const f of icePackFiles()) put(f.path, f.data, "generated", "ice surface: surfaceparm slick (slippery)");
  }

  for (const s of opts.icarus ?? []) {
    if (!/^[A-Za-z0-9_/-]+$/.test(s.name)) { errors.push(`script "${s.name}": bad name (use [A-Za-z0-9_/-])`); continue; }
    put(`scripts/${s.name}.eib`, exportBlueprint(s), "generated", "ICARUS blueprint — compile via BehavEd/IBIze");
    put(`scripts/${s.name}.txt`, exportGuide(s), "generated", "BehavEd recreation guide");
  }

  if (opts.includeMapSource) {
    put(`maps/${mapDoc.mapName}.map`, serializeMap(mapDoc), "generated", "source (optional; not needed by clients)");
  }

  // D4: bot routes ride along as a generated text sidecar (JKA .wnt format).
  // Inert in MB2 (no bots read it), live in base JKA + EmBeeSim dummies.
  const wpNodes = mapDoc.waypoints?.nodes ?? [];
  if (wpNodes.length > 0) {
    const wnt = serializeWaypointNetwork({ nodes: wpNodes });
    const bytes = enc.encode(wnt);
    if (bytes.length > WAYPOINT_EXPORT_LIMIT) {
      warnings.push(`botroutes/${siege.mapName}.wnt would exceed the 512KB game read limit — excluded from pack`);
    } else {
      put(`botroutes/${siege.mapName}.wnt`, bytes, "generated", "bot routes (JKA .wnt; inert in MB2)");
    }
  }

  if (opts.bsp) {
    if (!opts.bsp.fileName.toLowerCase().endsWith(".bsp")) warnings.push(`attached BSP "${opts.bsp.fileName}" should end in .bsp`);
    put(`maps/${siege.mapName}.bsp`, opts.bsp.data, "attached", "compile output (required for clients)");
  } else {
    warnings.push("no .bsp attached — compile first, then attach the .bsp (clients cannot load the map without it)");
  }

  const seen = new Set(Object.keys(entries).map((k) => k.toLowerCase()));
  for (const ex of opts.extras) {
    const clean = ex.path.replace(/\\/g, "/").replace(/^\//, "");
    if (!clean || clean.includes("..")) { errors.push(`extra "${ex.path}": path escapes the pack (rejected)`); continue; }
    if (seen.has(clean.toLowerCase())) { errors.push(`extra "${clean}": duplicate path in pack`); continue; }
    seen.add(clean.toLowerCase());
    put(clean, ex.data, "attached");
  }
  for (const ex of opts.presetFiles ?? []) {
    const clean = ex.path.replace(/\\/g, "/").replace(/^\//, "");
    if (!clean || clean.includes("..")) { errors.push(`preset file "${ex.path}": path escapes the pack (rejected)`); continue; }
    if (seen.has(clean.toLowerCase())) continue; // overlap: explicit map/extra content wins, no duplicate
    seen.add(clean.toLowerCase());
    put(clean, ex.data, "attached", "auto from preset");
  }
  for (const ex of opts.modelFiles ?? []) {
    const clean = ex.path.replace(/\\/g, "/").replace(/^\//, "");
    if (!clean || clean.includes("..")) { errors.push(`model file "${ex.path}": path escapes the pack (rejected)`); continue; }
    if (seen.has(clean.toLowerCase())) continue; // same-file re-drop or explicit extra wins
    seen.add(clean.toLowerCase());
    put(clean, ex.data, "attached", "auto from imported model");
  }
  for (const ex of opts.audioFiles ?? []) {
    const clean = ex.path.replace(/\\/g, "/").replace(/^\//, "");
    if (!clean || clean.includes("..")) { errors.push(`audio file "${ex.path}": path escapes the pack (rejected)`); continue; }
    if (seen.has(clean.toLowerCase())) continue; // same file referenced twice, or explicit extra wins
    seen.add(clean.toLowerCase());
    put(clean, ex.data, "attached", "auto from scenario audio");
  }
  return { entries, manifest, errors, warnings };
}

/** ZIP the entries (fflate, level 6). File name convention: <map>.pk3 */
export function packZip(entries: Record<string, Uint8Array>): Uint8Array {
  return zipSync(entries, { level: 6 });
}

/** Read back a .pk3 for the manifest preview / round-trip test. */
export function listZip(data: Uint8Array): { path: string; bytes: number }[] {
  const out = unzipSync(data);
  return Object.keys(out).sort().map((path) => ({ path, bytes: (out[path] as Uint8Array).length }));
}
