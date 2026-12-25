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
import { siegeBlockSetOp, skyGenerateOp, skyListOp, skySetOp, teamClassAddOp, teamClassRemoveOp, teamConfigSeedOp, teamConfigSetOp, worldspawnSetOp } from "./ops/world";
import { skyboxPlaceOp } from "./ops/skybox";
import { brushBoxOp } from "./ops/box";
import { brushQueryOp } from "./ops/brushes";
import { entityQueryOp } from "./ops/entities";
import { enclosureScanOp } from "./ops/enclosure";
import { lightScanOp } from "./ops/light";
import { readinessOp } from "./ops/readiness";
import { projectDiffOp } from "./ops/diff";
import { captureZoneOp } from "./ops/zone";
import { dressingFollowOp } from "./ops/follow";
import { alignBrushesOp, distributeBrushesOp } from "./ops/layout";
import { arrayPlaceOp } from "./ops/array";
import { supportScanOp } from "./ops/support";
import { facesQueryOp } from "./ops/faces";
import { paintFacesOp } from "./ops/paint";
import { overlapResolveOp } from "./ops/resolve";
import { stampPlaceOp, mirrorBrushesOp } from "./ops/stamp";
import { packProjectOp } from "./ops/pack";
import { loadProjectFile } from "./project";
import { readFileSync } from "node:fs";
import { CodedError, type Envelope } from "./envelope";
import {
  applyWrite,
  commitChange,
  normalizeEditorArrays,
  parseSide,
  parseVec3,
  previewOp,
  resolveRegion,
  resolveWriteTarget,
  validateNow,
} from "./ops/common";
import { parseRecipe, runRecipeSteps, RecipeStepError } from "./ops/recipe";
import { architecturePlaceOp, generateMapOp, layoutScanOp } from "./ops/generation";
import { selectionSaveOp, selectionListOp, selectionDeleteOp, selectionSaveArgs } from "./ops/selections";
import { snapshotSaveOp, snapshotListOp, snapshotRestoreOp, snapshotDeleteOp } from "./ops/snapshots";
import { waypointAddOp, waypointDeleteOp, waypointLinkOp, waypointListOp, waypointValidateOp } from "./ops/waypoints";
import { overlayScoreOp } from "./ops/overlay";
import { bspScanOp } from "./ops/bsp";
import { bspImportOp, buildImportedProject } from "./ops/bsp-import";
import { verifyCompile } from "./ops/compile-verify";
import { buildAssetIndex } from "./ops/uv-resolver";
import { playtestCopyOp, playtestScoreOp } from "./ops/playtest";
import {
  enumListOp, gameDataDiffOp, gameDataImportOp, gameDataListOp, gameDataReadOp,
  gameDataRemoveOp, gameDataRosterClassAddOp, gameDataRosterClassRemoveOp,
  gameDataRosterClassSetOp, gameDataRosterListOp, gameDataRosterSubclassAddOp,
  gameDataRosterSubclassMoveOp, gameDataRosterSubclassRemoveOp,
  gameDataRosterSubclassSetOp, gameDataSetOp, gameDataValidateOp, templateListOp,
} from "./ops/gameData";
import { serializeProject } from "../../src/lib/projectFile";
import { presetNames } from "./ops/layout-options";
import { DETAIL_CHOICES } from "./ops/detail-options";
import { ARCHITECTURE_KINDS } from "./ops/architecture";

export interface ToolDef {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

const s = (description: string) => ({ type: "string", description });
const b = (description: string) => ({ type: "boolean", description });
const vec = (description: string) => ({ type: "array", items: { type: "number" }, minItems: 3, maxItems: 3, description });
const rectSchema = { type: "array", items: { type: "number" }, minItems: 4, maxItems: 4, description: "u0,v0,u1,v1 in world units (snapped to 8)" };

const PROJECT = s("absolute or relative path to a .embeemap.json project (source of truth)");
const density = { type: "string", enum: ["none", "low", "medium", "high"] };
const doorModes = ["automatic-double", "automatic", "button"];
const count = (minimum: number, maximum: number) => ({ type: "integer", minimum, maximum });
const section = (properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, properties });
const WRITE = {
  out: s("write to a NEW file at this path (copies-first)"),
  inPlace: b("explicitly overwrite the input project; mutually exclusive with out"),
};

