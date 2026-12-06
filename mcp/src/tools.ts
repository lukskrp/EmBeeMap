// Tool registry shared by the MCP server. Every tool dispatches to the same
// ops the CLI uses — no parallel logic, no UI store, no in-editor link.
import { validateOp } from "./ops/validate";
import { inspectOp } from "./ops/inspect";
import { exportMapOp, exportSiegeOp } from "./ops/export";
import { paletteOp } from "./ops/palette";
import { registryOp } from "./ops/registry";
import { placeBrickOp, placeGlassOp, placeKitOp, placeEntityOp } from "./ops/place";
import { cutBrushOp, setFieldOp, moveBrushOp, deleteBrushOp, deleteEntityOp } from "./ops/modify";
import { siegeObjectiveAddOp } from "./ops/siege";
import { loadProjectFile } from "./project";
import { CodedError, type Envelope } from "./envelope";
import {
  applyWrite,
  normalizeEditorArrays,
  parseSide,
  parseVec3,
  resolveWriteTarget,
} from "./ops/common";

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

const s = (description: string) => ({ type: "string", description });
const b = (description: string) => ({ type: "boolean", description });
const vec = (description: string) => ({ type: "array", items: { type: "number" }, minItems: 3, maxItems: 3, description });
const rectSchema = { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4, description: "u0,v0,u1,v1 in world units (snapped to 8)" };

const PROJECT = s("absolute or relative path to a .embeemap.json project (source of truth)");
const WRITE = {
  out: s("write to a NEW file at this path (copies-first)"),
  inPlace: b("explicitly overwrite the input project; mutually exclusive with out"),
};

export const TOOLS: ToolDef[] = [
  {
    name: "project_validate",
    description: "Run the app's full E1-E16+W107 validator over a project file. Returns an envelope with counts and every issue.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "project_inspect",
    description: "Read-only summary: map name, counts, entity census, world bbox, spawn/intermission/objective tallies.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "project_read",
    description: "Read and shape-check a project file; returns the parsed .embeemap.json document.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "map_export",
    description: "Derive .map text from the project (no validation gate — compose with project_validate). Without `out`, the text is returned in data.text.",
    inputSchema: { type: "object", properties: { project: PROJECT, out: s("optional output .map path") }, required: ["project"] },
  },
  {
    name: "siege_export",
    description: "Derive .siege text from the project; export errors are refused. Without `out`, the text is returned in data.text.",
    inputSchema: { type: "object", properties: { project: PROJECT, out: s("optional output .siege path") }, required: ["project"] },
  },
  {
    name: "palette_list",
    description: "List droppable point entities + NPCs (optionally filtered by substring).",
    inputSchema: { type: "object", properties: { search: s("optional substring") } },
  },
  {
    name: "registry_list",
    description: "List entity definitions from specs/entity-registry.json, or one classname.",
    inputSchema: { type: "object", properties: { classname: s("optional exact classname") } },
  },
  {
    name: "brick_place",
    description: "Drop a LEGO brick. Contact snap + overlap block apply unless allowOverlaps is set. Returns the new brush bbox.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      brick: s("brick id: floor | wall | cube | step | doorway | crate | supply | barrel"),
      at: vec("drop origin [x,y,z]; grid-snapped to 8"),
      texture: s("optional face shader override"),
      yaw: { type: "number", description: "0-359, normalized to 30-degree stops" },
      allowOverlaps: b("skip contact snap and overlap block (legacy placement)"),
    }, required: ["project", "brick", "at"] },
  },
  {
    name: "glass_place",
    description: "Drop glass or a breakable (window-pane/window-wall/window-breakable/crate-breakable/supply-breakable). Same placement rules as bricks.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      glass: s("glass id"),
      at: vec("drop origin [x,y,z]"),
      texture: s("optional face shader override"),
      yaw: { type: "number", description: "0-359, normalized to 30-degree stops" },
      allowOverlaps: b("skip contact snap and overlap block"),
    }, required: ["project", "glass", "at"] },
  },
  {
    name: "kit_place",
    description: "Drop a pre-linked objective kit (hack-terminal | capture-point | payload-checkpoint). Creates a unique targetname stem + editor group. Note: capture-point stamps objective 2 — add Objective2 to the siege block first or the validate-delta gate will refuse the write.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      kit: s("kit id"), at: vec("ground drop point [x,y,z]"),
      side: { type: "integer", enum: [1, 2], description: "owning team (default 1)" },
    }, required: ["project", "kit", "at"] },
  },
  {
    name: "entity_place",
    description: "Place a point entity or NPC spawn marker. NPCs get sim_side/sim_behavior defaults; `set` fields override.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      classname: s("entity classname"), at: vec("origin [x,y,z]"),
      set: { type: "object", additionalProperties: { type: "string" }, description: "field name -> string value" },
      side: { type: "integer", enum: [1, 2], description: "NPC side default (1|2)" },
      npcBehavior: { type: "string", enum: ["guard", "patrol", "wander"], description: "NPC behavior default" },
    }, required: ["project", "classname", "at"] },
  },
  {
    name: "brush_cut",
    description: "Rectangle through-cut one world brush. Start point resolves to the containing/nearest brush. In keeps the rect; Out punches a hole into up to 4 side strips. Axis-aligned brushes only.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      at: vec("point on the target brush [x,y,z]"),
      radius: { type: "number", description: "max distance to brush center when `at` is outside (default 64)" },
      plane: { type: "string", enum: ["xy", "xz", "yz"], description: "cut face plane" },
      rect: rectSchema,
      mode: { type: "string", enum: ["in", "out"] },
    }, required: ["project", "at", "plane", "rect", "mode"] },
  },
  {
    name: "field_set",
    description: "Set or delete one key on an entity, resolved by stable id or targetname. `origin` keeps the entity origin array in sync.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      id: s("stable entity id (exactly one of id/targetname)"),
      targetname: s("stable targetname (exactly one of id/targetname)"),
      key: s("field name"),
      value: s("new string value (mutually exclusive with remove)"),
      remove: b("delete the field instead"),
    }, required: ["project", "key"] },
  },
  {
    name: "brush_move",
    description: "Translate one world brush by a delta. Moves never block (overlap rule only applies to drops).",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      at: vec("point identifying the brush [x,y,z]"),
      radius: { type: "number", description: "search radius when `at` is outside (default 64)" },
      by: vec("translation delta [dx,dy,dz]"),
    }, required: ["project", "at", "by"] },
  },
  {
    name: "brush_delete",
    description: "Delete one world brush; keeps brushTint/brushSrc parallel arrays aligned.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      at: vec("point identifying the brush [x,y,z]"),
      radius: { type: "number", description: "search radius when `at` is outside (default 64)" },
    }, required: ["project", "at"] },
  },
  {
    name: "entity_delete",
    description: "Delete one entity by id or targetname; cleans group membership.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      id: s("stable entity id (exactly one of id/targetname)"),
      targetname: s("stable targetname (exactly one of id/targetname)"),
    }, required: ["project"] },
  },
  {
    name: "siege_objective_add",
    description: "Add an Objective<index> entry to a team's .siege block. Use this when an objective entity references an index that doesn't exist (E3). Mirrors SiegePanel's add-objective defaults.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      team: { type: "string", enum: ["team1", "team2"], description: "which siege block" },
      index: { type: "integer", minimum: 1, maximum: 32 },
      goalname: s("objective goal text (default 'ACCOMPLISH: new objective')"),
      final: { type: "integer", enum: [-1, 0, 1], description: "-1 non-terminal (default), 0 counts toward RequiredObjectives, 1 instant round end" },
      message_team1: s("optional in-game message to Team 1"),
      message_team2: s("optional in-game message to Team 2"),
      objdesc: s("optional objective description"),
    }, required: ["project", "team", "index"] },
  },
];

