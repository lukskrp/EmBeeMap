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

export interface MapDoc {
  mapName: string;
  worldspawn: Record<string, string>;
  worldBrushes: Brush[];
  entities: EntityInstance[];
}
