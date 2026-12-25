// Recipe runner: ordered multi-op jobs with one validate-delta gate at the end.
// Steps name CLI commands (place-brick, brush-box, …) with MCP-style JSON args
// (arrays for vecs, numbers for numbers). Intermediate states may be invalid —
// the gate runs once over the whole recipe, so builders can assemble linked
// structures (trigger + objective, capture chains) across steps. Stop on first
// failure; the error names the step. Per-step out/in-place/stdout/dryRun keys
// are rejected: write targets and dry-run live at the recipe level (`run`).
import { CodedError } from "../envelope";
import type { LoadedProject } from "../project";
import { normalizeEditorArrays, parseVec3, resolveRegion } from "./common";
import { validateOp } from "./validate";
import { inspectOp } from "./inspect";
import { placeArchitecture } from "./generation";
import { placeBrickOp, placeGlassOp, placeKitOp, placeEntityOp } from "./place";
import { cutBrushOp, setFieldOp, moveBrushOp, deleteBrushOp, deleteEntityOp } from "./modify";
import { skyboxPlaceOp } from "./skybox";
import { brushBoxOp } from "./box";
import { paintFacesOp } from "./paint";
import { captureZoneOp } from "./zone";
import { dressingFollowOp } from "./follow";
import { alignBrushesOp, distributeBrushesOp } from "./layout";
import { arrayPlaceOp } from "./array";
import { overlapResolveOp } from "./resolve";
import { worldspawnSetOp, skySetOp, skyGenerateOp, siegeBlockSetOp, teamConfigSetOp, teamConfigSeedOp, teamClassAddOp, teamClassRemoveOp } from "./world";
import { siegeObjectiveAddOp } from "./siege";
import { selectionSaveOp, selectionDeleteOp, selectionSaveArgs } from "./selections";
import { stampPlaceOp, mirrorBrushesOp } from "./stamp";
import { waypointAddOp, waypointDeleteOp, waypointLinkOp } from "./waypoints";
import {
  gameDataImportOp, gameDataRemoveOp, gameDataRosterClassAddOp,
  gameDataRosterClassRemoveOp, gameDataRosterClassSetOp,
  gameDataRosterSubclassAddOp, gameDataRosterSubclassMoveOp,
  gameDataRosterSubclassRemoveOp, gameDataRosterSubclassSetOp, gameDataSetOp,
} from "./gameData";

export interface RecipeStep {
  op: string;
  args?: Record<string, unknown>;
  note?: string;
}

export interface RecipeFile {
  version: 1;
  name?: string;
  steps: RecipeStep[];
}

export interface RecipeStepResult {
  step: number;
  op: string;
  note?: string;
  ok: boolean;
  summary?: unknown;
  error?: string;
}

/** Thrown on the first failing step; carries the completed steps for reporting. */
export class RecipeStepError extends CodedError {
  readonly results: RecipeStepResult[];
  constructor(step: number, op: string, cause: CodedError, results: RecipeStepResult[]) {
    super(cause.code, `step ${step} (${op}) failed: ${cause.message}`);
    this.results = results;
  }
}

export const RECIPE_OPS = [
  "place-brick", "place-glass", "place-kit", "place-entity", "architecture-place",
  "brush-box", "skybox-place", "cut-brush", "set-field", "move-brush",
  "delete-brush", "delete-entity",
  "sky-set", "sky-generate", "siege-block-set", "siege-objective-add",
  "teamconfig-set", "teamconfig-seed", "teamconfig-class-add", "teamconfig-class-remove",
  "worldspawn-set", "paint-faces", "capture-zone", "dressing-follow",
  "align-brushes", "distribute-brushes", "array-place", "overlap-resolve",
  "selection-save", "selection-delete", "stamp-place", "mirror-brushes",
  "waypoint-add", "waypoint-link", "waypoint-delete",
  "game-data-import", "game-data-set", "game-data-remove",
  "game-data-roster-class-add", "game-data-roster-class-remove",
  "game-data-roster-class-set", "game-data-roster-subclass-add",
  "game-data-roster-subclass-remove", "game-data-roster-subclass-set",
  "game-data-roster-subclass-move",
  "validate", "inspect",
] as const;