function str(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

function vecArg(v: unknown, name: string): string {
  if (Array.isArray(v)) return v.join(",");
  if (typeof v === "string") return v;
  throw new CodedError("USAGE", `${name} must be [x,y,z] or "x,y,z"`);
}

function rectArg(v: unknown): [number, number, number, number] {
  const parts = Array.isArray(v) ? v : typeof v === "string" ? v.split(",").map((x) => x.trim()) : [];
  const n = parts.map((p) => (typeof p === "string" ? Number(p) : p));
  if (n.length !== 4 || n.some((x) => typeof x !== "number" || !Number.isFinite(x))) {
    throw new CodedError("USAGE", 'rect must be [u0,v0,u1,v1] or "u0,v0,u1,v1"');
  }
  return [n[0] as number, n[1] as number, n[2] as number, n[3] as number];
}

function writeTarget(args: Record<string, unknown>, name: string) {
  const out = str(args["out"]);
  const inPlace = args["inPlace"] === true;
  if (out && inPlace) throw new CodedError("USAGE", `${name}: use out OR inPlace, not both`);
  if (!out && !inPlace) throw new CodedError("USAGE", `${name}: specify out (new file) or inPlace: true`);
  return resolveWriteTarget({ out, inPlace }, name);
}

function load(args: Record<string, unknown>) {
  const project = str(args["project"]);
  if (!project) throw new CodedError("USAGE", "project is required");
  return loadProjectFile(project);
}

function writeOp(
  args: Record<string, unknown>,
  name: string,
  mutate: (proj: ReturnType<typeof load>) => Record<string, unknown>
): Envelope<Record<string, unknown>> {
  const target = writeTarget(args, name);
  const proj = load(args);
  return applyWrite(proj, target, mutate);
}

/** Dispatch one tool call. Always returns the shared envelope. */
export function callTool(name: string, args: Record<string, unknown>): Envelope<unknown> {
  switch (name) {
    case "project_validate": return validateOp(load(args));
    case "project_inspect": return inspectOp(load(args));
    case "project_read": {
      const proj = load(args);
      normalizeEditorArrays(proj.file);
      return { ok: true, data: proj.file, error: null, code: null, validation: { errors: [], warnings: [] } };
    }
    case "map_export": {
      const proj = load(args);
      return exportMapOp(proj, str(args["out"]) ?? "-");
    }
    case "siege_export": {
      const proj = load(args);
      return exportSiegeOp(proj, str(args["out"]) ?? "-");
    }
    case "palette_list": return paletteOp(str(args["search"]));
    case "registry_list": return registryOp(str(args["classname"]));
    case "brick_place": return writeOp(args, name, (proj) => {
      const brick = str(args["brick"]);
      if (!brick) throw new CodedError("USAGE", "brick is required");
      const yawRaw = args["yaw"];
      return placeBrickOp(proj, {
        brick,
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        texture: str(args["texture"]),
        yaw: typeof yawRaw === "number" ? yawRaw : undefined,
        allowOverlap: args["allowOverlaps"] === true,
      });
    });
    case "glass_place": return writeOp(args, name, (proj) => {
      const glass = str(args["glass"]);
      if (!glass) throw new CodedError("USAGE", "glass is required");
      const yawRaw = args["yaw"];
      return placeGlassOp(proj, {
        glass,
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        texture: str(args["texture"]),
        yaw: typeof yawRaw === "number" ? yawRaw : undefined,
        allowOverlap: args["allowOverlaps"] === true,
      });
    });
    case "kit_place": return writeOp(args, name, (proj) => {
      const kit = str(args["kit"]);
      if (!kit) throw new CodedError("USAGE", "kit is required");
      const sideRaw = args["side"];
      return placeKitOp(proj, {
        kit,
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        side: parseSide(sideRaw === undefined ? undefined : String(sideRaw)),
      });
    });
    case "entity_place": return writeOp(args, name, (proj) => {
      const classname = str(args["classname"]);
      if (!classname) throw new CodedError("USAGE", "classname is required");
      const setRaw = args["set"];
      const set: Record<string, string> = {};
      if (setRaw && typeof setRaw === "object" && !Array.isArray(setRaw)) {
        for (const [k, v] of Object.entries(setRaw)) {
          if (typeof v === "string" || typeof v === "number") set[k] = String(v);
          else throw new CodedError("USAGE", `set["${k}"] must be a string`);
        }
      }
      const sideRaw = args["side"];
      return placeEntityOp(proj, {
        classname,
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        set,
        side: parseSide(sideRaw === undefined ? undefined : String(sideRaw)),
        npcBehavior: str(args["npcBehavior"]) ?? "guard",
      });
    });
    case "brush_cut": return writeOp(args, name, (proj) => {
      const plane = str(args["plane"]);
      const mode = str(args["mode"]);
      if (!plane || !mode) throw new CodedError("USAGE", "plane and mode are required");
      const radiusRaw = args["radius"];
      return cutBrushOp(proj, {
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
        plane, mode,
        rect: rectArg(args["rect"]),
      });
    });
    case "field_set": return writeOp(args, name, (proj) => setFieldOp(proj, {
      id: str(args["id"]),
      targetname: str(args["targetname"]),
      key: str(args["key"]) ?? "",
      value: str(args["value"]),
      remove: args["remove"] === true,
    }));
    case "brush_move": return writeOp(args, name, (proj) => {
      const radiusRaw = args["radius"];
      const by = parseVec3(vecArg(args["by"], "by"), "by", false);
      return moveBrushOp(proj, {
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        by: [by[0], by[1], by[2]],
        radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
      });
    });
    case "brush_delete": return writeOp(args, name, (proj) => {
      const radiusRaw = args["radius"];
      return deleteBrushOp(proj, {
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
      });
    });
    case "entity_delete": return writeOp(args, name, (proj) => deleteEntityOp(proj, {
      id: str(args["id"]), targetname: str(args["targetname"]),
    }));
    case "siege_objective_add": return writeOp(args, name, (proj) => {
      const team = str(args["team"]);
      if (team !== "team1" && team !== "team2") throw new CodedError("USAGE", "team must be team1 or team2");
      const index = args["index"];
      if (typeof index !== "number") throw new CodedError("USAGE", "index is required");
      const final = args["final"];
      return siegeObjectiveAddOp(proj, {
        team,
        index,
        goalname: str(args["goalname"]),
        final: final === -1 || final === 0 || final === 1 ? final : undefined,
        message_team1: str(args["message_team1"]),
        message_team2: str(args["message_team2"]),
        objdesc: str(args["objdesc"]),
      });
    });
    default:
      throw new CodedError("USAGE", `unknown tool "${name}"`);
  }
}