export const TOOLS: ToolDef[] = [
  {
    name: "generate_map",
    description: "Generate an enclosed project from a deterministic layout. Version 2 (default) builds width-aware shells and reports reservations. Profiles, pillars, ribs, utilities and lighting styles are planned only. Legacy version 1 rejects detailing. Specify out or dryRun: true. Optional compile verification must pass before writing.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      layout: { ...section({
        version: { type: "integer", enum: [1, 2], default: 2 }, name: s("map stem, 1..48 letters, digits, underscores or hyphens"),
        preset: { type: "string", enum: presetNames }, size: { type: "string", enum: ["small", "medium", "large"] },
        seed: count(0, 0xffffffff), floors: count(1, 3),
        layout: section({ rooms: { type: "integer", description: "3 per deck plus up to two bays per route per deck" },
          mainRoutes: count(1, 4), alternativeRoutes: count(0, 3), spawnOpeningScale: { type: "number", minimum: 1, maximum: 2.5 } }),
        architecture: section({ stairs: b("stepped access"), ramps: b("sloped access"), curvedCorridors: b("hub arcs"),
          circularChambers: b("central rings and columns"), catwalks: b("middle deck crossing") }),
        gameplay: section({ doors: { type: "string", enum: [...doorModes, "none"] },
          elevators: count(0, 2), waterReservoirs: count(0, 2), lethalShafts: count(0, 2) }),
        dressing: section({ crates: density, barrels: density, preferCorridors: b("place along corridor walls"),
          preserveTraversal: { const: true } }),
        detailing: section(Object.fromEntries(Object.entries(DETAIL_CHOICES).map(([key, choices]) =>
          [key, { type: "string", enum: choices, default: choices[0] }]))),
      }), not: { required: ["version", "detailing"], properties: { version: { const: 1 } } } },
      out: WRITE.out, dryRun: b("report without writing a project"),
      verifyCompile: b("verify with the locked three-stage compiler"),
      q3map2: s("compiler path for verifyCompile"), verifyWorkdir: s("working directory for verifyCompile"),
    } },
  },
  {
    name: "architecture_place",
    description: "Add one parametric architecture kit at a world anchor. Specify out or inPlace: true.",
    inputSchema: { type: "object", additionalProperties: false, properties: {
      project: PROJECT, ...WRITE, part: {
        type: "object", required: ["kind", "at"],
        description: "Kit with world anchor, optional yaw and texture, plus kind-specific dimensions. Example: {kind:'stairs', at:[1024,0,0], steps:8}.",
        properties: { kind: { type: "string", enum: [...ARCHITECTURE_KINDS, "door", "elevator", "water", "death", "shaft"] },
          at: vec("bottom center [x,y,z]; shaft uses top"), id: s("required unique gameplay kit stem"),
          mode: { type: "string", enum: doorModes }, texture: s("geometry material"),
          ...Object.fromEntries(["yaw", "length", "width", "height", "radius", "segments", "steps", "angle", "start",
            "thickness", "openingWidth", "openingHeight", "speed", "wait"].map(k => [k, { type: "number" }])) },
      },
    }, required: ["project", "part"] },
  },
  {
    name: "layout_scan",
    description: "Read-only static layout diagnostics for clearance, traversal, hazards and entity wiring.",
    inputSchema: { type: "object", additionalProperties: false, properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "project_pack",
    description: "Build a GameData-ready .pk3 from the project (siege + arena + both teamconfigs + bundled CC0 textures + generated skies + botroutes/<map>.wnt when waypoints exist). Pass the compiled BSP path to include maps/<name>.bsp. Refuses on validation errors.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, out: s("output .pk3 path"), bsp: s("optional compiled .bsp to attach"),
      longName: s("arena long name"), arenaType: s("arena type, default MB"), fraglimit: { type: "integer" },
      includeMapSource: b("also pack maps/<name>.map"),
    }, required: ["project", "out"] },
  },
  {
    name: "skybox_place",
    description: "Append a 4-wall + lid skybox shell around the map (inner faces sky, outer/caulk) so the game renders sky instead of void flicker. Bounds are outer dimensions; walls run min-z..lid, lid slab lid..lid+16.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      min: vec("shell outer min corner [x,y,z]"),
      max: vec("shell outer max corner [x,y,z]"),
      lid: { type: "number", description: "wall top / lid bottom Z" },
      sky: s("sky shader key (default textures/skies/yavin)"),
    }, required: ["project", "min", "max", "lid"] },
  },
  {
    name: "brush_box",
    description: "Append one axis-aligned box: world brush, or brush-entity wrapper (trigger_hurt kill volumes, func_ statics). Faces default to one texture with per-direction overrides. Exact bounds (grid-snapped).",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      min: vec("box min corner [x,y,z]"),
      max: vec("box max corner [x,y,z]"),
      texture: s("face texture for all faces (e.g. textures/embeemap_starter/rock)"),
      faces: { type: "object", description: "per-direction overrides {px,nx,py,ny,pz,nz}", additionalProperties: { type: "string" } },
      yaw: { type: "number", description: "optional yaw degrees about the box center (octagon segments, diamond dressing)" },
      entity: s("optional brush-entity classname (e.g. trigger_hurt)"),
      set: { type: "object", additionalProperties: { type: "string" }, description: "entity field name -> string value" },
      targetname: s("optional entity targetname"),
      allowOverlaps: b("skip overlap block for solid boxes (triggers never block)"),
    }, required: ["project", "min", "max", "texture"] },
  },
  {
    name: "brush_query",
    description: "Read-only world-brush inventory: bbox, dims, volume, face/texture census, origin brick, factory-vs-painted face counts, plus a stable bbox-center locator for follow-up --at calls. Filters: point/index/region, texture, origin brick, unpainted, min/max size. Counts always full; matches capped by limit.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      at: vec("point identifying one brush [x,y,z]"),
      index: { type: "integer", description: "world brush index (immediate use only; indices shift on edit)" },
      radius: { type: "number", description: "search radius when `at` is outside (default 64)" },
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "bbox overlap filter [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      texture: s("only brushes with a face carrying this shader"),
      origin: s("only brushes dropped from this brick id"),
      unpainted: b("only brushes with at least one factory-placeholder face"),
      minSize: vec("only brushes with all dims >= [dx,dy,dz]"),
      maxSize: vec("only brushes with all dims <= [dx,dy,dz]"),
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max matches returned (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "enclosure_scan",
    description: "Read-only skybox + kill-volume audit. Sky containment: every world-brush center and entity origin must satisfy all sky-face half-spaces (samples outside flag leak/void flicker). Shell contributors and embedded centers are skipped; a rock pit shell stacked below the skybox reads as outside (opaque, benign — verify no void is visible). Kill coverage: every walkable top (area >= minArea) is sampled at its centroid; covered = kill bbox column below within depth, poking = kill top above the surface, uncovered = void trip. Counts always full.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "only sample points inside [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      depth: { type: "number", description: "how far below a surface kill coverage reaches (default 2048)" },
      minArea: { type: "number", description: "walkable tops below this area are skipped (default 256)" },
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max listed findings (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "light_scan",
    description: "Read-only light coverage estimate (distance heuristic, NO occlusion/shadowing): sample walkable tops on a grid at eye height, level = ambient + sum(I/(1+(d/160)^2)). Reports cells below the dark threshold (default ambient*1.05, or 60 with no ambient) plus the min/p10/median/max distribution. Finds pockets far from any light, not shadowed nooks.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      spacing: { type: "number", description: "sample grid step in units (default 128, min 8)" },
      eye: { type: "number", description: "sample height above each surface (default 64)" },
      dark: { type: "number", description: "below-threshold cutoff (default ambient*1.05, else 60)" },
      minArea: { type: "number", description: "walkable tops below this area are skipped (default 256)" },
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "only sample points inside [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max listed dark cells (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "pack_readiness",
    description: "Read-only ship check: runs the real pack assembler dry (no zip, no write) and classifies every used face texture — bundled CC0 (ships in the pk3), base-game (install-only, never redistributed), sky shader, engine system paths, or unknown (ships with nothing). Reports sky status, generated entries, bundled file list, and preset gaps. Pack-blocking errors surface as validation errors.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max listed unknown textures (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "project_diff",
    description: "Read-only diff between two project files for reviewing iterations: brushes matched by content (unchanged / moved / repainted / moved+repainted / created / deleted — no raw indices, bboxes instead), entities by stable id with field-level changes, texture census delta, worldspawn key diff, siege block changes. Counts always full; detail lists capped.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      against: s("older project file to compare against"),
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max listed entries per section (default 200; counts always full)" },
    }, required: ["project", "against"] },
  },
  {
    name: "support_scan",
    description: "Read-only floor/support audit: spawns + NPC markers vs walkable surface below, trigger volumes vs floor under their footprint, world-brush bottoms vs support (ground plane + connected structures exempt). Statuses ok/far/unsupported/buried; drop allowance configurable. Catches holes like a floorless capture house before compile.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      drop: { type: "number", description: "allowed float above support in units (default 64)" },
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "only sample points inside [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max listed findings (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "capture_zone",
    description: "One-shot objective area: stock capture-point kit (trigger + counter + objective + decomplete, pre-linked) plus the hologram beacon the kit lacks, a glowing floor octagon marking the area, optional overhead light, and the missing Objective2 siege entries both sides need (attacker final 0, defender final -1). Requires walkable floor under the drop point. Everything created is declared in the summary; dryRun previews without writing.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      at: vec("ground drop point [x,y,z]; floor is resolved below it"),
      side: { type: "integer", enum: [1, 2], description: "attacking side (default 1)" },
      stem: s("targetname stem (default first free cap, cap2, ...)"),
      size: { type: "number", description: "trigger footprint edge (default 256)" },
      height: { type: "number", description: "trigger height (default 128)" },
      radius: { type: "number", description: "floor-ring circumradius (default 112)" },
      usetime: { type: "integer", description: "hold-to-capture ms (default 5000)" },
      spawnflags: { type: "integer", description: "trigger spawnflags (default 8: defenders start holding)" },
      texture: s("ring texture (default textures/kenney/light_floor)"),
      light: { type: "integer", description: "overhead light intensity (default 0 = none)" },
      allowOverlaps: b("skip overlap block for the ring bars"),
      dryRun: b("preview the full wiring without writing; mutually exclusive with out/inPlace"),
    }, required: ["project", "at"] },
  },
  {
    name: "entity_query",
    description: "Read-only entity search + target cross-reference. Filters: classname substring, targetname, id, side (1|2 from siegeteam/side/sim_side), region (origin or brush bbox — brush entities at 0,0,0 judge by brushes), free-text search. --xref NAME traces a targetname/id both ways: bearers, incoming links (with via keys), outgoing links with resolution (null = dangling). Counts always full; lists capped by limit.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      classname: s("classname substring filter"),
      targetname: s("exact targetname filter"),
      id: s("exact entity id filter"),
      side: { type: "integer", enum: [1, 2], description: "team side filter" },
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "origin/brush-bbox overlap filter [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      search: s("free-text substring over id/classname/targetname/fields"),
      xref: s("targetname or id to trace both ways (bare xref focuses bearers + incoming)"),
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max listed matches (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "faces_query",
    description: "Read-only face query: per-texture census of all world faces, plus 'still has factory paint' search. Unpainted = face still carries the default placeholder of the object that dropped it (src-stamped brick def textures incl. composite parts, else the global placeholder set). Filters: shader, unpainted, brush, outward normal, region overlap; groupBy=brush rolls matches up per brush. Always reports full counts; matches carry brush/face, outward normal, origin brick, area, and bbox (capped by limit).",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      from: s("only faces with this shader"),
      unpainted: b("only faces still carrying their origin default placeholder"),
      at: vec("point identifying one brush [x,y,z]"),
      index: { type: "integer", description: "world brush index" },
      radius: { type: "number", description: "search radius when `at` is outside (default 64)" },
      normal: vec("outward face direction, e.g. [0,0,1] for tops"),
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "face-bbox overlap filter [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      groupBy: { type: "string", enum: ["brush"], description: "roll up matches per brush (factory-vs-painted counts + stable at locator)" },
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max matches returned (default 200; counts always full)" },
    }, required: ["project"] },
  },
  {
    name: "paint_faces",
    description: "Repaint brush-face textures: single brush (--at point or --index, optionally one --face plane or one --normal direction) or declarative bulk (no selector + --from and/or --unpainted, narrowed by --normal/--region). World brushes only; triggers/system faces need an explicit --from. Bulk without --from and --unpainted is refused. dryRun previews counts without writing.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      to: s("new shader key (e.g. textures/embeemap_starter/sand)"),
      from: s("only repaint faces with this shader (one bulk filter)"),
      unpainted: b("only repaint factory-placeholder faces (other bulk filter; composes with from)"),
      at: vec("point identifying one brush [x,y,z]"),
      index: { type: "integer", description: "world brush index" },
      radius: { type: "number", description: "search radius when `at` is outside (default 64)" },
      face: { type: "integer", description: "single plane index within the brush" },
      normal: vec("outward face direction, e.g. [0,0,1] for tops"),
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "face-bbox overlap filter [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      dryRun: b("preview counts only; mutually exclusive with out/inPlace"),
    }, required: ["project", "to"] },
  },
  {
    name: "dressing_follow",
    description: "Stamp world-geometry dressing relative to existing anchors (default: lanterns under lights). Reads entities as input, writes world brushes only. Each anchor drops straight down onto the highest walkable top at/below it (plus --offset); anchors over void and overlap refusals are skipped and reported, not fatal. Same placement rules as a Toolbox drop.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      brick: s("brick id to stamp (e.g. lantern)"),
      anchor: s("classname substring for anchors (default light)"),
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "only anchors with origin inside [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      offset: vec("drop-point offset from the anchor [dx,dy,dz] (default [0,0,0])"),
      texture: s("optional face shader override"),
      yaw: { type: "number", description: "0-359, normalized to 30-degree stops" },
      allowOverlaps: b("skip contact snap and overlap block"),
      limit: { type: "integer", minimum: 1, maximum: 5000, description: "max anchors considered (default 200)" },
      dryRun: b("preview placements only; mutually exclusive with out/inPlace"),
    }, required: ["project", "brick"] },
  },
  {
    name: "align_brushes",
    description: "Translate world brushes rigidly so one face/center line matches: pick by --region overlap, --texture, or --origin (at least one required), choose --axis x|y and --edge min|max|center, optionally an explicit --to coordinate (default: the selection extreme/mean). Moves never block on overlap. dryRun previews deltas.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "bbox overlap selector [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      texture: s("only brushes with a face carrying this shader"),
      origin: s("only brushes dropped from this brick id"),
      axis: { type: "string", enum: ["x", "y"], description: "alignment axis" },
      edge: { type: "string", enum: ["min", "max", "center"], description: "which line to align" },
      to: { type: "number", description: "explicit target coordinate (default: selection extreme for min/max, mean for center)" },
      dryRun: b("preview deltas only; mutually exclusive with out/inPlace"),
    }, required: ["project", "axis", "edge"] },
  },
  {
    name: "distribute_brushes",
    description: "Evenly space 3+ world brushes along an axis (same selectors as align_brushes, at least one required). Center mode respaces centers between the fixed extremes; edge mode respaces gaps keeping first-min and last-max fixed. Translates rigidly; moves never block. dryRun previews deltas.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "bbox overlap selector [x0,y0,z0,x1,y1,z1]" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      texture: s("only brushes with a face carrying this shader"),
      origin: s("only brushes dropped from this brick id"),
      axis: { type: "string", enum: ["x", "y"], description: "distribution axis" },
      mode: { type: "string", enum: ["center", "edge"], description: "space centers or gaps" },
      dryRun: b("preview deltas only; mutually exclusive with out/inPlace"),
    }, required: ["project", "axis", "mode"] },
  },
  {
    name: "array_place",
    description: "Stamp N copies of a brick along a vector, optionally repeated in rows for a grid. Same placement rules as a Toolbox drop; per-copy overlap refusals are skipped and reported. count x rows capped at 1000.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      brick: s("brick id to stamp"),
      at: vec("first copy drop origin [x,y,z]"),
      along: vec("per-copy step vector [dx,dy,dz]"),
      count: { type: "integer", minimum: 1, maximum: 500, description: "copies along the vector" },
      rows: { type: "integer", minimum: 1, maximum: 500, description: "grid rows (default 1)" },
      rowStep: vec("per-row step vector (required when rows > 1)"),
      texture: s("optional face shader override"),
      yaw: { type: "number", description: "0-359, normalized to 30-degree stops" },
      allowOverlaps: b("skip contact snap and overlap block"),
      limit: { type: "integer", minimum: 1, maximum: 1000, description: "max copies attempted (default 1000)" },
      dryRun: b("preview placements only; mutually exclusive with out/inPlace"),
    }, required: ["project", "brick", "at", "along", "count"] },
  },
  {
    name: "worldspawn_set",
    description: "Set or delete one worldspawn key (ambient fill light, sky, message, music...). Exported to .map verbatim.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      key: s("worldspawn key (e.g. ambient)"),
      value: s("new string value (mutually exclusive with remove)"),
      remove: b("delete the key instead"),
    }, required: ["project", "key"] },
  },
  {
    name: "stamp_place",
    description: "Stamp a saved stamp fragment (Place tab library) at a point: world brushes + linked entities, contact-snapped, overlap-blocked unless allowOverlaps, targetnames remapped so clones never share the source's link graph.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      stamp: s("stamp name (Place tab → Saved stamps)"),
      at: vec("drop point [x,y,z]; the fragment anchor lands on it"),
      yaw: { type: "number", description: "0-359, normalized to 30-degree stops (default 0)" },
      allowOverlap: b("skip contact snap and overlap block"),
      dryRun: b("preview placement only; mutually exclusive with out/inPlace"),
    }, required: ["project", "stamp", "at"] },
  },
  {
    name: "mirror_brushes",
    description: "Mirror world geometry in place across a region's center plane: world brushes overlapping the region, point entities with origins inside it, and overlapping brush-entity brushes (origins stay put). Same ids, same links; entity yaw mirrors across the plane.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "bbox [x0,y0,z0,x1,y1,z1]; mirrors across its center plane" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
      axis: { type: "string", enum: ["x", "y"], description: "mirror axis" },
      dryRun: b("preview counts only; mutually exclusive with out/inPlace"),
    }, required: ["project", "axis"] },
  },
  {
    name: "overlap_resolve",
    description: "Auto-fix W108 coplanar shimmer: trims the younger brush of each same-facing coplanar-overlapping pair to a touching fit (smallest overlap axis first, 8u minimum). Runs rounds with re-scan; reports leftovers (nested/non-axis-aligned) for manual fix.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      maxRounds: { type: "integer", minimum: 1, maximum: 50, description: "re-scan rounds (default 10)" },
      strict: b("fail instead of writing when leftovers remain"),
    }, required: ["project"] },
  },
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
    name: "sky_set",
    description: "Set worldspawn.sky to a shader (e.g. skies/yavin, or a generated skies/<name>). Changes only the .map worldspawn key.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, sky: s("sky shader name") }, required: ["project", "sky"] },
  },
  {
    name: "sky_generate",
    description: "Author a skybox from a plain-language description (deterministic). Adds a generated sky recipe to the project and selects it. Files are derived at pack time: scripts/<name>.shader + env/<name>.tga.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      description: s("e.g. 'dark stormy night with stars' or 'warm desert sunset'"),
      name: s("optional shader base name [a-z0-9_-]{1,48}; derived from description when omitted"),
    }, required: ["project", "description"] },
  },
  {
    name: "sky_list",
    description: "List selectable skies: base JKA names + scanned GameData shaders + generated skies in the project. Read-only.",
    inputSchema: { type: "object", properties: { project: s("optional project file, to include its generated skies") } },
  },
  {
    name: "siege_block_set",
    description: "Configure a side's .siege block: RequiredObjectives, Timed, UseTeam, MBModeOverride/MBModesAllowed, briefing, win/lose text, victory/defeat sounds, roundover_target, attackers. Use this to define the side/objective entries an objective entity points at.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      team: { type: "string", enum: ["team1", "team2"] },
      RequiredObjectives: { type: "integer", minimum: 1, maximum: 32 },
      Timed: { type: ["number", "null"], description: "attacker round seconds; null/omit = defender" },
      UseTeam: s("ext_data/mb2/teamconfig/<UseTeam>.mbtc base name"),
      MBModeOverride: s("game mode override (e.g. 2 for Full Authentic)"),
      MBModesAllowed: s("allowed MB modes list"),
      missionname: s("global mission name"),
      briefing: s("briefing text"), wonround: s("win text"), lostround: s("lose text"),
      roundover_sound_wewon: s("victory sound/music path"), roundover_sound_welost: s("defeat sound/music path"),
      roundover_target: s('usually "siegeend" or empty'),
      attackers: { type: "integer", enum: [0, 1], description: "bot hint: 1 attackers, 0 defenders" },
    }, required: ["project", "team"] },
  },
  {
    name: "teamconfig_set",
    description: "Edit a side's .mbtc team config: name, TimePeriod era bitmask, EUAllowed, FriendlyShader, and the full class roster (in order). Team is resolved through the .siege UseTeam value.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      team: { type: "string", enum: ["team1", "team2"] },
      name: s("display name (required by engine)"),
      timePeriod: { type: "integer", description: "era bitmask, 0 = all eras" },
      euAllowed: { type: "integer", enum: [0, 1] },
      friendlyShader: s("optional friendly shader"),
      classes: { type: "array", items: { type: "string" }, description: "complete ordered class list (.mbch base names)" },
    }, required: ["project", "team"] },
  },
  {
    name: "teamconfig_seed",
    description: "Seed a side with verified stock MBAssets3 Siege classes (Siege1_Rebel / Siege1_Imperial, 6 each). Generic Team1/Team2 sides; no base assets bundled.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, team: { type: "string", enum: ["team1", "team2"] } }, required: ["project", "team"] },
  },
  {
    name: "teamconfig_class_add",
    description: "Add one class (.mbch base name) to a side's team config, with optional subclasses.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      team: { type: "string", enum: ["team1", "team2"] },
      className: s(".mbch base name"),
      subclasses: { type: "array", items: { type: "string" }, description: "optional subclass .mbch names" },
    }, required: ["project", "team", "className"] },
  },
  {
    name: "teamconfig_class_remove",
    description: "Remove one class from a side's team config (refused when it would leave zero classes).",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      team: { type: "string", enum: ["team1", "team2"] },
      className: s(".mbch base name to remove"),
    }, required: ["project", "team", "className"] },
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
  {
    name: "run_recipe",
    description: "Run an ordered multi-op recipe (place/paint/build/query steps in one gate): loads the project once, runs every step against the same in-memory doc with the validate-delta gate applied once at the end, then writes once. Stop on first failure (the error names the step). Per-step write targets are rejected — output belongs to the recipe. Seed by exactly one of project / sourceBsp / sourceMap: a source seed headlessly imports the .bsp/.map first (validate-delta baseline = imported doc errors, out required) and the import summary rides along as `import`; verifyCompile additionally runs the locked 3-stage compile over the final doc (source seeds only).",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      recipe: s("path to a recipe JSON file {version: 1, name?, steps: [{op, args?, note?}]}"),
      steps: { type: "array", description: "inline steps (alternative to recipe file; exactly one of recipe/steps)" },
      sourceBsp: s("seed alternative to project: compiled .bsp to import headlessly (exactly one of project/sourceBsp/sourceMap; mutually exclusive with sourceMap)"),
      sourceMap: s("seed alternative to project: pre-converted .map to import headlessly (exactly one of project/sourceBsp/sourceMap)"),
      assets: { type: "array", items: { type: "string" }, description: "asset dir(s) for the pure UV resolver (source seeds only; string or comma-separated also accepted)" },
      pk3: { type: "array", items: { type: "string" }, description: "pk3 archive(s) for the UV resolver (source seeds only; string or comma-separated also accepted)" },
      verifyCompile: b("run-level locked 3-stage verify compile over the final doc; source seeds only, refuses the write on failure"),
    }, required: [] },
  },
  {
    name: "selection_save",
    description: "Save a named bbox selection into the project file for reuse via sel on any region-capable op, recipe step, or CLI --sel. Names match [A-Za-z0-9_-]+.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      name: s("selection name"),
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "[x0,y0,z0,x1,y1,z1]" },
      note: s("optional note (e.g. what the area is for)"),
    }, required: ["project", "name", "region"] },
  },
  {
    name: "selection_list",
    description: "List saved bbox selections in the project file. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "selection_delete",
    description: "Delete a saved bbox selection from the project file.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, name: s("selection name") }, required: ["project", "name"] },
  },
  {
    name: "snapshot_save",
    description: "Save the project as a named snapshot sidecar (snapshots/<name>.embeemap.json next to the project — byte-identical, directly openable). Overwrites same-named snapshots.",
    inputSchema: { type: "object", properties: { project: PROJECT, name: s("snapshot name [A-Za-z0-9_-], max 48") }, required: ["project", "name"] },
  },
  {
    name: "snapshot_list",
    description: "List saved snapshot sidecars for a project. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "snapshot_restore",
    description: "Replace a project with a saved snapshot (whole-file restore; validate the result after). Writes through out (new file) or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, name: s("snapshot name") }, required: ["project", "name"] },
  },
  {
    name: "snapshot_delete",
    description: "Delete a saved snapshot sidecar.",
    inputSchema: { type: "object", properties: { project: PROJECT, name: s("snapshot name") }, required: ["project", "name"] },
  },
  {
    name: "waypoint_add",
    description: "Drop a bot-route waypoint node at a point (auto-links to the nearest node within 400u, like the game). Returns the new id and its links.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      at: vec("node position [x,y,z]"),
      flags: { type: "integer", minimum: 0, description: "JKA WPFLAG bitmask (default 0)" },
      weight: { type: "number", minimum: 0, description: "goal weight (default 0)" },
    }, required: ["project", "at"] },
  },
  {
    name: "waypoint_list",
    description: "List waypoint nodes with positions, flags, weights, links, and orphan status. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "waypoint_link",
    description: "Toggle the mutual link between two waypoints by id (link when absent, unlink when present). Set forceJump when the edge needs a jump arc.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE,
      a: s("first waypoint id"), b: s("second waypoint id"),
      forceJump: b("mark the a->b direction as a jump arc"),
    }, required: ["project", "a", "b"] },
  },
  {
    name: "waypoint_delete",
    description: "Delete a waypoint node and prune every link pointing at it.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, id: s("waypoint id") }, required: ["project", "id"] },
  },
  {
    name: "waypoint_validate",
    description: "Report only the waypoint E-codes (E21 orphan, E22 blocked/gap, E23 >400u, E24 bad placement). Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "overlay_score",
    description: "Grade a screenshot against the reference overlay at a named camera bookmark (0-100 edge-alignment heuristic). The agent frames the bookmark pose, screenshots it, and iterates on the number. Read-only; screenshots and references must be 8-bit non-interlaced PNG.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      bookmark: s("camera bookmark name (pose is reported back so the agent can reproduce the framing)"),
      screenshot: s("screenshot PNG path, captured at the bookmark pose"),
      reference: s("project reference image name (default: the only image when exactly one)"),
      size: { type: "integer", minimum: 8, maximum: 256, description: "working grid edge (default 64)" },
    }, required: ["project", "bookmark", "screenshot"] },
  },
  {
    name: "playtest_copy",
    description: "Clip the project (region/sel, or the whole map by default) into a playtest-<map> snapshot sidecar — instant play, no q3map2. The project file is untouched. Restore it from Snapshots and walk it in-editor.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      name: s("snapshot name (default playtest-<map>, overwrites)"),
      region: { type: "array", items: { type: "number" }, minItems: 6, maxItems: 6, description: "cordon clip [x0,y0,z0,x1,y1,z1]; mutually exclusive with sel" },
      sel: s("saved selection name (see selection_save); mutually exclusive with region"),
    }, required: ["project"] },
  },
  {
    name: "playtest_score",
    description: "Score every shot-*.png in a recorded playtest run against the reference overlay (C3 math, mean/best/worst plus per-shot poses). Read-only; the agent plays (or replays poses), then iterates on the number.",
    inputSchema: { type: "object", properties: {
      project: PROJECT,
      run: s("run folder name under playtest/ next to the project"),
      reference: s("project reference image name (default: the only image when exactly one)"),
      size: { type: "integer", minimum: 8, maximum: 256, description: "working grid edge (default 64)" },
    }, required: ["project", "run"] },
  },
  {
    name: "bsp_scan",
    description: "Census a compiled .bsp headlessly (RBSP v1): version, lump table, face/vert/entity counts, shader list, bounds. No q3map2, no Tauri — pure bytes. Read-only; the agent loop is: scan a stock map to learn its shape, playtest-copy the project, walk it, playtest-score the screenshots.",
    inputSchema: { type: "object", properties: {
      bsp: s("path to a .bsp file"),
    }, required: ["bsp"] },
  },
  {
    name: "bsp_import",
    description: "Import a compiled .bsp (hash-verified locked q3map2 convert) or a pre-converted .map into a new .embeemap.json project, headlessly: parse -> pure UV restore (--assets/--pk3 resolver, .bsp only) -> origin normalization -> canonicalize -> project assembly -> full validation in the envelope. Exactly one of bsp/map. Standalone import always writes (no baseline project for a validate-delta gate) and reports validation errors via ok:false; verifyCompile additionally runs the locked 3-stage compile + census compare and refuses the write on failure. Writes via out (new file) or inPlace (derived <map>.embeemap.json next to the source).",
    inputSchema: { type: "object", properties: {
      bsp: s("path to a compiled .bsp (converted via the locked hash-verified q3map2; exactly one of bsp/map)"),
      map: s("path to a pre-converted .map (skips the q3map2 convert and UV legs; exactly one of bsp/map)"),
      ...WRITE,
      assets: { type: "array", items: { type: "string" }, description: "asset dir(s) for the pure UV resolver (loose textures, nested .pk3s, shaders/*.shader); string or comma-separated also accepted" },
      pk3: { type: "array", items: { type: "string" }, description: "pk3 archive(s) indexed for the UV resolver; string or comma-separated also accepted" },
      q3map2: s("explicit q3map2 binary path (else EMBEE_Q3MAP2 / src-tauri debug build / PATH); always SHA256-verified before any spawn"),
      verifyCompile: b("run the locked 3-stage verify compile + census compare after import; refuse the write on failure"),
      verifyWorkdir: s("scratch dir for verify-compile staging (default: ephemeral tmpdir)"),
    }, required: [] },
  },
  {
    name: "template_list",
    description: "List built-in MB2/JA game-data templates: format, extensions, entry type, field count, raw-only mode and source citation. Read-only.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "enum_list",
    description: "List built-in game-data enum registries with values, labels and source citations. Read-only.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "game_data_list",
    description: "List authored/imported game text documents stored in a project's gameFiles map with bytes, origin, entries, summary and diagnostics. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT }, required: ["project"] },
  },
  {
    name: "game_data_read",
    description: "Read one authored/imported game text document from the project, with parsed entries and diagnostics. Read-only.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, path: s("game-relative virtual path, e.g. ext_data/mb2/character/Foo.mbch"),
      raw: b("mark result as raw-text view"),
    }, required: ["project", "path"] },
  },
  {
    name: "game_data_import",
    description: "Import a loose text file into the project as an authored game file (detects encoding/BOM, validates path, records originalText for diff). Writes through out or inPlace.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE, path: s("game-relative virtual path"),
      input: s("local file to import"), force: b("replace an existing project path"),
    }, required: ["project", "path", "input"] },
  },
  {
    name: "game_data_set",
    description: "Set or delete a scalar field in one authored game document (optionally scoped to an entry or block). Writes through out or inPlace.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE, path: s("game-relative virtual path"),
      field: s("FA field key, e.g. maxhealth or NewWorldModel"),
      value: s("new value; omit with delete: true"),
      block: s("optional block key to scope the field, e.g. WeaponInfo0"),
      entry: s("optional entry name or 1-based index for block-entry formats"),
      occurrence: { type: "integer", description: "0-based occurrence (default 0)" },
      delete: b("delete every matching field instead of setting a value"),
      quoted: b("force quoted/unquoted output for the written value"),
    }, required: ["project", "path", "field"] },
  },
  {
    name: "game_data_remove",
    description: "Remove an authored/imported game file from the project. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: {
      project: PROJECT, ...WRITE, path: s("game-relative virtual path"),
    }, required: ["project", "path"] },
  },
  {
    name: "game_data_validate",
    description: "Run the shared FA validator over all project gameFiles (or one path): syntax, field types, engine limits, required values, specials, point-buy. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT, path: s("optional game-relative path") }, required: ["project"] },
  },
  {
    name: "game_data_diff",
    description: "Show a line diff of an authored game file against its stored originalText or an explicit --against file. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT, path: s("game-relative path"), against: s("optional local baseline file") }, required: ["project", "path"] },
  },
  {
    name: "game_data_roster_list",
    description: "List class and subclass slots from an authored .mbtc/.team document. Read-only.",
    inputSchema: { type: "object", properties: { project: PROJECT, path: s("game-relative .mbtc/.team path") }, required: ["project", "path"] },
  },
  {
    name: "game_data_roster_class_add",
    description: "Add the next free class slot to an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), className: s("optional initial .mbch/.scl class name") }, required: ["project", "path"] },
  },
  {
    name: "game_data_roster_class_remove",
    description: "Remove a class slot (and its subclasses) from an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), slot: { type: "integer", description: "class slot number (1..6 or 1..16)" } }, required: ["project", "path", "slot"] },
  },
  {
    name: "game_data_roster_class_set",
    description: "Rename a class slot in an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), slot: { type: "integer" }, className: s("new class name") }, required: ["project", "path", "slot", "className"] },
  },
  {
    name: "game_data_roster_subclass_add",
    description: "Add the next free subclass slot to a class in an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), classSlot: { type: "integer", description: "parent class slot number" }, className: s("optional initial subclass name") }, required: ["project", "path", "classSlot"] },
  },
  {
    name: "game_data_roster_subclass_remove",
    description: "Remove a subclass slot from an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), classSlot: { type: "integer" }, key: s("subclass key, e.g. Subclass1") }, required: ["project", "path", "classSlot", "key"] },
  },
  {
    name: "game_data_roster_subclass_set",
    description: "Rename a subclass slot in an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), classSlot: { type: "integer" }, key: s("subclass key"), className: s("new subclass class name") }, required: ["project", "path", "classSlot", "key", "className"] },
  },
  {
    name: "game_data_roster_subclass_move",
    description: "Move a subclass from one class slot to the next free slot of another class in an authored .mbtc/.team document. Writes through out or inPlace.",
    inputSchema: { type: "object", properties: { project: PROJECT, ...WRITE, path: s("game-relative .mbtc/.team path"), from: { type: "integer" }, key: s("subclass key"), to: { type: "integer" } }, required: ["project", "path", "from", "key", "to"] },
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

function stringListArg(v: unknown, name: string): string[] | undefined {
  if (v === undefined) return undefined;
  if (!Array.isArray(v) && typeof v !== "string") throw new CodedError("USAGE", `${name} must be a list or comma-separated string`);
  const parts = Array.isArray(v) ? v : (v as string).split(/[,\n]/);
  return parts.map((p) => String(p).trim()).filter(Boolean);
}

function teamArg(v: unknown): "team1" | "team2" {
  if (v !== "team1" && v !== "team2") throw new CodedError("USAGE", "team must be team1 or team2");
  return v;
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
  // The stdio server dispatches directly, without a JSON Schema validator.
  const schema = TOOLS.find((tool) => tool.name === name)?.inputSchema;
  if (schema?.additionalProperties === false) {
    for (const [key, value] of Object.entries(args)) {
      if (!Object.hasOwn(schema.properties, key)) throw new CodedError("USAGE", `${name}: unknown option ${key}`);
      const { type } = schema.properties[key] as { type: string };
      if (typeof value !== type || value === null || Array.isArray(value) || (typeof value === "string" && !value.trim())) {
        throw new CodedError("USAGE", `${name}: ${key} must be ${type === "string" ? "a non-empty string" : `of type ${type}`}`);
      }
    }
    for (const key of schema.required ?? []) {
      if (!Object.hasOwn(args, key)) throw new CodedError("USAGE", `${name}: ${key} is required`);
    }
  }
  switch (name) {
    case "generate_map": {
      if (args.dryRun && args.verifyCompile) throw new CodedError("USAGE", "verifyCompile cannot be combined with dryRun");
      if (!args.verifyCompile && (args.q3map2 || args.verifyWorkdir)) throw new CodedError("USAGE", "q3map2 and verifyWorkdir require verifyCompile");
      if (!!args.out === !!args.dryRun) throw new CodedError("USAGE", "generate_map requires exactly one of out or dryRun: true");
      return generateMapOp({
        layout: args.layout, out: str(args.out), dryRun: args.dryRun === true,
        verifyCompile: args.verifyCompile === true, q3map2: str(args.q3map2), verifyWorkdir: str(args.verifyWorkdir),
      });
    }
    case "architecture_place": {
      const target = writeTarget(args, name);
      return architecturePlaceOp(load(args), args.part, target);
    }
    case "layout_scan": return layoutScanOp(load(args));
    case "template_list": {
      return { ok: true, data: templateListOp(), error: null, code: null, validation: { errors: [], warnings: [] } };
    }
    case "enum_list": {
      return { ok: true, data: enumListOp(), error: null, code: null, validation: { errors: [], warnings: [] } };
    }
    case "game_data_list": {
      const proj = load(args);
      return { ok: true, data: gameDataListOp(proj), error: null, code: null, validation: validateNow(proj.file) };
    }
    case "game_data_read": {
      const proj = load(args);
      return {
        ok: true,
        data: gameDataReadOp(proj, { path: str(args["path"]) ?? "", raw: args["raw"] === true }),
        error: null, code: null, validation: validateNow(proj.file),
      };
    }
    case "game_data_validate":
      return gameDataValidateOp(load(args), { path: str(args["path"]) });
    case "game_data_diff": {
      const proj = load(args);
      return {
        ok: true,
        data: gameDataDiffOp(proj, { path: str(args["path"]) ?? "", against: str(args["against"]) }),
        error: null, code: null, validation: validateNow(proj.file),
      };
    }
    case "game_data_import": return writeOp(args, name, (proj) => gameDataImportOp(proj, {
      path: str(args["path"]) ?? "",
      input: str(args["input"]) ?? "",
      force: args["force"] === true,
    }));
    case "game_data_set": return writeOp(args, name, (proj) => {
      const occurrence = args["occurrence"];
      if (occurrence !== undefined && typeof occurrence !== "number") {
        throw new CodedError("USAGE", "occurrence must be an integer");
      }
      return gameDataSetOp(proj, {
        path: str(args["path"]) ?? "",
        field: str(args["field"]) ?? "",
        value: typeof args["value"] === "string" ? args["value"] : undefined,
        block: str(args["block"]),
        entry: str(args["entry"]),
        occurrence: typeof occurrence === "number" ? occurrence : undefined,
        delete: args["delete"] === true,
        quoted: typeof args["quoted"] === "boolean" ? args["quoted"] : undefined,
      });
    });
    case "game_data_remove": return writeOp(args, name, (proj) =>
      gameDataRemoveOp(proj, { path: str(args["path"]) ?? "" }));
    case "game_data_roster_list": {
      const proj = load(args);
      return {
        ok: true,
        data: gameDataRosterListOp(proj, { path: str(args["path"]) ?? "" }),
        error: null, code: null, validation: validateNow(proj.file),
      };
    }
    case "game_data_roster_class_add": return writeOp(args, name, (proj) =>
      gameDataRosterClassAddOp(proj, { path: str(args["path"]) ?? "", className: str(args["className"]) }));
    case "game_data_roster_class_remove": return writeOp(args, name, (proj) => {
      const slot = args["slot"];
      if (typeof slot !== "number" || !Number.isInteger(slot)) throw new CodedError("USAGE", "slot must be an integer");
      return gameDataRosterClassRemoveOp(proj, { path: str(args["path"]) ?? "", slot });
    });
    case "game_data_roster_class_set": return writeOp(args, name, (proj) => {
      const slot = args["slot"];
      if (typeof slot !== "number" || !Number.isInteger(slot)) throw new CodedError("USAGE", "slot must be an integer");
      return gameDataRosterClassSetOp(proj, {
        path: str(args["path"]) ?? "", slot, className: str(args["className"]) ?? "",
      });
    });
    case "game_data_roster_subclass_add": return writeOp(args, name, (proj) => {
      const classSlot = args["classSlot"];
      if (typeof classSlot !== "number" || !Number.isInteger(classSlot)) throw new CodedError("USAGE", "classSlot must be an integer");
      return gameDataRosterSubclassAddOp(proj, {
        path: str(args["path"]) ?? "", classSlot, className: str(args["className"]),
      });
    });
    case "game_data_roster_subclass_remove": return writeOp(args, name, (proj) => {
      const classSlot = args["classSlot"];
      if (typeof classSlot !== "number" || !Number.isInteger(classSlot)) throw new CodedError("USAGE", "classSlot must be an integer");
      return gameDataRosterSubclassRemoveOp(proj, {
        path: str(args["path"]) ?? "", classSlot, key: str(args["key"]) ?? "",
      });
    });
    case "game_data_roster_subclass_set": return writeOp(args, name, (proj) => {
      const classSlot = args["classSlot"];
      if (typeof classSlot !== "number" || !Number.isInteger(classSlot)) throw new CodedError("USAGE", "classSlot must be an integer");
      return gameDataRosterSubclassSetOp(proj, {
        path: str(args["path"]) ?? "", classSlot, key: str(args["key"]) ?? "",
        className: str(args["className"]) ?? "",
      });
    });
    case "game_data_roster_subclass_move": return writeOp(args, name, (proj) => {
      const from = args["from"], to = args["to"];
      if (typeof from !== "number" || !Number.isInteger(from)
        || typeof to !== "number" || !Number.isInteger(to)) {
        throw new CodedError("USAGE", "from and to must be integers");
      }
      return gameDataRosterSubclassMoveOp(proj, {
        path: str(args["path"]) ?? "", from, key: str(args["key"]) ?? "", to,
      });
    });
    case "project_pack": {
      const out = str(args["out"]);
      if (!out) throw new CodedError("USAGE", "out is required");
      const frag = args["fraglimit"];
      return packProjectOp(load(args), {
        out,
        bsp: str(args["bsp"]),
        longName: str(args["longName"]),
        arenaType: str(args["arenaType"]),
        fraglimit: typeof frag === "number" ? frag : undefined,
        includeMapSource: args["includeMapSource"] === true,
      });
    }
    case "skybox_place": return writeOp(args, name, (proj) => skyboxPlaceOp(proj, {
      min: parseVec3(vecArg(args["min"], "min"), "min", false),
      max: parseVec3(vecArg(args["max"], "max"), "max", false),
      lid: typeof args["lid"] === "number" ? args["lid"] : (() => { throw new CodedError("USAGE", "lid must be a number"); })(),
      sky: str(args["sky"]),
    }));
    case "brush_box": return writeOp(args, name, (proj) => {
      const setRaw = args["set"];
      const set: Record<string, string> = {};
      if (setRaw && typeof setRaw === "object" && !Array.isArray(setRaw)) {
        for (const [k, v] of Object.entries(setRaw)) {
          if (typeof v === "string" || typeof v === "number") set[k] = String(v);
          else throw new CodedError("USAGE", `set["${k}"] must be a string`);
        }
      }
      const facesRaw = args["faces"];
      const faces: Record<string, string> = {};
      if (facesRaw && typeof facesRaw === "object" && !Array.isArray(facesRaw)) {
        for (const [k, v] of Object.entries(facesRaw)) {
          if (typeof v !== "string") throw new CodedError("USAGE", `faces["${k}"] must be a string`);
          if (!["px", "nx", "py", "ny", "pz", "nz"].includes(k)) throw new CodedError("USAGE", `faces key must be one of px,nx,py,ny,pz,nz (got "${k}")`);
          faces[k] = v;
        }
      }
      const texture = str(args["texture"]);
      if (!texture) throw new CodedError("USAGE", "texture is required");
      const yawRaw = args["yaw"];
      return brushBoxOp(proj, {
        min: parseVec3(vecArg(args["min"], "min"), "min", true),
        max: parseVec3(vecArg(args["max"], "max"), "max", true),
        texture, faces,
        yaw: typeof yawRaw === "number" ? yawRaw : undefined,
        entity: str(args["entity"]), set, targetname: str(args["targetname"]),
        allowOverlap: args["allowOverlaps"] === true,
      });
    });
    case "worldspawn_set": return writeOp(args, name, (proj) => {
      const key = str(args["key"]);
      if (!key) throw new CodedError("USAGE", "key is required");
      return worldspawnSetOp(proj, { key, value: str(args["value"]), remove: args["remove"] === true });
    });
    case "overlap_resolve": return writeOp(args, name, (proj) => {
      const mr = args["maxRounds"];
      return overlapResolveOp(proj, {
        maxRounds: mr === undefined ? undefined : typeof mr === "number" ? mr : (() => { throw new CodedError("USAGE", "maxRounds must be a number"); })(),
        strict: args["strict"] === true,
      });
    });
    case "stamp_place": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "stamp_place: dryRun takes no write target (drop out/inPlace)");
      }
      const stampRaw = str(args["stamp"]);
      if (!stampRaw) throw new CodedError("USAGE", "stamp is required");
      const yawRaw = args["yaw"];
      const buildArgs = () => ({
        stamp: stampRaw,
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        yaw: typeof yawRaw === "number" ? yawRaw : undefined,
        allowOverlap: args["allowOverlap"] === true,
      });
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => stampPlaceOp(p, buildArgs()));
      }
      return writeOp(args, name, (proj) => stampPlaceOp(proj, buildArgs()));
    }
    case "mirror_brushes": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "mirror_brushes: dryRun takes no write target (drop out/inPlace)");
      }
      const buildArgs = () => ({
        region: args["region"],
        sel: str(args["sel"]),
        axis: args["axis"],
      });
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => mirrorBrushesOp(p, buildArgs()));
      }
      return writeOp(args, name, (proj) => mirrorBrushesOp(proj, buildArgs()));
    }
    case "paint_faces": {
      const to = str(args["to"]);
      if (!to) throw new CodedError("USAGE", "to is required");
      const indexRaw = args["index"];
      const radiusRaw = args["radius"];
      const faceRaw = args["face"];
      const buildArgs = (proj: ReturnType<typeof load>) => ({
        to: to as string,
        from: str(args["from"]),
        unpainted: args["unpainted"] === true,
        at: args["at"] === undefined ? undefined : parseVec3(vecArg(args["at"], "at"), "at", true),
        index: typeof indexRaw === "number" ? indexRaw : undefined,
        radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
        face: typeof faceRaw === "number" ? faceRaw : undefined,
        normal: args["normal"] === undefined ? undefined : parseVec3(vecArg(args["normal"], "normal"), "normal", false),
        region: resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file),
      });
      if (args["dryRun"] === true) {
        if (args["out"] !== undefined || args["inPlace"] === true) {
          throw new CodedError("USAGE", "paint_faces: dryRun takes no write target (drop out/inPlace)");
        }
        const proj = load(args);
        try {
          const summary = paintFacesOp(proj, buildArgs(proj));
          return {
            ok: true,
            data: { ...summary, dryRun: true },
            error: null, code: null, validation: validateNow(proj.file),
          } as Envelope<unknown>;
        } catch (e) {
          if (e instanceof CodedError) {
            return { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(load(args).file) };
          }
          throw e;
        }
      }
      return writeOp(args, name, (proj) => paintFacesOp(proj, buildArgs(proj)));
    }
    case "dressing_follow": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "dressing_follow: dryRun takes no write target (drop out/inPlace)");
      }
      const offsetRaw = args["offset"];
      const yawRaw = args["yaw"];
      const limitRaw = args["limit"];
      const buildArgs = (proj: ReturnType<typeof load>) => {
        return {
          brick: str(args["brick"]) ?? "",
          anchor: str(args["anchor"]),
          region: resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file),
          offset: offsetRaw === undefined ? undefined : parseVec3(vecArg(offsetRaw, "offset"), "offset", false),
          texture: str(args["texture"]),
          yaw: typeof yawRaw === "number" ? yawRaw : undefined,
          allowOverlap: args["allowOverlaps"] === true,
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        };
      };
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => dressingFollowOp(p, buildArgs(p)));
      }
      return writeOp(args, name, (proj) => dressingFollowOp(proj, buildArgs(proj)));
    }
    case "align_brushes": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "align_brushes: dryRun takes no write target (drop out/inPlace)");
      }
      const axisRaw = str(args["axis"]);
      const edgeRaw = str(args["edge"]);
      const toRaw = args["to"];
      const atRaw = args["at"];
      const radiusRaw = args["radius"];
      const buildArgs = (proj: ReturnType<typeof load>) => ({
        at: atRaw === undefined ? undefined : parseVec3(vecArg(atRaw, "at"), "at", true),
        radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
        region: resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file),
        texture: str(args["texture"]),
        origin: str(args["origin"]),
        axis: (axisRaw === undefined ? undefined : axisRaw) as "x" | "y" | undefined,
        edge: (edgeRaw === undefined ? undefined : edgeRaw) as "min" | "max" | "center" | undefined,
        to: typeof toRaw === "number" ? toRaw : undefined,
      });
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => alignBrushesOp(p, buildArgs(p) as Parameters<typeof alignBrushesOp>[1]));
      }
      return writeOp(args, name, (proj) => alignBrushesOp(proj, buildArgs(proj) as Parameters<typeof alignBrushesOp>[1]));
    }
    case "distribute_brushes": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "distribute_brushes: dryRun takes no write target (drop out/inPlace)");
      }
      const axisRaw = str(args["axis"]);
      const modeRaw = str(args["mode"]);
      const atRaw = args["at"];
      const radiusRaw = args["radius"];
      const buildArgs = (proj: ReturnType<typeof load>) => ({
        at: atRaw === undefined ? undefined : parseVec3(vecArg(atRaw, "at"), "at", true),
        radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
        region: resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file),
        texture: str(args["texture"]),
        origin: str(args["origin"]),
        axis: (axisRaw === undefined ? undefined : axisRaw) as "x" | "y" | undefined,
        mode: (modeRaw === undefined ? undefined : modeRaw) as "center" | "edge" | undefined,
      });
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => distributeBrushesOp(p, buildArgs(p) as Parameters<typeof distributeBrushesOp>[1]));
      }
      return writeOp(args, name, (proj) => distributeBrushesOp(proj, buildArgs(proj) as Parameters<typeof distributeBrushesOp>[1]));
    }
    case "array_place": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "array_place: dryRun takes no write target (drop out/inPlace)");
      }
      const countRaw = args["count"];
      const rowsRaw = args["rows"];
      const yawRaw = args["yaw"];
      const limitRaw = args["limit"];
      const buildArgs = () => ({
        brick: str(args["brick"]) ?? "",
        at: parseVec3(vecArg(args["at"], "at"), "at", true),
        along: parseVec3(vecArg(args["along"], "along"), "along", false),
        count: typeof countRaw === "number" ? countRaw : NaN,
        rows: typeof rowsRaw === "number" ? rowsRaw : undefined,
        rowStep: args["rowStep"] === undefined ? undefined : parseVec3(vecArg(args["rowStep"], "rowStep"), "rowStep", false),
        texture: str(args["texture"]),
        yaw: typeof yawRaw === "number" ? yawRaw : undefined,
        allowOverlap: args["allowOverlaps"] === true,
        limit: typeof limitRaw === "number" ? limitRaw : undefined,
      });
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => arrayPlaceOp(p, buildArgs() as Parameters<typeof arrayPlaceOp>[1]));
      }
      return writeOp(args, name, (proj) => arrayPlaceOp(proj, buildArgs() as Parameters<typeof arrayPlaceOp>[1]));
    }
    case "project_validate": return validateOp(load(args));
    case "enclosure_scan": {
      const proj = load(args);
      const depthRaw = args["depth"];
      const minAreaRaw = args["minArea"];
      const limitRaw = args["limit"];
      const region = resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file);
      return {
        ok: true,
        data: enclosureScanOp(proj, {
          region,
          depth: typeof depthRaw === "number" ? depthRaw : undefined,
          minArea: typeof minAreaRaw === "number" ? minAreaRaw : undefined,
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "light_scan": {
      const proj = load(args);
      const spacingRaw = args["spacing"];
      const eyeRaw = args["eye"];
      const darkRaw = args["dark"];
      const minAreaRaw = args["minArea"];
      const limitRaw = args["limit"];
      const region = resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file);
      return {
        ok: true,
        data: lightScanOp(proj, {
          spacing: typeof spacingRaw === "number" ? spacingRaw : undefined,
          eye: typeof eyeRaw === "number" ? eyeRaw : undefined,
          dark: typeof darkRaw === "number" ? darkRaw : undefined,
          minArea: typeof minAreaRaw === "number" ? minAreaRaw : undefined,
          region,
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "pack_readiness": {
      const proj = load(args);
      const limitRaw = args["limit"];
      const data = readinessOp(proj, {
        limit: typeof limitRaw === "number" ? limitRaw : undefined,
      }) as unknown as { packErrors: string[]; packWarnings: string[] } & Record<string, unknown>;
      const v = validateNow(proj.file);
      return {
        ok: true,
        data,
        error: null,
        code: null,
        validation: {
          errors: [...v.errors, ...data.packErrors.map((message) => ({ code: "PACK", message, severity: "error" as const }))],
          warnings: [...v.warnings, ...data.packWarnings.map((message) => ({ code: "PACK", message, severity: "warn" as const }))],
        },
      } as Envelope<unknown>;
    }
    case "project_diff": {
      const against = str(args["against"]);
      if (!against) throw new CodedError("USAGE", "against is required (older project file)");
      const limitRaw = args["limit"];
      const proj = load(args);
      const base = loadProjectFile(against);
      return {
        ok: true,
        data: projectDiffOp(base, proj, {
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "capture_zone": {
      if (args["dryRun"] === true && (args["out"] !== undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "capture_zone: dryRun takes no write target (drop out/inPlace)");
      }
      const sideRaw = args["side"];
      if (sideRaw !== undefined && sideRaw !== 1 && sideRaw !== 2) {
        throw new CodedError("USAGE", "side must be 1 or 2");
      }
      const usetimeRaw = args["usetime"];
      const spawnflagsRaw = args["spawnflags"];
      const lightRaw = args["light"];
      const atRaw = args["at"];
      if (atRaw === undefined) throw new CodedError("USAGE", "at is required");
      const buildArgs = () => ({
        at: parseVec3(vecArg(atRaw, "at"), "at", true),
        side: sideRaw as 1 | 2 | undefined,
        stem: str(args["stem"]),
        size: typeof args["size"] === "number" ? args["size"] : undefined,
        height: typeof args["height"] === "number" ? args["height"] : undefined,
        radius: typeof args["radius"] === "number" ? args["radius"] : undefined,
        usetime: typeof usetimeRaw === "number" ? usetimeRaw : undefined,
        spawnflags: typeof spawnflagsRaw === "number" ? spawnflagsRaw : undefined,
        texture: str(args["texture"]),
        light: typeof lightRaw === "number" ? lightRaw : undefined,
        allowOverlap: args["allowOverlaps"] === true,
      });
      if (args["dryRun"] === true) {
        const proj = load(args);
        return previewOp(proj, (p) => captureZoneOp(p, buildArgs()));
      }
      return writeOp(args, name, (proj) => captureZoneOp(proj, buildArgs()));
    }
    case "support_scan": {
      const proj = load(args);
      const dropRaw = args["drop"];
      const limitRaw = args["limit"];
      const region = resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file);
      return {
        ok: true,
        data: supportScanOp(proj, {
          drop: typeof dropRaw === "number" ? dropRaw : undefined,
          region,
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "entity_query": {
      const proj = load(args);
      const sideRaw = args["side"];
      const limitRaw = args["limit"];
      const region = resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file);
      return {
        ok: true,
        data: entityQueryOp(proj, {          classname: str(args["classname"]),
          targetname: str(args["targetname"]),
          id: str(args["id"]),
          side: sideRaw === 1 || sideRaw === 2 ? sideRaw : sideRaw === undefined ? undefined : (() => { throw new CodedError("USAGE", "side must be 1 or 2"); })(),
          region,
          search: str(args["search"]),
          xref: str(args["xref"]),
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "brush_query": {
      const indexRaw = args["index"];
      const radiusRaw = args["radius"];
      const limitRaw = args["limit"];
      const minSizeRaw = args["minSize"];
      const maxSizeRaw = args["maxSize"];
      const proj = load(args);
      const region = resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file);
      return {
        ok: true,
        data: brushQueryOp(proj, {
          at: args["at"] === undefined ? undefined : parseVec3(vecArg(args["at"], "at"), "at", true),
          index: typeof indexRaw === "number" ? indexRaw : undefined,
          radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
          region,
          texture: str(args["texture"]),
          origin: str(args["origin"]),
          unpainted: args["unpainted"] === true,
          minSize: minSizeRaw === undefined ? undefined : parseVec3(vecArg(minSizeRaw, "minSize"), "minSize", false),
          maxSize: maxSizeRaw === undefined ? undefined : parseVec3(vecArg(maxSizeRaw, "maxSize"), "maxSize", false),
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "faces_query": {
      const indexRaw = args["index"];
      const radiusRaw = args["radius"];
      const limitRaw = args["limit"];
      const groupByRaw = str(args["groupBy"]);
      const proj = load(args);
      const region = resolveRegion({ region: args["region"], sel: str(args["sel"]) }, proj.file);
      return {
        ok: true,
        data: facesQueryOp(proj, {
          from: str(args["from"]),
          unpainted: args["unpainted"] === true,
          at: args["at"] === undefined ? undefined : parseVec3(vecArg(args["at"], "at"), "at", true),
          index: typeof indexRaw === "number" ? indexRaw : undefined,
          radius: typeof radiusRaw === "number" ? radiusRaw : undefined,
          normal: args["normal"] === undefined ? undefined : parseVec3(vecArg(args["normal"], "normal"), "normal", false),
          region,
          groupBy: groupByRaw === undefined ? undefined : groupByRaw === "brush" ? "brush" : (() => { throw new CodedError("USAGE", 'groupBy must be "brush"'); })(),
          limit: typeof limitRaw === "number" ? limitRaw : undefined,
        }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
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
      const by = parseVec3(vecArg(args["by"], "by"), "by", false);      return moveBrushOp(proj, {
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
    case "sky_set": return writeOp(args, name, (proj) => {
      const sky = str(args["sky"]);
      if (!sky) throw new CodedError("USAGE", "sky is required");
      return skySetOp(proj, { sky });
    });
    case "sky_generate": return writeOp(args, name, (proj) => {
      const description = str(args["description"]);
      if (!description) throw new CodedError("USAGE", "description is required");
      return skyGenerateOp(proj, { description, name: str(args["name"]) });
    });
    case "sky_list": {
      const p = str(args["project"]);
      return { ok: true, data: skyListOp(p ? loadProjectFile(p) : null), error: null, code: null, validation: { errors: [], warnings: [] } };
    }
    case "siege_block_set": return writeOp(args, name, (proj) => {
      const patch: Parameters<typeof siegeBlockSetOp>[1] = { team: teamArg(args["team"]) };
      const ro = args["RequiredObjectives"];
      if (ro !== undefined) patch.RequiredObjectives = typeof ro === "number" ? ro : Number(ro);
      const timed = args["Timed"];
      if (timed !== undefined) patch.Timed = timed === null ? null : Number(timed);
      const atk = args["attackers"];
      if (atk !== undefined) patch.attackers = (atk === 0 || atk === 1 ? atk : Number(atk)) as 0 | 1;
      const strKeys = ["UseTeam", "MBModeOverride", "MBModesAllowed", "missionname", "briefing", "wonround", "lostround", "roundover_target"] as const;
      for (const k of strKeys) { const v = str(args[k]); if (v !== undefined) (patch as unknown as Record<string, unknown>)[k] = v; }
      return siegeBlockSetOp(proj, patch);
    });
    case "teamconfig_set": return writeOp(args, name, (proj) => {
      const eu = args["euAllowed"];
      return teamConfigSetOp(proj, {
        team: teamArg(args["team"]),
        name: str(args["name"]),
        timePeriod: typeof args["timePeriod"] === "number" ? args["timePeriod"] : undefined,
        euAllowed: eu === 0 || eu === 1 ? eu : undefined,
        friendlyShader: str(args["friendlyShader"]),
        classes: stringListArg(args["classes"], "classes"),
      });
    });
    case "teamconfig_seed": return writeOp(args, name, (proj) => teamConfigSeedOp(proj, { team: teamArg(args["team"]) }));
    case "teamconfig_class_add": return writeOp(args, name, (proj) => {
      const className = str(args["className"]);
      if (!className) throw new CodedError("USAGE", "className is required");
      return teamClassAddOp(proj, { team: teamArg(args["team"]), className, subclasses: stringListArg(args["subclasses"], "subclasses") });
    });
    case "teamconfig_class_remove": return writeOp(args, name, (proj) => {
      const className = str(args["className"]);
      if (!className) throw new CodedError("USAGE", "className is required");
      return teamClassRemoveOp(proj, { team: teamArg(args["team"]), className });
    });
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
    case "run_recipe": {
      const recipePath = str(args["recipe"]);
      const inlineSteps = args["steps"];
      if ((recipePath === undefined) === (inlineSteps === undefined)) {
        throw new CodedError("USAGE", "run_recipe needs exactly one of recipe (file path) or steps (inline array)");
      }
      let steps: { op: string; args?: Record<string, unknown>; note?: string }[];
      let label: string;
      if (recipePath !== undefined) {
        let text: string;
        try {
          text = readFileSync(recipePath, "utf8");
        } catch {
          throw new CodedError("IO", `cannot read recipe: ${recipePath}`);
        }
        const parsed = parseRecipe(text, recipePath);
        steps = parsed.steps;
        label = parsed.name ?? recipePath;
      } else {
        if (!Array.isArray(inlineSteps) || inlineSteps.length === 0) {
          throw new CodedError("USAGE", "run_recipe steps must be a non-empty array");
        }
        const parsed = parseRecipe(JSON.stringify({ version: 1, steps: inlineSteps }), "steps");
        steps = parsed.steps;
        label = "inline steps";
      }
      // Seed xor: exactly one of project / sourceBsp / sourceMap (schema
      // required is [] because the alternatives cannot be expressed there).
      const project = str(args["project"]);
      const sourceBsp = str(args["sourceBsp"]);
      const sourceMap = str(args["sourceMap"]);
      const seeds = [project, sourceBsp, sourceMap].filter((v) => v !== undefined).length;
      if (seeds !== 1) {
        throw new CodedError("USAGE", "run_recipe needs exactly one seed: project, sourceBsp, or sourceMap");
      }
      const sourceMode = sourceBsp !== undefined || sourceMap !== undefined;
      const verifyCompileFlag = args["verifyCompile"] === true;
      if (verifyCompileFlag && !sourceMode) {
        throw new CodedError("USAGE", "run_recipe verifyCompile only applies with sourceBsp/sourceMap (not project)");
      }
      if (!sourceMode && (args["assets"] !== undefined || args["pk3"] !== undefined
        || str(args["q3map2"]) !== undefined || str(args["verifyWorkdir"]) !== undefined)) {
        throw new CodedError("USAGE", "run_recipe assets/pk3/q3map2/verifyWorkdir only apply with sourceBsp/sourceMap");
      }
      if (sourceMode && (str(args["out"]) === undefined || args["inPlace"] === true)) {
        throw new CodedError("USAGE", "run_recipe with sourceBsp/sourceMap requires out (a new file); inPlace is not allowed for source seeds");
      }
      const target = writeTarget(args, name);
      // Headless-import seed (source mode): buildImportedProject never
      // verifies, so run-level verifyCompile runs below on the final doc.
      let imported: ReturnType<typeof buildImportedProject> | undefined;
      try {
        if (sourceMode) {
          imported = buildImportedProject({
            bsp: sourceBsp, map: sourceMap,
            assets: stringListArg(args["assets"], "assets"),
            pk3: stringListArg(args["pk3"], "pk3"),
            q3map2: str(args["q3map2"]),
            verifyCompile: verifyCompileFlag ? true : undefined,
            verifyWorkdir: str(args["verifyWorkdir"]) ?? str(args["verify-workdir"]),
          });
        }
      } catch (e) {
        if (e instanceof CodedError && e.code === "VALIDATION") {
          return {
            ok: false, data: { kind: "run_recipe", recipe: label, steps: [], applied: 0 },
            error: e.message, code: e.code, validation: { errors: [], warnings: [] },
          } as Envelope<unknown>;
        }
        throw e;
      }
      const proj = imported ? imported.proj : load(args);
      normalizeEditorArrays(proj.file);
      const before = imported ? imported.validation.errors : validateNow(proj.file).errors;
      const summarize = (results: { step: number; op: string; ok: boolean }[]) => ({
        kind: "run_recipe", recipe: label, steps: results, applied: results.filter((r) => r.ok).length,
        ...(imported ? { import: imported.summary } : {}),
      });
      try {
        const results = runRecipeSteps(proj, steps);
        if (verifyCompileFlag && imported) {
          const compile = verifyCompile({
            doc: proj.file.mapDoc,
            index: buildAssetIndex(stringListArg(args["assets"], "assets"), stringListArg(args["pk3"], "pk3")),
            q3map2: str(args["q3map2"]),
            verifyWorkdir: str(args["verifyWorkdir"]) ?? str(args["verify-workdir"]),
          });
          imported.summary["compile"] = compile;
          if (!compile.ok) {
            return {
              ok: false,
              data: { kind: "run_recipe", recipe: label, steps: results, applied: results.filter((r) => r.ok).length, import: imported.summary, compile },
              error: `verify-compile failed, refusing to write: ${compile.errors.join("; ")}`,
              code: "VALIDATION", validation: validateNow(proj.file),
            } as Envelope<unknown>;
          }
          return commitChange(proj, before, target, { ...summarize(results), compile }, serializeProject);
        }
        return commitChange(proj, before, target, summarize(results), serializeProject);
      } catch (e) {
        if (e instanceof RecipeStepError) {
          return {
            ok: false, data: { kind: "run_recipe", recipe: label, steps: e.results, ...(imported ? { import: imported.summary } : {}) },
            error: e.message, code: e.code, validation: validateNow(proj.file),
          } as Envelope<unknown>;
        }
        throw e;
      }
    }
    case "selection_save": return writeOp(args, name, (proj) =>
      selectionSaveOp(proj, selectionSaveArgs({ name: args["name"], region: args["region"], note: args["note"] })));
    case "selection_list": {
      const proj = load(args);
      return {
        ok: true, data: selectionListOp(proj),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "selection_delete": return writeOp(args, name, (proj) => {
      const delName = str(args["name"]);
      if (!delName) throw new CodedError("USAGE", "name is required");
      return selectionDeleteOp(proj, { name: delName });
    });
    case "waypoint_add": return writeOp(args, name, (proj) => {
      const atRaw = args["at"];
      if (atRaw === undefined) throw new CodedError("USAGE", "at is required");
      const flagsRaw = args["flags"];
      const weightRaw = args["weight"];
      const flags = flagsRaw === undefined ? undefined : typeof flagsRaw === "number" ? flagsRaw : Number(flagsRaw);
      const weight = weightRaw === undefined ? undefined : typeof weightRaw === "number" ? weightRaw : Number(weightRaw);
      if (flags !== undefined && (!Number.isInteger(flags) || (flags as number) < 0)) throw new CodedError("USAGE", "flags must be a non-negative integer bitmask");
      if (weight !== undefined && (!Number.isFinite(weight as number) || (weight as number) < 0)) throw new CodedError("USAGE", "weight must be a non-negative number");
      return waypointAddOp(proj, { at: parseVec3(vecArg(atRaw, "at"), "at", true), flags, weight });
    });
    case "waypoint_list": {
      const proj = load(args);
      return {
        ok: true, data: waypointListOp(proj),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "waypoint_link": return writeOp(args, name, (proj) => {
      const a = str(args["a"]);
      const b = str(args["b"]);
      if (!a) throw new CodedError("USAGE", "a is required");
      if (!b) throw new CodedError("USAGE", "b is required");
      return waypointLinkOp(proj, { a, b, forceJump: args["forceJump"] === true });
    });
    case "waypoint_delete": return writeOp(args, name, (proj) => {
      const id = str(args["id"]);
      if (!id) throw new CodedError("USAGE", "id is required");
      return waypointDeleteOp(proj, { id });
    });
    case "waypoint_validate": {
      const proj = load(args);
      return {
        ok: true, data: waypointValidateOp(proj),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "overlay_score": {
      const bookmark = str(args["bookmark"]);
      if (!bookmark) throw new CodedError("USAGE", "bookmark is required");
      const screenshot = str(args["screenshot"]);
      if (!screenshot) throw new CodedError("USAGE", "screenshot is required");
      const sizeRaw = args["size"];
      const size = sizeRaw === undefined ? undefined : typeof sizeRaw === "number" ? sizeRaw : Number(sizeRaw);
      if (size !== undefined && (!Number.isInteger(size) || size < 8 || size > 256)) {
        throw new CodedError("USAGE", "size must be an integer 8..256");
      }
      const proj = load(args);
      return {
        ok: true, data: overlayScoreOp(proj, { bookmark, screenshot, reference: str(args["reference"]), size }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "playtest_copy": {
      const project = str(args["project"]);
      if (!project) throw new CodedError("USAGE", "project is required");
      const name = str(args["name"]);
      const region = args["region"];
      const sel = str(args["sel"]);
      if (region !== undefined && sel !== undefined) {
        throw new CodedError("USAGE", "use one of region or sel, not both");
      }
      const proj = loadProjectFile(project);
      return {
        ok: true, data: playtestCopyOp(project, { name, region, sel }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "playtest_score": {
      const run = str(args["run"]);
      if (!run) throw new CodedError("USAGE", "run is required");
      const sizeRaw = args["size"];
      const size = sizeRaw === undefined ? undefined : typeof sizeRaw === "number" ? sizeRaw : Number(sizeRaw);
      if (size !== undefined && (!Number.isInteger(size) || size < 8 || size > 256)) {
        throw new CodedError("USAGE", "size must be an integer 8..256");
      }
      const proj = load(args);
      return {
        ok: true, data: playtestScoreOp(proj, { run, reference: str(args["reference"]), size }),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "bsp_scan": {
      const bsp = str(args["bsp"]);
      if (!bsp) throw new CodedError("USAGE", "bsp is required");
      return {
        ok: true, data: bspScanOp({ bsp }),
        error: null, code: null, validation: { errors: [], warnings: [] },
      } as Envelope<unknown>;
    }
    case "bsp_import": {
      const bsp = str(args["bsp"]);
      const map = str(args["map"]);
      if ((bsp === undefined) === (map === undefined)) {
        throw new CodedError("USAGE", "bsp_import needs exactly one of bsp or map");
      }
      const target = writeTarget(args, name);
      return bspImportOp({
        bsp, map,
        assets: stringListArg(args["assets"], "assets"),
        pk3: stringListArg(args["pk3"], "pk3"),
        q3map2: str(args["q3map2"]),
        verifyCompile: args["verifyCompile"] === true ? true : undefined,
        verifyWorkdir: str(args["verifyWorkdir"]) ?? str(args["verify-workdir"]),
      }, target);
    }
    case "snapshot_save": {
      const project = str(args["project"]);
      const snapName = str(args["name"]);
      if (!project) throw new CodedError("USAGE", "project is required");
      if (!snapName) throw new CodedError("USAGE", "name is required");
      try {
        return {
          ok: true, data: snapshotSaveOp(project, snapName),
          error: null, code: null, validation: validateNow(loadProjectFile(project).file),
        } as Envelope<unknown>;
      } catch (e) {
        if (e instanceof CodedError) {
          return { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(loadProjectFile(project).file) };
        }
        throw e;
      }
    }
    case "snapshot_list": {
      const project = str(args["project"]);
      if (!project) throw new CodedError("USAGE", "project is required");
      const proj = loadProjectFile(project);
      return {
        ok: true, data: snapshotListOp(project),
        error: null, code: null, validation: validateNow(proj.file),
      } as Envelope<unknown>;
    }
    case "snapshot_restore": {
      const project = str(args["project"]);
      const snapName = str(args["name"]);
      if (!project) throw new CodedError("USAGE", "project is required");
      if (!snapName) throw new CodedError("USAGE", "name is required");
      const target = writeTarget(args, name);
      const proj = load(args);
      try {
        const summary = snapshotRestoreOp(proj, target, snapName);
        const dest = target.kind === "file" ? target.path : project;
        return {
          ok: true, data: summary,
          error: null, code: null, validation: validateNow(loadProjectFile(dest).file),
        } as Envelope<unknown>;
      } catch (e) {
        if (e instanceof CodedError) {
          return { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(proj.file) } as Envelope<unknown>;
        }
        throw e;
      }
    }
    case "snapshot_delete": {
      const project = str(args["project"]);
      const snapName = str(args["name"]);
      if (!project) throw new CodedError("USAGE", "project is required");
      if (!snapName) throw new CodedError("USAGE", "name is required");
      try {
        return {
          ok: true, data: snapshotDeleteOp(project, snapName),
          error: null, code: null, validation: validateNow(loadProjectFile(project).file),
        } as Envelope<unknown>;
      } catch (e) {
        if (e instanceof CodedError) {
          return { ok: false, data: null, error: e.message, code: e.code, validation: validateNow(loadProjectFile(project).file) };
        }
        throw e;
      }
    }
    default:
      throw new CodedError("USAGE", `unknown tool "${name}"`);
  }
}