const STEP_WRITE_KEYS = ["out", "inPlace", "stdout", "dryRun", "dry-run"];

/** Shape-check recipe JSON. Throws CodedError("USAGE") with step-accurate errors. */
export function parseRecipe(text: string, source: string): RecipeFile {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new CodedError("USAGE", `recipe ${source} is not valid JSON`);
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new CodedError("USAGE", `recipe ${source} must be an object with version + steps`);
  }
  const r = raw as Record<string, unknown>;
  if (r["version"] !== 1) {
    throw new CodedError("USAGE", `recipe ${source} has unsupported version ${JSON.stringify(r["version"])} (want 1)`);
  }
  if (!Array.isArray(r["steps"]) || r["steps"].length === 0) {
    throw new CodedError("USAGE", `recipe ${source} needs a non-empty "steps" array`);
  }
  if (r["steps"].length > 500) throw new CodedError("USAGE", `recipe ${source} has ${r["steps"].length} steps (max 500)`);
  const steps: RecipeStep[] = r["steps"].map((s, i) => {
    const n = i + 1;
    if (typeof s !== "object" || s === null || Array.isArray(s)) {
      throw new CodedError("USAGE", `recipe ${source} step ${n} must be an object with "op"`);
    }
    const st = s as Record<string, unknown>;
    if (typeof st["op"] !== "string" || !st["op"]) {
      throw new CodedError("USAGE", `recipe ${source} step ${n} needs an "op" string`);
    }
    if (!(RECIPE_OPS as readonly string[]).includes(st["op"])) {
      throw new CodedError("USAGE", `recipe ${source} step ${n}: unknown op "${st["op"]}" (see embee help)`);
    }
    if (st["args"] !== undefined && (typeof st["args"] !== "object" || st["args"] === null || Array.isArray(st["args"]))) {
      throw new CodedError("USAGE", `recipe ${source} step ${n} (${st["op"]}): "args" must be an object`);
    }
    const args = (st["args"] ?? {}) as Record<string, unknown>;
    for (const k of STEP_WRITE_KEYS) {
      if (args[k] !== undefined) {
        throw new CodedError("USAGE", `recipe ${source} step ${n} (${st["op"]}): "${k}" is recipe-level (use run --dry-run / --out)`);
      }
    }
    const note = st["note"];
    if (note !== undefined && typeof note !== "string") {
      throw new CodedError("USAGE", `recipe ${source} step ${n} (${st["op"]}): "note" must be a string`);
    }
    return { op: st["op"] as string, args, ...(typeof note === "string" ? { note } : {}) };
  });
  const name = r["name"];
  return {
    version: 1,
    ...(typeof name === "string" ? { name } : {}),
    steps,
  };
}

// ---------- arg coercion (same JSON shapes as the MCP tools) ----------

function usg(step: number, op: string, msg: string): CodedError {
  return new CodedError("USAGE", `step ${step} (${op}): ${msg}`);
}

function reqStr(args: Record<string, unknown>, key: string, op: string, step: number): string {
  const v = args[key];
  if (typeof v !== "string" || !v) throw usg(step, op, `"${key}" is required`);
  return v;
}

function optStr(args: Record<string, unknown>, key: string): string | undefined {
  const v = args[key];
  return typeof v === "string" ? v : undefined;
}

function optNum(args: Record<string, unknown>, key: string, op: string, step: number): number | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  if (typeof v !== "number" || !Number.isFinite(v)) throw usg(step, op, `"${key}" must be a number`);
  return v;
}

