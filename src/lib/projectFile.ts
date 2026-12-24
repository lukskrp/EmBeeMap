// EmBeeMap project file (.embeemap.json): the whole editable project in one JSON doc.
// Exports (.map/.siege/.pk3) are DERIVED artifacts; this file is the source of truth.
// See specs/workflow-spec.md.
import type { MapDoc, Brush, Patch } from "../types/entities";
import type { SiegeDef } from "../types/siege";
import type { TeamConfig } from "../types/teamconfig";
import type { IcarusScript } from "../types/icarus";
import type { Preset } from "../types/presets";
import type { GeneratedSky } from "../types/sky";
import type { GameFilesMap } from "../types/gameData";
import { normalizeAuthoredGameFiles } from "./gameData/persistence";
import type { LayerId } from "./layers";

export const PROJECT_FILE_VERSION = 1;

export interface EditorGroup {
  id: string;
  name: string;
  memberIds: string[];
}

/** Named bbox selection: GUI intent made agent-addressable (--sel / recipe args). */
export interface SelectionDef {
  min: [number, number, number];
  max: [number, number, number];
  note?: string;
}

/** Saved stamp: a frozen fragment of dropped geometry (Place tab library). */
export interface StampDef {
  name: string;
  note?: string;
  anchor: [number, number, number];
  size: [number, number, number];
  entities: { classname: string; fields: Record<string, string>; origin?: [number, number, number]; brushes?: Brush[]; patches?: Patch[] }[];
  worldBrushes: Brush[];
  worldPatches?: Patch[];
  src: ({ brick: string | null; yaw: number } | null)[];
}

export interface EditorState {
  layers?: Partial<Record<LayerId, { visible?: boolean; locked?: boolean }>>;
  groups?: EditorGroup[];
  /** Editor-only world-brush view tint, parallel to mapDoc.worldBrushes. Never exported. */
  brushTint?: (string | null)[];
  /** Editor-only brick provenance, parallel to mapDoc.worldBrushes. Never exported. */
  brushSrc?: ({ brick: string | null; yaw: number } | null)[];
  /** Editor-only reference images (C1 floating overlay), disk names under
   * <projectDir>/reference/ on Tauri, session-only on web. Never exported. */
  referenceImages?: string[];
}

export interface ProjectFile {
  app: "EmBeeMap";
  version: number;
  savedAt: string;
  mapDoc: MapDoc;
  siege: SiegeDef;
  teamConfigs: Record<string, TeamConfig>;
  icarusScripts: IcarusScript[];
  presets?: Preset[];
  /** Imported-model pack-on-demand toggles (false = ship without these bytes). */
  modelPack?: Record<string, boolean>;
  /** Scenario-audio pack-on-demand toggles (false = ship without these bytes). */
  audioPack?: Record<string, boolean>;
  /** Named bbox selections (CLI --sel + recipe args). Optional for back-compat. */
  selections?: Record<string, SelectionDef>;
  /** Saved stamps (Place tab library). Optional for back-compat. */
  stamps?: Record<string, StampDef>;
  /** AI/procedural skybox recipes (bytes derived at pack time). Optional for back-compat. */
  generatedSkies?: GeneratedSky[];
  /** Authored/imported game text documents (FA classes, teams, etc.). Optional for back-compat. */
  gameFiles?: GameFilesMap;
  /** Editor-only state (never exported to game files). Optional for back-compat. */
  editor?: EditorState;
}

export interface ProjectSnapshot {
  mapDoc: MapDoc;
  siege: SiegeDef;
  teamConfigs: Record<string, TeamConfig>;
  icarusScripts: IcarusScript[];
  presets?: Preset[];
  modelPack?: Record<string, boolean>;
  /** Scenario-audio pack-on-demand toggles (false = ship without these bytes). */
  audioPack?: Record<string, boolean>;
  /** Named bbox selections (CLI --sel + recipe args). Optional for back-compat. */
  selections?: Record<string, SelectionDef>;
  /** Saved stamps (Place tab library). Optional for back-compat. */
  stamps?: Record<string, StampDef>;
  generatedSkies?: GeneratedSky[];
  gameFiles?: GameFilesMap;
  editor?: EditorState;
}

export function serializeProject(s: ProjectSnapshot): string {
  const file: ProjectFile = {
    app: "EmBeeMap",
    version: PROJECT_FILE_VERSION,
    savedAt: new Date().toISOString(),
    ...s
  };
  return JSON.stringify(file, null, 2) + "\n";
}

