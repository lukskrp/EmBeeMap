// EmBeeMap entity-registry types — mirrors specs/entity-registry.json (v0.1.0).
// Registry JSON is loaded at runtime for inspector/viewport; these types give compile-time safety.

export type KeyType =
  | "string"
  | "int"
  | "float"
  | "boolInt"
  | "side"
  | "vec3"
  | "color"
  | "shader"
  | "sound"
  | "model";

export interface EntityKeyDef {
  name: string;
  type: KeyType;
  required?: boolean;
  default?: string | number | null;
  min?: number;
  max?: number;
  description?: string;
}

export interface SpawnflagDef {
  bit: number;
  name: string;
  description?: string;
}

export type EntityKind = "point" | "brush" | "world";
export type GraphRole =
  | "trigger"
  | "objective"
  | "decomplete"
  | "radar"
  | "end"
  | "item"
  | "func"
  | "timer"
  | "logic"
  | "script"
  | "fx"
  | "npc"
  | "capture"
  | "dest"
  | "path"
  | "marker";

export interface EntityDef {
  classname: string;
  category: string;
  color: [number, number, number];
  kind: EntityKind;
  bbox?: [[number, number, number], [number, number, number]];
  description?: string;
  /** Fixed side for spawns (1/2). Undefined = set per-instance or n/a. */
  side?: 1 | 2;
  keys: EntityKeyDef[];
  spawnflags?: SpawnflagDef[];
  graph?: { node: boolean; role?: GraphRole; inputs?: string[]; outputs?: string[] };
  validation?: { minPerMap?: number; recommended?: number; requiredWith?: string[]; requiresSiegeObjective?: boolean };
}

export interface EntityRegistry {
  $schemaVersion: string;
  sides: Record<string, { label: string; color: string }>;
  commonKeys: EntityKeyDef[];
  entities: EntityDef[];
  aliases: Record<string, string>;
  deferredToV2: string[];
  validationRules: string[];
}

/** A placed entity in the .map (point or brush). Values are raw .map strings. */
export interface EntityInstance {
  id: string; // stable uuid for graph/viewport selection
  classname: string;
  origin?: [number, number, number];
  fields: Record<string, string>; // includes target/targetname/side/objective/usetime/...
  brushes?: Brush[]; // set for brush entities (trigger_once, func_*)
  patches?: Patch[]; // set for patch-owning entities (patch-only func_static etc.)
}

export interface BrushPlane {
  p1: [number, number, number];
  p2: [number, number, number];
  p3: [number, number, number];
  texture: string;
  xOff: number;
  yOff: number;
  rotation: number;
  xScale: number;
  yScale: number;
  contents?: number;
  surfaceFlags?: number;
  value?: number;
}

export interface Brush {
  planes: BrushPlane[];
}

/** One patchDef2 control vertex: world xyz + texture uv (file order x y z s t). */
export interface PatchVert { xyz: [number, number, number]; uv: [number, number] }

/**
 * One patchDef2 surface. `verts` is flat row-major in FILE order:
 * verts[r * height + c], r ∈ [0,width) (outer rows), c ∈ [0,height).
 * Do NOT transpose to conventional rows=height. No tessSize field:
 * header fields 3–5 are discarded by q3map2 (convert always emits 0 0 0);
 * real density is the shader directive q3map_tessSize (out of scope).
 */
export interface Patch {
  width: number;
  height: number;
  shader: string;
  verts: PatchVert[];
}

export interface MapDoc {
  mapName: string;
  /** Editor-only design intent. Re-scan against current geometry after edits. */
  layoutGraph?: {
    nodes: { id: string; at: [number, number, number] }[];
    edges: { from: string; to: string; via?: [number, number, number][]; kind?: string }[];
    /** Straight wing design widths retained for checking later edits. */
    corridors?: {
      id: string; origin: [number, number, number]; sign: number;
      sections: { kind: string; start: number; end: number; requiredWidth: number }[];
    }[];
  };
  worldspawn: Record<string, string>;
  worldBrushes: Brush[];
  /** Worldspawn patchDef2 surfaces (parallel to worldBrushes; patches are
   * surfaces, not solids — never enter brush/solid code paths). */
  worldPatches?: Patch[];
  entities: EntityInstance[];
  /** D2 bot-route graph (.wnt-native). Empty until the mapper drops nodes. */
  waypoints: WaypointGraph;
  /** C2 named camera bookmarks (position + target). Editor-only: never
   * exported to the .map (no engine representation), but travels in the
   * project file so sketch + playtest reuse the same framing. */
  cameraBookmarks?: CameraBookmark[];
  /** Import-time UV restoration provenance (Track U2): counts of faces
   * restored from convert's baked-ST rescaling vs kept+flagged. Editor
   * metadata only (like cameraBookmarks): never exported, but persists
   * in the project file so validation W110 can report it. Absent on
   * maps never imported from a .bsp. */
  uvRestore?: UvRestoreProvenance;
}

/** Why a visible face kept its convert texdef at import. */
export type UvFailReason = "UNKNOWN_TEXSIZE" | "RESIDUAL" | "BAD_TEXDEF";

/** Aggregate outcome of one import's UV restoration pass. */
export interface UvRestoreProvenance {
  restored: number;
  failed: number;
  reasons: Partial<Record<UvFailReason, number>>;
}

/** C2 named camera view: orbit position + orbit target, both world V3. */
export interface CameraBookmark {
  name: string;
  pos: [number, number, number];
  target: [number, number, number];
}

/** One bot-route node: player-feet position + JKA WPFLAG_ bits + goal weight. */
export interface WaypointNode {
  /** Stable editor id ("wp_1" …), renumbered dense only on .wnt export. */
  id: string;
  pos: [number, number, number];
  /** Bitmask of WPFLAG_* (see lib/waypoints.ts). */
  flags: number;
  /** Goal weight (WPFLAG_GOALPOINT relevance). 0 = unset. */
  weight: number;
  /** Neighbor list; forceJump marks a forced-jump traversal (id-999 in .wnt). */
  links: WaypointLink[];
}

export interface WaypointLink {
  to: string;
  forceJump: boolean;
}

export interface WaypointGraph {
  nodes: WaypointNode[];
}