function vecOf(v: unknown, name: string, snap: boolean, op: string, step: number): [number, number, number] {
  if (Array.isArray(v)) {
    if (v.length !== 3 || v.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
      throw usg(step, op, `"${name}" must be [x,y,z]`);
    }
    const [x, y, z] = v as number[];
    return snap ? [Math.round(x / 8) * 8, Math.round(y / 8) * 8, Math.round(z / 8) * 8] : [x, y, z];
  }
  if (typeof v === "string") {
    try {
      return parseVec3(v, name, snap);
    } catch (e) {
      throw usg(step, op, e instanceof Error ? e.message : String(e));
    }
  }
  throw usg(step, op, `"${name}" must be [x,y,z] or "x,y,z"`);
}

function reqVec(args: Record<string, unknown>, key: string, snap: boolean, op: string, step: number): [number, number, number] {
  if (args[key] === undefined) throw usg(step, op, `"${key}" is required`);
  return vecOf(args[key], key, snap, op, step);
}

function optVec(args: Record<string, unknown>, key: string, snap: boolean, op: string, step: number): [number, number, number] | undefined {
  if (args[key] === undefined) return undefined;
  return vecOf(args[key], key, snap, op, step);
}

function strMap(args: Record<string, unknown>, key: string, op: string, step: number): Record<string, string> {
  const raw = args[key];
  if (raw === undefined) return {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw usg(step, op, `"${key}" must be an object`);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== "string" && typeof v !== "number") throw usg(step, op, `"${key}[${k}]" must be a string`);
    out[k] = String(v);
  }
  return out;
}

function sideOf(v: unknown, op: string, step: number): 1 | 2 {
  if (v === undefined) return 1;
  if (v === 1 || v === "1") return 1;
  if (v === 2 || v === "2") return 2;
  throw usg(step, op, `"side" must be 1 or 2`);
}