/** Parse + shape-check a project file. Throws with a human message on any problem. */
export function parseProjectFile(text: string): ProjectFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("not valid JSON — is this an .embeemap.json file?");
  }
  if (typeof raw !== "object" || raw === null) throw new Error("project file is not an object");
  const p = raw as Record<string, unknown>;
  if (p["app"] !== "EmBeeMap") throw new Error("not an EmBeeMap project (missing app marker)");
  if (p["version"] !== PROJECT_FILE_VERSION) {
    throw new Error(`unsupported project version ${String(p["version"])} (this build reads v${PROJECT_FILE_VERSION})`);
  }
  for (const k of ["mapDoc", "siege", "teamConfigs", "icarusScripts"]) {
    if (typeof p[k] !== "object" || p[k] === null) throw new Error(`project file is missing "${k}"`);
  }
  if (p["editor"] !== undefined && (typeof p["editor"] !== "object" || p["editor"] === null)) {
    throw new Error('project file has malformed "editor" section');
  }
  if (p["presets"] !== undefined && !Array.isArray(p["presets"])) {
    throw new Error('project file has malformed "presets" section');
  }
  if (p["selections"] !== undefined) {
    if (typeof p["selections"] !== "object" || p["selections"] === null || Array.isArray(p["selections"])) {
      throw new Error('project file has malformed "selections" section');
    }
    const v3 = (v: unknown): v is [number, number, number] =>
      Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
    for (const [name, s] of Object.entries(p["selections"] as Record<string, unknown>)) {
      const sel = s as Record<string, unknown>;
      if (!/^[\w-]+$/.test(name) || typeof sel !== "object" || sel === null || !v3(sel["min"]) || !v3(sel["max"])) {
        throw new Error(`project file has malformed "selections" entry "${name}"`);
      }
    }
  }
  if (p["stamps"] !== undefined) {
    if (typeof p["stamps"] !== "object" || p["stamps"] === null || Array.isArray(p["stamps"])) {
      throw new Error('project file has malformed "stamps" section');
    }
    const v3 = (v: unknown): v is [number, number, number] =>
      Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === "number" && Number.isFinite(n));
    for (const [name, s] of Object.entries(p["stamps"] as Record<string, unknown>)) {
      const st = s as Record<string, unknown>;
      if (!/^[\w-]+$/.test(name) || typeof st !== "object" || st === null ||
        typeof st["name"] !== "string" || !v3(st["anchor"]) || !v3(st["size"]) ||
        !Array.isArray(st["entities"]) || !Array.isArray(st["worldBrushes"]) || !Array.isArray(st["src"])) {
        throw new Error(`project file has malformed "stamps" entry "${name}"`);
      }
    }
  }
  if (p["generatedSkies"] !== undefined) {
    if (!Array.isArray(p["generatedSkies"])) throw new Error('project file has malformed "generatedSkies" section');
    for (const s of p["generatedSkies"] as unknown[]) {
      const g = s as Record<string, unknown>;
      if (typeof g["name"] !== "string" || typeof g["description"] !== "string" || !g["palette"] || typeof g["seed"] !== "number") {
        throw new Error('project file has malformed "generatedSkies" entry');
      }
    }
  }
  if (p["gameFiles"] !== undefined) {
    try {
      p["gameFiles"] = normalizeAuthoredGameFiles(p["gameFiles"]);
    } catch (e) {
      throw new Error(`project file has malformed "gameFiles": ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (p["editor"] !== undefined) {
    const ed = p["editor"] as Record<string, unknown>;
    if (Array.isArray(ed["groups"])) {
      for (const g of ed["groups"] as unknown[]) {
        const gg = g as Record<string, unknown>;
        if (typeof gg["id"] !== "string" || typeof gg["name"] !== "string" || !Array.isArray(gg["memberIds"])) {
          throw new Error('project file has malformed "editor.groups" section');
        }
      }
    }
    if (ed["brushTint"] !== undefined) {
      if (!Array.isArray(ed["brushTint"]) || !(ed["brushTint"] as unknown[]).every((v) => v === null || typeof v === "string")) {
        throw new Error('project file has malformed "editor.brushTint" section');
      }
    }
    if (ed["brushSrc"] !== undefined) {
      const ok = (v: unknown) => v === null || (typeof v === "object" && v !== null &&
        ((v as Record<string, unknown>)["brick"] === null || typeof (v as Record<string, unknown>)["brick"] === "string") &&
        typeof (v as Record<string, unknown>)["yaw"] === "number");
      if (!Array.isArray(ed["brushSrc"]) || !(ed["brushSrc"] as unknown[]).every(ok)) {
        throw new Error('project file has malformed "editor.brushSrc" section');
      }
    }
    if (ed["referenceImages"] !== undefined) {
      if (!Array.isArray(ed["referenceImages"]) ||
        !(ed["referenceImages"] as unknown[]).every((v) => typeof v === "string")) {
        throw new Error('project file has malformed "editor.referenceImages" section');
      }
    }
  }
  const mapDoc = p["mapDoc"] as MapDoc;
  const siege = p["siege"] as SiegeDef;
  if (typeof mapDoc.mapName !== "string" || typeof siege.mapName !== "string") {
    throw new Error("project file has no mapName");
  }
  if (!Array.isArray(mapDoc.entities) || !Array.isArray(mapDoc.worldBrushes)) {
    throw new Error("mapDoc is malformed (entities/worldBrushes must be arrays)");
  }
  return p as unknown as ProjectFile;
}