/** Run one step against the in-memory project. Throws CodedError on failure. */
export function runRecipeStep(proj: LoadedProject, op: string, args: Record<string, unknown>, step: number): unknown {
  switch (op) {
    case "architecture-place": {
      if (Object.keys(args).some((key) => key !== "part")) throw usg(step, op, 'only "part" is supported');
      if (!args.part || typeof args.part !== "object" || Array.isArray(args.part)) throw usg(step, op, '"part" must be an object');
      const placed = placeArchitecture(proj.file.mapDoc, args.part);
      normalizeEditorArrays(proj.file);
      return placed;
    }
    case "place-brick": return placeBrickOp(proj, {
      brick: reqStr(args, "brick", op, step),
      at: reqVec(args, "at", true, op, step),
      texture: optStr(args, "texture"),
      yaw: optNum(args, "yaw", op, step),
      allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
    });
    case "place-glass": return placeGlassOp(proj, {
      glass: reqStr(args, "glass", op, step),
      at: reqVec(args, "at", true, op, step),
      texture: optStr(args, "texture"),
      yaw: optNum(args, "yaw", op, step),
      allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
    });
    case "place-kit": return placeKitOp(proj, {
      kit: reqStr(args, "kit", op, step),
      at: reqVec(args, "at", true, op, step),
      side: sideOf(args["side"], op, step),
    });
    case "place-entity": return placeEntityOp(proj, {
      classname: reqStr(args, "classname", op, step),
      at: reqVec(args, "at", true, op, step),
      set: strMap(args, "set", op, step),
      side: sideOf(args["side"], op, step),
      npcBehavior: optStr(args, "npcBehavior") ?? "guard",
    });
    case "brush-box": {
      const faces = strMap(args, "faces", op, step);
      for (const k of Object.keys(faces)) {
        if (!["px", "nx", "py", "ny", "pz", "nz"].includes(k)) throw usg(step, op, `faces key must be one of px,nx,py,ny,pz,nz (got "${k}")`);
      }
      const texture = optStr(args, "texture");
      if (!texture) throw usg(step, op, `"texture" is required`);
      return brushBoxOp(proj, {
        min: reqVec(args, "min", true, op, step),
        max: reqVec(args, "max", true, op, step),
        texture, faces,
        yaw: optNum(args, "yaw", op, step),
        entity: optStr(args, "entity"),
        set: strMap(args, "set", op, step),
        targetname: optStr(args, "targetname"),
        allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
      });
    }
    case "skybox-place": return skyboxPlaceOp(proj, {
      min: reqVec(args, "min", false, op, step),
      max: reqVec(args, "max", false, op, step),
      lid: (() => { const v = optNum(args, "lid", op, step); if (v === undefined) throw usg(step, op, `"lid" is required`); return v; })(),
      sky: optStr(args, "sky"),
    });
    case "cut-brush": {
      const plane = optStr(args, "plane");
      const mode = optStr(args, "mode");
      if (!plane || !mode) throw usg(step, op, `"plane" and "mode" are required`);
      const rect = args["rect"];
      const parts = Array.isArray(rect) ? rect : typeof rect === "string" ? rect.split(",").map((x) => x.trim()) : [];
      const nums = parts.map((p) => (typeof p === "string" ? Number(p) : p));
      if (nums.length !== 4 || nums.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
        throw usg(step, op, `"rect" must be [u0,v0,u1,v1]`);
      }
      return cutBrushOp(proj, {
        at: reqVec(args, "at", true, op, step),
        radius: optNum(args, "radius", op, step),
        plane, mode,
        rect: [nums[0], nums[1], nums[2], nums[3]],
      });
    }
    case "set-field": return setFieldOp(proj, {
      id: optStr(args, "id"),
      targetname: optStr(args, "targetname"),
      key: optStr(args, "key") ?? "",
      value: optStr(args, "value"),
      remove: args["remove"] === true,
    });
    case "move-brush": {
      const by = vecOf(args["by"], "by", false, op, step);
      return moveBrushOp(proj, {
        at: reqVec(args, "at", true, op, step),
        by: [by[0], by[1], by[2]],
        radius: optNum(args, "radius", op, step),
      });
    }
    case "delete-brush": return deleteBrushOp(proj, {
      at: reqVec(args, "at", true, op, step),
      radius: optNum(args, "radius", op, step),
    });
    case "delete-entity": return deleteEntityOp(proj, {
      id: optStr(args, "id"), targetname: optStr(args, "targetname"),
    });
    case "sky-set": return skySetOp(proj, { sky: reqStr(args, "sky", op, step) });
    case "sky-generate": return skyGenerateOp(proj, {
      description: reqStr(args, "description", op, step),
      name: optStr(args, "name"),
    });
    case "siege-block-set": {
      const patch: Parameters<typeof siegeBlockSetOp>[1] = { team: args["team"] !== "team2" ? "team1" : "team2" };
      if (args["team"] !== "team1" && args["team"] !== "team2") throw usg(step, op, `"team" must be team1 or team2`);
      const ro = args["RequiredObjectives"];
      if (ro !== undefined) patch.RequiredObjectives = typeof ro === "number" ? ro : Number(ro);
      const timed = args["Timed"];
      if (timed !== undefined) patch.Timed = timed === null ? null : Number(timed);
      const atk = args["attackers"];
      if (atk !== undefined) patch.attackers = (atk === 0 || atk === 1 ? atk : Number(atk)) as 0 | 1;
      for (const k of ["UseTeam", "MBModeOverride", "MBModesAllowed", "missionname", "briefing", "wonround", "lostround", "roundover_sound_wewon", "roundover_sound_welost", "roundover_target"] as const) {
        const v = optStr(args, k);
        if (v !== undefined) (patch as unknown as Record<string, unknown>)[k] = v;
      }
      return siegeBlockSetOp(proj, patch);
    }
    case "siege-objective-add": {
      const team = args["team"];
      if (team !== "team1" && team !== "team2") throw usg(step, op, `"team" must be team1 or team2`);
      const index = args["index"];
      if (typeof index !== "number") throw usg(step, op, `"index" is required`);
      const fin = args["final"];
      return siegeObjectiveAddOp(proj, {
        team, index,
        goalname: optStr(args, "goalname"),
        final: fin === -1 || fin === 0 || fin === 1 ? fin : undefined,
        message_team1: optStr(args, "message_team1"),
        message_team2: optStr(args, "message_team2"),
        objdesc: optStr(args, "objdesc"),
      });
    }
    case "teamconfig-set": {
      const eu = args["euAllowed"];
      const team = args["team"];
      if (team !== "team1" && team !== "team2") throw usg(step, op, `"team" must be team1 or team2`);
      return teamConfigSetOp(proj, {
        team,
        name: optStr(args, "name"),
        timePeriod: typeof args["timePeriod"] === "number" ? args["timePeriod"] : undefined,
        euAllowed: eu === 0 || eu === 1 ? eu : undefined,
        friendlyShader: optStr(args, "friendlyShader"),
        classes: Array.isArray(args["classes"]) ? (args["classes"] as unknown[]).map(String) : undefined,
      });
    }
    case "teamconfig-seed": {
      const team = args["team"];
      if (team !== "team1" && team !== "team2") throw usg(step, op, `"team" must be team1 or team2`);
      return teamConfigSeedOp(proj, { team });
    }
    case "teamconfig-class-add": return teamClassAddOp(proj, {
      team: (() => { const t = args["team"]; if (t !== "team1" && t !== "team2") throw usg(step, op, `"team" must be team1 or team2`); return t; })(),
      className: reqStr(args, "className", op, step),
      subclasses: Array.isArray(args["subclasses"]) ? (args["subclasses"] as unknown[]).map(String) : undefined,
    });
    case "teamconfig-class-remove": return teamClassRemoveOp(proj, {
      team: (() => { const t = args["team"]; if (t !== "team1" && t !== "team2") throw usg(step, op, `"team" must be team1 or team2`); return t; })(),
      className: reqStr(args, "className", op, step),
    });
    case "worldspawn-set": return worldspawnSetOp(proj, {
      key: reqStr(args, "key", op, step),
      value: optStr(args, "value"),
      remove: args["remove"] === true,
    });
    case "paint-faces": return paintFacesOp(proj, {
      to: reqStr(args, "to", op, step),
      from: optStr(args, "from"),
      unpainted: args["unpainted"] === true,
      at: optVec(args, "at", true, op, step),
      index: typeof args["index"] === "number" ? args["index"] : undefined,
      radius: optNum(args, "radius", op, step),
      face: typeof args["face"] === "number" ? args["face"] : undefined,
      normal: optVec(args, "normal", false, op, step),
      region: resolveRegion({ region: args["region"], sel: args["sel"] }, proj.file),
    });
    case "capture-zone": {
      const side = args["side"];
      if (side !== undefined && side !== 1 && side !== 2) throw usg(step, op, `"side" must be 1 or 2`);
      if (args["at"] === undefined) throw usg(step, op, `"at" is required`);
      return captureZoneOp(proj, {
        at: vecOf(args["at"], "at", true, op, step),
        side: side as 1 | 2 | undefined,
        stem: optStr(args, "stem"),
        size: optNum(args, "size", op, step),
        height: optNum(args, "height", op, step),
        radius: optNum(args, "radius", op, step),
        usetime: optNum(args, "usetime", op, step),
        spawnflags: optNum(args, "spawnflags", op, step),
        texture: optStr(args, "texture"),
        light: optNum(args, "light", op, step),
        allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
      });
    }
    case "dressing-follow": return dressingFollowOp(proj, {
      brick: optStr(args, "brick") ?? "",
      anchor: optStr(args, "anchor"),
      region: resolveRegion({ region: args["region"], sel: args["sel"] }, proj.file),
      offset: optVec(args, "offset", false, op, step),
      texture: optStr(args, "texture"),
      yaw: optNum(args, "yaw", op, step),
      allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
      limit: optNum(args, "limit", op, step),
    });
    case "align-brushes": return alignBrushesOp(proj, {
      at: optVec(args, "at", true, op, step),
      radius: optNum(args, "radius", op, step),
      region: resolveRegion({ region: args["region"], sel: args["sel"] }, proj.file),
      texture: optStr(args, "texture"),
      origin: optStr(args, "origin"),
      axis: args["axis"] as "x" | "y" | undefined,
      edge: args["edge"] as "min" | "max" | "center" | undefined,
      to: optNum(args, "to", op, step),
    } as Parameters<typeof alignBrushesOp>[1]);
    case "distribute-brushes": return distributeBrushesOp(proj, {
      at: optVec(args, "at", true, op, step),
      radius: optNum(args, "radius", op, step),
      region: resolveRegion({ region: args["region"], sel: args["sel"] }, proj.file),
      texture: optStr(args, "texture"),
      origin: optStr(args, "origin"),
      axis: args["axis"] as "x" | "y" | undefined,
      mode: args["mode"] as "center" | "edge" | undefined,
    } as Parameters<typeof distributeBrushesOp>[1]);
    case "array-place": return arrayPlaceOp(proj, {
      brick: optStr(args, "brick") ?? "",
      at: reqVec(args, "at", true, op, step),
      along: reqVec(args, "along", false, op, step),
      count: (() => { const c = args["count"]; if (typeof c !== "number" || !Number.isFinite(c)) throw usg(step, op, `"count" is required`); return c; })(),
      rows: optNum(args, "rows", op, step),
      rowStep: optVec(args, "rowStep", false, op, step),
      texture: optStr(args, "texture"),
      yaw: optNum(args, "yaw", op, step),
      allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
      limit: optNum(args, "limit", op, step),
    } as Parameters<typeof arrayPlaceOp>[1]);
    case "overlap-resolve": return overlapResolveOp(proj, {
      maxRounds: optNum(args, "maxRounds", op, step),
      strict: args["strict"] === true,
    });
    case "selection-save": return selectionSaveOp(proj, selectionSaveArgs(
      { name: args["name"], region: args["region"], note: args["note"] }
    ));
    case "selection-delete": return selectionDeleteOp(proj, {
      name: reqStr(args, "name", op, step),
    });
    case "waypoint-add": {
      const flags = optNum(args, "flags", op, step);
      const weight = optNum(args, "weight", op, step);
      if (flags !== undefined && (!Number.isInteger(flags) || flags < 0)) throw usg(step, op, `"flags" must be a non-negative integer bitmask`);
      if (weight !== undefined && weight < 0) throw usg(step, op, `"weight" must be a non-negative number`);
      return waypointAddOp(proj, { at: reqVec(args, "at", true, op, step), flags, weight });
    }
    case "waypoint-link": return waypointLinkOp(proj, {
      a: reqStr(args, "a", op, step),
      b: reqStr(args, "b", op, step),
      forceJump: args["forceJump"] === true,
    });
    case "waypoint-delete": return waypointDeleteOp(proj, {
      id: reqStr(args, "id", op, step),
    });
    case "stamp-place": return stampPlaceOp(proj, {
      stamp: reqStr(args, "stamp", op, step),
      at: reqVec(args, "at", true, op, step),
      yaw: optNum(args, "yaw", op, step),
      allowOverlap: args["allowOverlap"] === true || args["allowOverlaps"] === true,
    });
    case "mirror-brushes": {
      const axis = args["axis"];
      if (axis !== "x" && axis !== "y") throw usg(step, op, `"axis" must be x or y`);
      return mirrorBrushesOp(proj, { region: args["region"], sel: args["sel"], axis });
    }
    case "game-data-import": {
      const file = optStr(args, "input") ?? optStr(args, "file");
      if (!file) throw usg(step, op, '"input" is required');
      return gameDataImportOp(proj, {
        path: reqStr(args, "path", op, step), input: file, force: args["force"] === true,
      });
    }
    case "game-data-set": {
      const value = args["value"];
      if (value !== undefined && typeof value !== "string") throw usg(step, op, '"value" must be a string');
      return gameDataSetOp(proj, {
        path: reqStr(args, "path", op, step),
        field: reqStr(args, "field", op, step),
        value,
        block: optStr(args, "block"),
        entry: optStr(args, "entry"),
        occurrence: optNum(args, "occurrence", op, step),
        delete: args["delete"] === true,
        quoted: typeof args["quoted"] === "boolean" ? args["quoted"] : undefined,
      });
    }
    case "game-data-remove": {
      return gameDataRemoveOp(proj, { path: reqStr(args, "path", op, step) });
    }
    case "game-data-roster-class-add": return gameDataRosterClassAddOp(proj, {
      path: reqStr(args, "path", op, step), className: optStr(args, "className"),
    });
    case "game-data-roster-class-remove": {
      const slot = args["slot"];
      if (typeof slot !== "number" || !Number.isInteger(slot)) throw usg(step, op, '"slot" must be an integer');
      return gameDataRosterClassRemoveOp(proj, { path: reqStr(args, "path", op, step), slot });
    }
    case "game-data-roster-class-set": {
      const slot = args["slot"];
      if (typeof slot !== "number" || !Number.isInteger(slot)) throw usg(step, op, '"slot" must be an integer');
      return gameDataRosterClassSetOp(proj, {
        path: reqStr(args, "path", op, step), slot, className: reqStr(args, "className", op, step),
      });
    }
    case "game-data-roster-subclass-add": {
      const classSlot = args["classSlot"];
      if (typeof classSlot !== "number" || !Number.isInteger(classSlot)) throw usg(step, op, '"classSlot" must be an integer');
      return gameDataRosterSubclassAddOp(proj, {
        path: reqStr(args, "path", op, step), classSlot, className: optStr(args, "className"),
      });
    }
    case "game-data-roster-subclass-remove": {
      const classSlot = args["classSlot"];
      if (typeof classSlot !== "number" || !Number.isInteger(classSlot)) throw usg(step, op, '"classSlot" must be an integer');
      return gameDataRosterSubclassRemoveOp(proj, {
        path: reqStr(args, "path", op, step), classSlot, key: reqStr(args, "key", op, step),
      });
    }
    case "game-data-roster-subclass-set": {
      const classSlot = args["classSlot"];
      if (typeof classSlot !== "number" || !Number.isInteger(classSlot)) throw usg(step, op, '"classSlot" must be an integer');
      return gameDataRosterSubclassSetOp(proj, {
        path: reqStr(args, "path", op, step), classSlot, key: reqStr(args, "key", op, step),
        className: reqStr(args, "className", op, step),
      });
    }
    case "game-data-roster-subclass-move": {
      const from = args["from"], to = args["to"];
      if (typeof from !== "number" || !Number.isInteger(from) || typeof to !== "number" || !Number.isInteger(to)) {
        throw usg(step, op, '"from" and "to" must be integers');
      }
      return gameDataRosterSubclassMoveOp(proj, {
        path: reqStr(args, "path", op, step), from, key: reqStr(args, "key", op, step), to,
      });
    }
    case "validate": {
      const env = validateOp(proj);
      return { kind: "validate", ok: env.ok, errors: env.data?.errorCount, warnings: env.data?.warningCount };
    }
    case "inspect": {
      const env = inspectOp(proj);
      return { kind: "inspect", ...env.data };
    }
    default:
      throw new CodedError("USAGE", `step ${step}: unknown op "${op}"`);
  }
}

/**
 * Run every step in order against the same in-memory project. Stops at the
 * first failure, throwing RecipeStepError with the completed steps attached.
 * No write happens here — the caller owns the single end gate + write.
 */
export function runRecipeSteps(proj: LoadedProject, steps: RecipeStep[]): RecipeStepResult[] {
  const results: RecipeStepResult[] = [];
  steps.forEach((s, i) => {
    const n = i + 1;
    try {
      const summary = runRecipeStep(proj, s.op, s.args ?? {}, n);
      results.push({ step: n, op: s.op, ...(s.note ? { note: s.note } : {}), ok: true, summary });
    } catch (e) {
      if (e instanceof CodedError) {
        results.push({ step: n, op: s.op, ...(s.note ? { note: s.note } : {}), ok: false, error: e.message });
        throw new RecipeStepError(n, s.op, e, results);
      }
      throw e;
    }
  });
  return results;
}
