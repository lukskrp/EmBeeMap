import { create } from "zustand";
import type { EntityInstance, MapDoc } from "./types/entities";
import type { SiegeDef } from "./types/siege";
import type { TeamConfig } from "./types/teamconfig";
import type { AssetRootRef } from "./lib/assets";
import { assetIndex } from "./lib/assets";
import type { IcarusScript } from "./types/icarus";
import { createScript, tutorialScaleScript } from "./types/icarus";
import type { ProjectFile, EditorGroup, SelectionDef, StampDef } from "./lib/projectFile";
import { serializeProject } from "./lib/projectFile";
import { uniqueStampName, captureStampFragment, buildStampPlacement, mirrorBrush, mirrorFragmentEntities, remapTargetnames, stampFootprint } from "./lib/stamps";
import { moveEntities, translateBrush, cloneBrush, resizeBrush, collectFollows, brushHasVolume, unionBBox, brushBBox, entityAnchor, FACE_EPS, type V3 as GizmoV3 } from "./lib/gizmo";
import { translatePatch, clonePatch, patchBBox, movePatchControlVert } from "./lib/patch";
import { brushesOverlap } from "./lib/overlap";
import { snapShift, unionContact, brushContactBox, type ContactBox } from "./lib/contact";
import { buildPlacedEntity, isNpcClassname, npcDropFields } from "./lib/palette";
import { applyValidationFix } from "./lib/validationFixes";
import type { IssueFix } from "./lib/validation";
import { brickRef, buildBrickBrushes, type BrickDef } from "./lib/bricks";
import { hasPlayedOnce, hasSeenBrickToast, markDroppedBrick, markMovedOnce, markPlayedOnce, markSeenBrickToast } from "./lib/firstRun";
import { DEFAULT_WORLD_TINT, normalizeHex } from "./lib/viewTint";
import { buildKit, kitBase, uniqueStem, type KitId } from "./lib/kits";
import { buildGlassEntity, type GlassDef } from "./lib/glass";
import { buildIceBrush, buildIceEntity, type IceDef } from "./lib/ice";
import { createBoxBrush } from "./lib/paint";
import { setTopHeight, topFaceIndex, type TerraformFalloff, type TerraformMode } from "./lib/terraform";
import { cutBrushPieces, type CutMode, type CutRect } from "./lib/clip";
import { defaultLayers, type LayerId, type LayerStates } from "./lib/layers";
import type { Brush } from "./types/entities";
import { kashyyykPresets, embeemapPresets, type Preset } from "./types/presets";
import type { PackExtra } from "./lib/pack";
import {
  addWaypointNode,
  deleteWaypointNode,
  normalizeWaypoints,
  toggleWaypointLink,
} from "./lib/waypoints";
import { addBookmark, deleteBookmark, normalizeBookmarks } from "./lib/bookmarks";
import { computeFit, currentCameraPose, rtsFrame } from "./lib/cameraRig";
import {
  buildPlaytestCopyDoc,
  clearPlaytestRun as clearPlaytestRecorder,
  getPlaytestPath,
  getPlaytestRunStamp,
  getPlaytestShots,
  PLAYTEST_DIR,
  startPlaytestRun as startPlaytestRecorder,
  stopPlaytestRun as stopPlaytestRecorder,
  type PlaytestShot,
} from "./lib/playtest";

export type PaintTool = "select" | "move" | "box" | "face" | "place" | "copy" | "terraform" | "waypoint";

export type TerraformToolMode = TerraformMode;
export type TerraformToolFalloff = TerraformFalloff;

/** A picked-up Copy source: deep data + the anchor it is stamped relative to. */
export interface CopyGhost {
  entities: { classname: string; fields: Record<string, string>; brushes?: Brush[]; patches?: import("./types/entities").Patch[] }[];
  worldBrushes: Brush[];
  worldPatches?: import("./types/entities").Patch[];
  /** Brick provenance aligned with worldBrushes (rotated stamps stay rigid). */
  src: (BrushSrc | null)[];
  anchor: GizmoV3;
  size: GizmoV3;
}

export interface SimState {
  playing: boolean;
  side: 1 | 2;
  objectivesDone: Record<string, boolean>;
  messages: string[];
  roundOver: string | null;
  timeLeft: number | null;
  avatar: [number, number, number] | null;
  runId: number;
  /** Phase 4: frozen mid-play — mapper tweaks the map, then resumes with state intact. */
  paused: boolean;
  /** Map was edited after play started (NPC paths stay stale — Reset re-syncs). */
  dirty: boolean;
}
import { createDefaultTeamConfig } from "./lib/mbtc";
import type { GeneratedSky } from "./types/sky";
import type { AuthoredGameFile, GameFilesMap } from "./types/gameData";
import { normalizeAuthoredGameFile, normalizeAuthoredGameFiles } from "./lib/gameData/persistence";
import { buildSampleMap, buildSampleSiege } from "./lib/sample";

/** Toolbox tab ids (aside panel). */
export type AsideTab = "layers" | "place" | "inspector" | "textures" | "pack" | "scenario" | "reference";
/** Bottom drawer tab ids. */
export type DrawerTab = "graph" | "console" | "checklist" | "snapshots";

/** Editor-only brick provenance per world brush (parallel to mapDoc.worldBrushes).
 * `null` = free geometry (box paint). Bricks carry their def id + yaw; rotated
 * ones translate rigidly on resize instead of stretching. */
export interface BrushSrc { brick: string | null; yaw: number }
export interface BrushRef {
  kind: "world" | "entity";
  index: number;
  entityId?: string;
}
/** Viewport pick reference for patches (parallel lists, index-based like brushes). */
export interface PatchRef {
  kind: "worldPatch" | "entityPatch";
  index: number;
  entityId?: string;
}

export interface CameraJump {
  pos: [number, number, number];
  target: [number, number, number];
  seq: number;
}

export interface PackJob {
  includeMapSource: boolean;
  longName: string;
  arenaType: string;
  fraglimit: string;
  bsp: { fileName: string; data: Uint8Array } | null;
  extras: PackExtra[];
}

interface ProjectState {
  mapDoc: MapDoc;
  siege: SiegeDef;
  teamConfigs: Record<string, TeamConfig>;
  assetRoots: AssetRootRef[];
  assetVersion: number; // bumped whenever assetIndex changes, to re-render index readers
  paintTexture: string | null;
  pendingFacePick: { entityId: string; brushIndex: number; planeIndex: number } | null;
  selectedId: string | null;
  setSelected: (id: string | null) => void;
  /** Roblox-style multi-selection. selectedId mirrors the focused (last-clicked) member. */
  selectedIds: string[];
  toggleSelected: (id: string, additive: boolean) => void;
  selectMultiple: (ids: string[]) => void;
  clearSelection: () => void;
  /** Translate every selected entity (origins + brush planes). Snapping is applied by the caller. */
  moveSelected: (delta: GizmoV3) => void;
  /** Thickness-preserving resize of all selected brushes (world + entity brushes). */
  resizeSelected: (moves: Array<{ axis: 0 | 1 | 2; face: number; delta: number }>) => void;
  /** World-brush selection (grey shell): unified with entity selection, moved together. */
  selectedWorld: number[];
  toggleWorldBrush: (index: number, additive: boolean) => void;
  /** D2 waypoint selection (separate from entity/world ids — never mixed). */
  selectedWaypoints: string[];
  toggleWaypoint: (id: string, additive: boolean) => void;
  duplicateWorldBrush: (index: number) => number;
  deleteWorldBrush: (index: number) => void;
  /** World-patch selection (parallel to selectedWorld; patches are surfaces). */
  selectedPatches: number[];
  toggleWorldPatch: (index: number, additive: boolean) => void;
  deleteWorldPatch: (index: number) => void;
  /** Focused patch control vertex (Inspector numeric editor; session-only). */
  focusedPatchControl: { patchRef: PatchRef; vert: number } | null;
  setFocusedPatchControl: (hit: { patchRef: PatchRef; vert: number } | null) => void;
  /** Translate ONE patch control vertex (or a joint set around it), journaled. */
  movePatchControl: (patchRef: PatchRef, vert: number, delta: GizmoV3, joint?: boolean) => void;
  /** D2 waypoint graph ops (MapDoc-native; journaled like every doc edit). */
  addWaypoint: (pos: [number, number, number]) => string | null;
  moveWaypoint: (id: string, pos: [number, number, number]) => void;
  deleteWaypoint: (id: string) => void;
  /** Bulk-delete every selected waypoint in one undo step (Delete key in waypoint tool). */
  deleteSelectedWaypoints: () => void;
  toggleWaypointLink: (a: string, b: string, forceJump: boolean) => void;
  setWaypointFlags: (id: string, flags: number) => void;
  setWaypointWeight: (id: string, weight: number) => void;
  /**
   * Editor-only view tint per world brush (parallel to mapDoc.worldBrushes).
   * `null` = default green. Outside the .map export (editor section of the
   * project file). Kept in the undo snapshot so structural undo stays aligned.
   */
  brushTint: (string | null)[];
  setBrushTint: (index: number, hex: string | null) => void;
  /** Brick provenance parallel to world brushes (see BrushSrc). */
  brushSrc: (BrushSrc | null)[];
  /**
   * Placement rule (persisted view pref, default off): new solid volumes may
   * not interpenetrate existing world solids. Touching faces (stacking) always
   * pass; trigger volumes never count. Moves/resizes are exempt — only drops.
   */
  allowOverlap: boolean;
  setAllowOverlap: (v: boolean) => void;
  /**
   * Face-dock (persisted view pref, default on): brick/copy drops starting on a
   * hovered face seat flush against it instead of centering on the hit point.
   */
  faceSnap: boolean;
  setFaceSnap: (v: boolean) => void;
  /**
   * Drag-paint (persisted view pref, default on): holding LMB in Place/Copy
   * keeps stamping every footprint of travel. Off = point mode (clicks only).
   * Either way each drop still honors the overlap rule + contact snap.
   */
  dragPaint: boolean;
  setDragPaint: (v: boolean) => void;
  /**
   * Ice slab breakable toggle (persisted view pref, default off): when ON,
   * ice-floor drops land as func_breakable brush entities with iceHealth;
   * when OFF they are plain worldspawn slabs (structural, sealing).
   */
  iceBreakable: boolean;
  setIceBreakable: (v: boolean) => void;
  /** Health for breakable ice slabs (persisted view pref, default 10). */
  iceHealth: number;
  setIceHealth: (v: number) => void;
  /** Box tool sub-mode: Build extrudes new blocks, Cut carves the picked brush. */
  boxMode: "build" | "cut";
  setBoxMode: (v: "build" | "cut") => void;
  /** Cut rect scope: In keeps only the rect, Out removes it (through-cut). Default In. */
  cutMode: CutMode;
  setCutMode: (v: CutMode) => void;
  /** True when the brush would interpenetrate an existing world solid. */
  wouldOverlap: (brush: Brush) => boolean;
  /** Drop a LEGO brick (one brush, or all doorway parts), centered on origin with base at origin Z. Selects all new brushes. Returns indices (empty when blocked). */
  placeBrick: (def: BrickDef, origin: [number, number, number], texture: string, yaw?: number, quiet?: boolean) => number[];
  /** Transient toast (bottom-right). Outside the undo journal — pure view state. */
  toast: { id: number; text: string } | null;
  showToast: (text: string) => void;
  dismissToast: () => void;
  groups: EditorGroup[];
  createGroup: (name?: string) => string | null;
  renameGroup: (id: string, name: string) => void;
  deleteGroup: (id: string) => void;
  selectGroup: (id: string) => void;
  updateEntityField: (id: string, key: string, value: string) => void;
  updateEntityOrigin: (id: string, origin: [number, number, number]) => void;
  /** One-click validation fix: pure applier + one journaled set (undoable). Returns the toast text. */
  applyIssueFix: (fix: IssueFix) => string;
  updatePlaneTexture: (entityId: string, brushIndex: number, planeIndex: number, texture: string) => void;
  applyTextureToBrush: (ref: BrushRef, texture: string) => void;
  packJob: PackJob;
  setPackJob: (patch: Partial<PackJob>) => void;
  setPackExtras: (fn: (prev: PackExtra[]) => PackExtra[]) => void;
  setPaintTexture: (t: string | null) => void;
  setPendingFacePick: (p: { entityId: string; brushIndex: number; planeIndex: number } | null) => void;
  setAssetRoots: () => void;
  gameDir: string | null;
  gameExe: string | null;
  setGameDir: (d: string | null) => void;
  setGameExe: (e: string | null) => void;
  /** GPU path diagnostic (e.g. "ANGLE (NVIDIA …)" or a SwiftShader fallback). */
  rendererInfo: string | null;
  setRendererInfo: (info: string | null) => void;
  /** Live GL object census (programs/geometries/textures). Diagnostic only. */
  glStats: { programs: number; geometries: number; textures: number } | null;
  setGlStats: (s: { programs: number; geometries: number; textures: number } | null) => void;
  /** Living-environment backdrop (grass + sky + clouds). View pref, editor-only. */
  showEnv: boolean;
  toggleEnv: () => void;
  layers: LayerStates;
  setLayer: (id: LayerId, patch: Partial<{ visible: boolean; locked: boolean }>) => void;
  soloLayer: (id: LayerId | null) => void;
  presets: Preset[];
  addPreset: (p: Preset) => void;
  updatePreset: (id: string, patch: Partial<Preset>) => void;
  deletePreset: (id: string) => void;
  /** Session-imported models: bumped whenever a .pk3 scan adds model entries. */
  modelImportSeq: number;
  noteModelImport: (added: number) => void;
  /** Red-dot seen state per imported-model group — cleared on first view. */
  seenModelGroups: Record<string, number>;
  markModelGroupSeen: (groupId: string) => void;
  /** Pack-on-demand toggles for imported models (persisted in the project file). */
  modelPack: Record<string, boolean>;
  setModelPack: (key: string, on: boolean) => void;
  /** Pack-on-demand toggles for scenario audio (worldspawn.music + roundover sounds). */
  audioPack: Record<string, boolean>;
  setAudioPack: (key: string, on: boolean) => void;
  /** Saved stamp library (persisted in the project file). */
  stamps: Record<string, StampDef>;
  saveStamp: (name?: string, note?: string) => string | null;
  deleteStamp: (id: string) => void;
  /** Stamp a saved fragment (same overlap/contact rules as the copy tool). */
  placeStamp: (id: string, origin: [number, number, number], yaw?: number, quiet?: boolean) => boolean;
  /** Duplicate-mirror the current selection across an axis. */
  mirrorSelection: (axis: "x" | "y") => boolean;
  /** Re-arm the last successful drop (repeat key). */
  lastDrop: { ref: string; texture: string | null } | null;
  setLastDrop: (d: { ref: string; texture: string | null } | null) => void;
  repeatLastDrop: () => boolean;
  /** Session-new stamp ids for red dots (cleared on project load). */
  sessionStamps: string[];
  stampSeq: number;
  seenStamps: Record<string, number>;
  markStampSeen: (id: string) => void;
  /** Named project snapshots (sidecar files in the project dir; session-only in web preview). */
  snapshots: ProjectSnapshotMeta[];
  refreshSnapshots: (dir: string) => Promise<void>;
  saveSnapshot: (dir: string, name?: string) => Promise<string | null>;
  restoreSnapshot: (dir: string, name: string) => Promise<string>;
  deleteSnapshot: (dir: string, name: string) => Promise<void>;
  /** Named bbox selections carried from the project file (CLI --sel + recipes). */
  selections: Record<string, SelectionDef>;
  /** AI/procedural skybox recipes (bytes derived at pack time). */
  generatedSkies: GeneratedSky[];
  addGeneratedSky: (sky: GeneratedSky) => void;
  deleteGeneratedSky: (name: string) => void;
  /** Set a worldspawn key (sky / message) — undoable, exported to .map. */
  setWorldSpawn: (key: string, value: string) => void;
  /** Toolbox tab (layers/place/inspector/textures/pack). */
  asideTab: AsideTab;
  setAsideTab: (t: AsideTab) => void;
  /** Bottom drawer tab (graph/console/checklist) + visibility. */
  drawerTab: DrawerTab;
  setDrawerTab: (t: DrawerTab) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  /** Command palette (Ctrl+K) visibility. */
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  /** X-ray: world brushes go translucent so entities read through. View-only. */
  xray: boolean;
  setXray: (v: boolean) => void;
  /** 2D plan inset (top-down ortho following the camera target). View-only. */
  planInset: boolean;
  setPlanInset: (v: boolean) => void;
  /** B3: room whose dimensions are drawn (bbox outline + WxD tag). Set by
   * clicking a fill or the Layers select button; view-only, not persisted. */
  activeRoomId: string | null;
  setActiveRoomId: (id: string | null) => void;
  /** Plan inset half-extent in world units. */
  planHalf: number;
  setPlanHalf: (v: number) => void;
  /** Move-selection-by-numbers dialog. */
  moveDialogOpen: boolean;
  setMoveDialogOpen: (open: boolean) => void;
  /** Show the per-brush view tint under textured faces too. Default OFF:
   * textured faces sit on clay-brown so true paint reads; flat mode
   * always shows the tint. Persisted like showEnv. */
  tintInTextured: boolean;
  setTintInTextured: (v: boolean) => void;
  /** B1 sketch view: texture-less architect diagram (paper fills, ink edges,
   * paper backdrop, no env). Render-style only — no room detection yet. */
  sketch: boolean;
  setSketch: (v: boolean) => void;
  /** C1 reference images: floating overlay of dropped pictures to trace
   * against. Names live in the project file editor section (Tauri disk
   * files under reference/, session-only on web); viewer prefs persist. */
  referenceNames: string[];
  setReferenceNames: (names: string[]) => void;
  /** Image currently shown in the floating viewer (null = hidden). */
  activeReference: string | null;
  setActiveReference: (name: string | null) => void;
  /** F2 BSP reference: a compiled map loaded as a read-only ghost for
   * tracing against. Session-only bytes (never in MapDoc or the project
   * file); shown when the bspref layer is visible. */
  bspRef: { name: string; data: Uint8Array } | null;
  setBspRef: (ref: { name: string; data: Uint8Array } | null) => void;
  /** Floating viewer opacity 0.15–1 (persisted). */
  referenceOpacity: number;
  setReferenceOpacity: (v: number) => void;
  /** Floating viewer layering: above everything (dialogs included) vs below
   * dialogs but above the canvas (persisted). */
  referenceOnTop: boolean;
  setReferenceOnTop: (v: boolean) => void;
  /** Floating viewer top-left in px (null = docked top-right default). */
  referenceViewerXY: [number, number] | null;
  setReferenceViewerXY: (xy: [number, number] | null) => void;
  /** C2 viewport overlay: pinned to the canvas with scale % + px nudge
   * (null = floating mode from C1). Persisted. */
  referenceOverlay: { scale: number; dx: number; dy: number } | null;
  setReferenceOverlay: (o: { scale: number; dx: number; dy: number } | null) => void;
  /** C4 layout: floating viewer (C1), pinned overlay (C2), or side-by-side
   * pane with heatmap + score (persisted, default floating). */
  referenceLayout: "float" | "overlay" | "side";
  setReferenceLayout: (m: "float" | "overlay" | "side") => void;
  /** C2 camera bookmarks (stored in MapDoc; journaled like any doc edit). */
  saveCameraBookmark: (name?: string) => void;
  deleteCameraBookmark: (name: string) => void;
  gotoCameraBookmark: (name: string) => void;
  /** Cycle through bookmarks in order (Shift+B hotkey + palette). */
  cycleCameraBookmark: () => void;
  /** Working project folder (set by App; Tauri run files land here). */
  projectDir: string;
  setProjectDir: (dir: string) => void;
  /** E4 recorded avatar path + screenshot grids of the current/last run. */
  playtestPath: GizmoV3[];
  playtestShots: PlaytestShot[];
  /** Mirror the recorder module into reactive state (journal-safe). */
  notePlaytestSample: () => void;
  /** Write path.json for this run (Tauri; session-only on web). */
  savePlaytestRun: () => void;
  /** Drop this run's path + shots. */
  clearPlaytestRun: () => void;
  /** One-click cordon-clipped playtest copy (no compile) as a snapshot. */
  savePlaytestCopy: (dir: string) => Promise<void>;
  sim: SimState;
  simStart: (side: 1 | 2) => void;
  /** Play Here: start at an explicit origin (Alt+click a spawn), current side kept. */
  simStartAt: (origin: [number, number, number]) => void;
  simStop: () => void;
  simResetPlay: () => void;
  simPause: () => void;
  simResume: () => void;
  simMarkDirty: () => void;
  simObjective: (side: 1 | 2, index: number, done: boolean) => void;
  simMessage: (text: string) => void;
  simRoundOver: (text: string) => void;
  simTick: (timeLeft: number | null) => void;
  icarusScripts: IcarusScript[];
  addScript: (name: string) => void;
  updateScript: (name: string, patch: Partial<IcarusScript>) => void;
  deleteScript: (name: string) => void;
  /** Authored/imported game text documents, keyed by normalized game-relative path. */
  gameFiles: GameFilesMap;
  setGameFiles: (files: GameFilesMap) => void;
  setGameFile: (file: AuthoredGameFile) => void;
  removeGameFile: (path: string) => void;
  loadProject: (p: ProjectFile) => void;
  addEntity: (classname: string) => void;
  deleteEntity: (id: string) => void;
  cameraJump: CameraJump | null;
  /** Jump the 3D camera to look at a map position (fixed three-quarter offset). */
  requestCameraJump: (target: [number, number, number]) => void;
  /** Jump the 3D camera to an exact pose (bookmarks, agent paths). */
  jumpCamera: (pos: [number, number, number], target: [number, number, number]) => void;
  tool: PaintTool;
  setTool: (t: PaintTool) => void;
  /** Toolbox palette: armed classname follows the cursor as a ghost, click drops it. */
  placeArmed: string | null;
  armPlacement: (classname: string) => void;
  cancelPlacement: () => void;
  /** Copy tool: picked-up selection snapshot; each click stamps a clone. */
  copyGhost: CopyGhost | null;
  /** Snapshot the current selection for stamping. False when nothing is selected. */
  armCopy: () => boolean;
  cancelCopy: () => void;
  /** Stamp the picked-up copy with its anchor at `origin`, yawed by `yaw` (30° stops). Selects the clones. Returns true when something landed. */
  stampCopy: (origin: [number, number, number], yaw?: number, quiet?: boolean) => boolean;
  /** NPC side/behavior pickers — stamped onto NPC drops at drop time. */
  npcDraft: { side: 1 | 2 | 0; behavior: "guard" | "patrol" | "wander" };
  setNpcDraft: (patch: Partial<{ side: 1 | 2 | 0; behavior: "guard" | "patrol" | "wander" }>) => void;
  /** Drop the armed/classed entity at an origin (snapped by the caller). Selects it. */
  placeEntity: (classname: string, origin: [number, number, number]) => string;
  /** Same, with extra fields (path_corner targetnames, NPC keys, …). Selects it. */
  placeEntityWithFields: (classname: string, origin: [number, number, number], fields: Record<string, string>) => string;
  /** Drop an objective kit (`kit:<id>` refs) as one auto-grouped, pre-linked set. */
  placeKit: (kit: KitId, origin: [number, number, number]) => string[];
  /** Drop a glass/breakable brush entity (`glass:<id>` refs). Returns entity id. */
  placeGlass: (def: GlassDef, origin: [number, number, number], texture: string, yaw?: number, quiet?: boolean) => string | null;
  /**
   * Drop an ice floor slab (`ice:<id>` refs). Breakable ON lands a
   * func_breakable entity (returns its id); OFF lands a worldspawn brush
   * (returns world brush indices). Selects the drop. Returns null when blocked.
   */
  placeIce: (def: IceDef, origin: [number, number, number], texture: string, yaw?: number, quiet?: boolean) => string | number[] | null;
  /**
   * Rectangle through-cut on one brush (single undo step). World brushes are
   * replaced in place; entity brushes replace that entity's brush list.
   * Returns piece count (0 when blocked: non-axis-aligned, full-cover Out, sliver).
   */
  cutBrush: (ref: BrushRef, rect: CutRect, mode: CutMode) => number;
  addWorldBrush: (brush: Brush) => void;
  updateWorldPlaneTexture: (brushIndex: number, planeIndex: number, texture: string) => void;
  /**
   * Terraform one sculpt stamp: move the listed brush tops to absolute heights.
   * Each target is validated (stays a volume, no new overlaps unless overlaps
   * are allowed); failures are skipped and counted, never half-applied.
   * One undo step per call.
   */
  terraformStroke: (cells: Array<{ index: number; newZ: number; top?: [GizmoV3, GizmoV3, GizmoV3] }>, opts?: { allowOverlap?: boolean }) => { applied: number; skipped: number };
  /**
   * Lay a WxD patch of tile×tile×16 slabs centered on (cx, cy) at baseZ.
   * Overlapping tiles are skipped unless overlaps are allowed. One undo step.
   */
  terrainPatch: (opts: { cx: number; cy: number; tilesX: number; tilesY: number; tile: number; baseZ: number; texture: string; allowOverlap?: boolean }) => { placed: number; skipped: number };
  setSiege: (s: SiegeDef) => void;
  setMapName: (name: string) => void;
  ensureTeamConfig: (fileName: string, displayName: string, side?: 1 | 2) => void;
  updateTeamConfig: (fileName: string, cfg: TeamConfig) => void;
  /** Undo/redo over document state (map/siege/teams/scripts/presets/groups). */
  undoDepth: number;
  redoDepth: number;
  undo: () => void;
  redo: () => void;
  clearHistory: () => void;
}

const MAP = "samplemap";

const stored = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const persist = (key: string, value: string | null) => {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* private mode etc. — settings just don't persist */
  }
};

/** Named project snapshot metadata (sidecar files in the project dir). */
export interface ProjectSnapshotMeta { name: string; savedAt: string; bytes: number }

/** In-memory snapshots for the web preview (no project dir there). */
const webSnapshots = new Map<string, { text: string; savedAt: string }>();

const isDesktop = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const snapshotFileName = (name: string): string => `${name}.embeemap.json`;

// ---- Undo/redo journal (Ctrl+Z / Ctrl+Shift+Z or Ctrl+Y) ----
// Snapshot-based: every set() that swaps a document slice pushes the PREVIOUS
// snapshot. Selection/tool/sim state is intentionally outside the journal.
// Keystroke-driven actions share the "edit-field" label so a typing burst
// collapses to ONE undo step (1.5s window); everything else gets a unique label.
interface DocSnapshot {
  mapDoc: MapDoc;
  siege: SiegeDef;
  teamConfigs: Record<string, TeamConfig>;
  icarusScripts: IcarusScript[];
  gameFiles: GameFilesMap;
  presets: Preset[];
  generatedSkies: GeneratedSky[];
  modelPack: Record<string, boolean>;
  audioPack: Record<string, boolean>;
  stamps: Record<string, StampDef>;
  groups: EditorGroup[];
  brushTint: (string | null)[];
  brushSrc: (BrushSrc | null)[];
}
const MAX_HISTORY = 100;
const COALESCE_MS = 1500;const past: { label: string; snapshot: DocSnapshot }[] = [];
const future: { label: string; snapshot: DocSnapshot }[] = [];
let historyApplying = false;
let historySuppressOnce = false;
let historyLastLabel = "";
let historyLastTime = 0;
let historyEditSeq = 0;
let pendingHistoryLabel: string | null = null;
/** Round-robin index for the Shift+B bookmark cycle (session-only). */
let bookmarkCycleIdx = -1;

function docSnapshot(s: ProjectState): DocSnapshot {
  return {
    mapDoc: s.mapDoc, siege: s.siege, teamConfigs: s.teamConfigs,
    icarusScripts: s.icarusScripts, gameFiles: s.gameFiles, presets: s.presets, generatedSkies: s.generatedSkies,
    modelPack: s.modelPack, audioPack: s.audioPack, stamps: s.stamps,
    groups: s.groups, brushTint: s.brushTint, brushSrc: s.brushSrc
  };
}

/** Snap a V3 to the 8u grid (waypoint drops + drags). */
const snap8v3 = (p: [number, number, number]): [number, number, number] =>
  [Math.round(p[0] / 8) * 8, Math.round(p[1] / 8) * 8, Math.round(p[2] / 8) * 8];

/** Obstacles for placement: every existing world solid as a contact box. */
function obstacleBoxes(mapDoc: { worldBrushes: Brush[] }): ContactBox[] {
  const out: ContactBox[] = [];
  for (const b of mapDoc.worldBrushes) {
    const bb = brushContactBox(b);
    if (bb) out.push(bb);
  }
  return out;
}

/** Run fn with all its set() calls journaled under one coalescable label. */
function withHistoryLabel<T>(label: string, fn: () => T): T {
  pendingHistoryLabel = label;
  try {
    return fn();
  } finally {
    pendingHistoryLabel = null;
  }
}

const initialSample = buildSampleMap(MAP);
const blankParallel = <T,>(v: T): T[] => new Array(initialSample.worldBrushes.length).fill(v);

const initialSiege = buildSampleSiege(MAP);

export const useProject = create<ProjectState>((set) => ({
  mapDoc: initialSample,
  siege: initialSiege,
  teamConfigs: {
    [initialSiege.blocks[initialSiege.teams.team1].UseTeam]:
      createDefaultTeamConfig(initialSiege.blocks[initialSiege.teams.team1].UseTeam, initialSiege.teams.team1, 1),
    [initialSiege.blocks[initialSiege.teams.team2].UseTeam]:
      createDefaultTeamConfig(initialSiege.blocks[initialSiege.teams.team2].UseTeam, initialSiege.teams.team2, 2)
  },
  gameFiles: {},
  assetRoots: [],
  assetVersion: 0,
  paintTexture: null,
  pendingFacePick: null,
  selectedId: null,
  setSelected: (selectedId) => set({ selectedId, selectedIds: selectedId ? [selectedId] : [], selectedWorld: [], selectedPatches: [] }),
  selectedIds: [] as string[],
  toggleSelected: (id, additive) =>
    set((st) => {
      if (!additive) return { selectedId: id, selectedIds: [id], selectedWorld: [], selectedPatches: [], selectedWaypoints: [] };
      const has = st.selectedIds.includes(id);
      const next = has ? st.selectedIds.filter((x) => x !== id) : [...st.selectedIds, id];
      return { selectedIds: next, selectedId: next.length ? next[next.length - 1] : null };
    }),
  selectMultiple: (ids) =>
    set(() => {
      const next = [...new Set(ids)];
      return { selectedIds: next, selectedId: next.length ? next[next.length - 1] : null };
    }),
  clearSelection: () => set({ selectedId: null, selectedIds: [], selectedWorld: [], selectedPatches: [], selectedWaypoints: [] }),
  selectedWaypoints: [] as string[],
  toggleWaypoint: (id, additive) =>
    set((st) => {
      if (!additive) {
        return { selectedWaypoints: [id], selectedId: null, selectedIds: [], selectedWorld: [], selectedPatches: [] };
      }
      const has = st.selectedWaypoints.includes(id);
      return { selectedWaypoints: has ? st.selectedWaypoints.filter((x) => x !== id) : [...st.selectedWaypoints, id] };
    }),
  moveSelected: (delta) => {
    markMovedOnce();
    set((st) => {
      if (!st.selectedIds.length && !st.selectedWorld.length && !st.selectedPatches.length) return st;
      return {
        mapDoc: {
          ...st.mapDoc,
          entities: moveEntities(st.mapDoc.entities, st.selectedIds, delta),
          worldBrushes: st.mapDoc.worldBrushes.map((b, i) => st.selectedWorld.includes(i) ? translateBrush(b, delta) : b),
          worldPatches: (st.mapDoc.worldPatches ?? []).map((p, i) => st.selectedPatches.includes(i) ? translatePatch(p, delta) : p)
        }
      };
    });
  },
  resizeSelected: (moves) => {
    const live = moves.filter((m) => m.delta !== 0);
    if (!live.length) return;
    markMovedOnce();
    set((st) => {
      const selList: Brush[] = [
        ...st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean),
        ...st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id)).flatMap((e) => e.brushes ?? [])
      ];
      if (!selList.length) return st;
      const sel = unionBBox(selList);
      if (!sel) return st;
      const run = (b: Brush) => {
        let out = b;
        for (const m of live) {
          const follows = collectFollows(selList, sel, m.axis, m.face);
          out = resizeBrush(out, sel, m.axis, m.face, m.delta, follows);
        }
        return out;
      };
      // Compute everything first; commit only if every touched brush stays valid.
      const touched: Brush[] = [];
      const rigidAt = (i: number) => (st.brushSrc[i]?.yaw ?? 0) !== 0;
      const rigidShift = (b: Brush): Brush => {
        // Yawed brushes never stretch: they ride the drag rigidly, but only
        // when touching a dragged face — otherwise they hold still.
        const bb = brushBBox(b);
        if (!bb) return b;
        let out = b;
        for (const m of live) {
          const maxSide = Math.abs(m.face - sel.max[m.axis]) <= FACE_EPS;
          const minSide = Math.abs(m.face - sel.min[m.axis]) <= FACE_EPS;
          if (!maxSide && !minSide) continue;
          const touches = maxSide
            ? Math.abs(bb.max[m.axis] - m.face) <= FACE_EPS
            : Math.abs(bb.min[m.axis] - m.face) <= FACE_EPS;
          if (!touches) continue;
          const d: GizmoV3 = [0, 0, 0];
          d[m.axis] = m.delta;
          out = translateBrush(out, d);
        }
        return out;
      };
      const worldNext = st.mapDoc.worldBrushes.map((b, i) =>
        st.selectedWorld.includes(i) ? (rigidAt(i) ? rigidShift(b) : run(b)) : b);
      const entNext = new Map<string, Brush[]>();
      for (const e of st.mapDoc.entities) {
        if (!st.selectedIds.includes(e.id) || !e.brushes?.length) continue;
        const next = e.brushes.map(run);
        if (next.some((b, i) => b !== e.brushes![i])) {
          entNext.set(e.id, next);
          touched.push(...next.filter((b, i) => b !== e.brushes![i]));
        }
      }
      worldNext.forEach((b, i) => { if (b !== st.mapDoc.worldBrushes[i]) touched.push(b); });
      if (!touched.length || !touched.every(brushHasVolume)) return st;
      return {
        mapDoc: {
          ...st.mapDoc,
          entities: st.mapDoc.entities.map((e) => entNext.has(e.id) ? { ...e, brushes: entNext.get(e.id)! } : e),
          worldBrushes: worldNext
        }
      };
    });
  },
  selectedWorld: [] as number[],
  selectedPatches: [] as number[],
  toggleWorldBrush: (index, additive) =>
    set((st) => {
      if (!additive) return { selectedWorld: [index], selectedPatches: [], selectedId: null, selectedIds: [], selectedWaypoints: [] };
      const has = st.selectedWorld.includes(index);
      return { selectedWorld: has ? st.selectedWorld.filter((x) => x !== index) : [...st.selectedWorld, index] };
    }),
  duplicateWorldBrush: (index) => {
    let ni = -1;
    set((s) => {
      const b = s.mapDoc.worldBrushes[index];
      if (!b) return s;
      ni = s.mapDoc.worldBrushes.length;
      const tint = [...s.brushTint];
      tint.push(tint[index] ?? null);
      const src = [...s.brushSrc];
      src.push(src[index] ?? null);
      return {
        mapDoc: { ...s.mapDoc, worldBrushes: [...s.mapDoc.worldBrushes, cloneBrush(b)] },
        brushTint: tint,
        brushSrc: src,
        selectedWorld: [ni],
        selectedId: null,
        selectedIds: []
      };
    });
    return ni;
  },
  deleteWorldBrush: (index) =>
    set((st) => ({
      mapDoc: { ...st.mapDoc, worldBrushes: st.mapDoc.worldBrushes.filter((_, i) => i !== index) },
      brushTint: st.brushTint.filter((_, i) => i !== index),
      brushSrc: st.brushSrc.filter((_, i) => i !== index),
      selectedWorld: st.selectedWorld.filter((x) => x !== index).map((x) => x > index ? x - 1 : x)
    })),
  toggleWorldPatch: (index, additive) =>
    set((st) => {
      if (!additive) return { selectedPatches: [index], selectedId: null, selectedIds: [], selectedWorld: [], selectedWaypoints: [] };
      const has = st.selectedPatches.includes(index);
      return { selectedPatches: has ? st.selectedPatches.filter((x) => x !== index) : [...st.selectedPatches, index] };
    }),
  deleteWorldPatch: (index) =>
    set((st) => ({
      mapDoc: { ...st.mapDoc, worldPatches: (st.mapDoc.worldPatches ?? []).filter((_, i) => i !== index) },
      selectedPatches: st.selectedPatches.filter((x) => x !== index).map((x) => x > index ? x - 1 : x),
      focusedPatchControl: st.focusedPatchControl?.patchRef.kind === "worldPatch" && st.focusedPatchControl.patchRef.index === index
        ? null : st.focusedPatchControl
    })),
  focusedPatchControl: null as { patchRef: PatchRef; vert: number } | null,
  setFocusedPatchControl: (hit) => set({ focusedPatchControl: hit }),
  movePatchControl: (ref, vert, delta, joint = false) => {
    if (delta[0] === 0 && delta[1] === 0 && delta[2] === 0) return;
    markMovedOnce();
    set((st) => {
      const edit = (p: import("./types/entities").Patch) => movePatchControlVert(p, vert, delta, joint);
      if (ref.kind === "worldPatch") {
        const list = st.mapDoc.worldPatches ?? [];
        if (!list[ref.index]) return st;
        return { mapDoc: { ...st.mapDoc, worldPatches: list.map((p, i) => (i === ref.index ? edit(p) : p)) } };
      }
      return {
        mapDoc: {
          ...st.mapDoc,
          entities: st.mapDoc.entities.map((e) => {
            if (e.id !== ref.entityId || !e.patches?.[ref.index]) return e;
            return { ...e, patches: e.patches.map((p, i) => (i === ref.index ? edit(p) : p)) };
          })
        }
      };
    });
  },
  // D2 waypoint graph (all journaled via mapDoc; selection is view-only).
  addWaypoint: (pos) => {
    let id: string | null = null;
    const p = snap8v3(pos);
    set((st) => {
      const r = addWaypointNode(st.mapDoc.waypoints.nodes, p);
      id = r.id;
      return {
        mapDoc: { ...st.mapDoc, waypoints: { nodes: r.nodes } },
        selectedWaypoints: [r.id],
        selectedId: null,
        selectedIds: [],
        selectedWorld: [],
        selectedPatches: [],
      };
    });
    return id;
  },
  moveWaypoint: (id, pos) =>
    set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        waypoints: {
          nodes: st.mapDoc.waypoints.nodes.map((n) =>
            n.id === id ? { ...n, pos: snap8v3(pos) } : n),
        },
      },
    })),
  deleteWaypoint: (id) =>
    set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        waypoints: { nodes: deleteWaypointNode(st.mapDoc.waypoints.nodes, id) },
      },
      selectedWaypoints: st.selectedWaypoints.filter((x) => x !== id),
    })),
  /** Delete every selected waypoint in one undo step (Delete key in waypoint tool). */
  deleteSelectedWaypoints: () =>
    set((st) => {
      if (!st.selectedWaypoints.length) return st;
      const gone = new Set(st.selectedWaypoints);
      return {
        mapDoc: {
          ...st.mapDoc,
          waypoints: {
            nodes: st.mapDoc.waypoints.nodes
              .filter((n) => !gone.has(n.id))
              .map((n) => ({ ...n, links: n.links.filter((l) => !gone.has(l.to)) })),
          },
        },
        selectedWaypoints: [],
      };
    }),
  toggleWaypointLink: (a, b, forceJump) =>
    set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        waypoints: { nodes: toggleWaypointLink(st.mapDoc.waypoints.nodes, a, b, forceJump) },
      },
    })),
  setWaypointFlags: (id, flags) =>
    set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        waypoints: {
          nodes: st.mapDoc.waypoints.nodes.map((n) =>
            n.id === id ? { ...n, flags: Math.floor(flags) || 0 } : n),
        },
      },
    })),
  setWaypointWeight: (id, weight) =>
    set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        waypoints: {
          nodes: st.mapDoc.waypoints.nodes.map((n) =>
            n.id === id ? { ...n, weight: Number.isFinite(weight) ? weight : 0 } : n),
        },
      },
    })),
  brushTint: blankParallel<string | null>(null),
  brushSrc: blankParallel<BrushSrc | null>(null),
  setBrushTint: (index, hex) =>
    set((st) => {
      if (index < 0 || index >= st.mapDoc.worldBrushes.length) return st;
      const norm = hex == null ? null : normalizeHex(hex);
      if (hex != null && !norm) return st; // garbage in, ignored
      // Storing the default explicitly is wasteful — null means default green.
      const val = norm && norm !== DEFAULT_WORLD_TINT ? norm : null;
      if ((st.brushTint[index] ?? null) === val) return st;
      const next = [...st.brushTint];
      while (next.length < st.mapDoc.worldBrushes.length) next.push(null);
      next[index] = val;
      return { brushTint: next };
    }),
  placeBrick: (def, origin, texture, yaw, quiet = false) => {
    let ni: number[] = [];
    markDroppedBrick();
    const first = !hasSeenBrickToast();
    const st0 = useProject.getState();
    const normYaw = ((Math.round(((yaw ?? def.defaultYaw) ?? 0) / 30) * 30) % 360 + 360) % 360; // 12 stops
    let brushes = buildBrickBrushes(origin, def, texture, normYaw);
    if (!st0.allowOverlap) {
      // Magnetize to contact first: near-touching drops land flush instead of
      // hovering with a sliver gap (or clipping slightly). Deeper overlaps block.
      const union = unionContact(brushes.map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b));
      if (union) {
        const shift = snapShift(union, obstacleBoxes(st0.mapDoc));
        if (shift[0] || shift[1] || shift[2]) {
          const d: GizmoV3 = [shift[0], shift[1], shift[2]];
          brushes = brushes.map((b) => translateBrush(b, d));
        }
      }
      if (brushes.some((b) => st0.mapDoc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
        if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: overlaps existing geometry — tick Allow overlaps to place it" } });
        return ni;
      }
    }
    set((s) => {
      ni = brushes.map((_, k) => s.mapDoc.worldBrushes.length + k);
      return {
        mapDoc: { ...s.mapDoc, worldBrushes: [...s.mapDoc.worldBrushes, ...brushes] },
        brushTint: [...s.brushTint, ...brushes.map(() => null)],
        brushSrc: [...s.brushSrc, ...brushes.map(() => ({ brick: def.id, yaw: normYaw }))],
        selectedWorld: ni,
        selectedId: null,
        selectedIds: [],
        ...(first ? { toast: { id: Date.now(), text: "Brick placed — Ctrl+Z undoes" } } : null)
      };
    });
    if (first) markSeenBrickToast();
    return ni;
  },
  toast: null as { id: number; text: string } | null,
  showToast: (text) => set({ toast: { id: Date.now(), text } }),
  dismissToast: () => set({ toast: null }),
  groups: [] as EditorGroup[],
  createGroup: (name) => {
    const st = useProject.getState();
    if (st.selectedIds.length < 2) return null;
    const id = `g_${Date.now().toString(36)}`;
    const g: EditorGroup = {
      id,
      name: (name ?? "").trim() || `Group ${st.groups.length + 1}`,
      memberIds: [...st.selectedIds]
    };
    set({ groups: [...st.groups, g] });
    return id;
  },
  renameGroup: (id, name) =>
    set((st) => ({ groups: st.groups.map((g) => g.id === id ? { ...g, name } : g) })),
  deleteGroup: (id) =>
    set((st) => ({ groups: st.groups.filter((g) => g.id !== id) })),
  selectGroup: (id) => {
    const st = useProject.getState();
    const g = st.groups.find((x) => x.id === id);
    if (!g) return;
    const live = g.memberIds.filter((m) => st.mapDoc.entities.some((e) => e.id === m));
    set({ selectedIds: live, selectedId: live.length ? live[live.length - 1] : null, selectedWorld: [], selectedPatches: [] });
  },
  updateEntityField: (id, key, value) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        entities: st.mapDoc.entities.map((e) =>
          e.id === id ? { ...e, fields: { ...e.fields, [key]: value } } : e
        )
      }
    }))),
  applyIssueFix: (fix) => {
    const st = useProject.getState();
    if (fix.needsPaintTexture && !st.paintTexture) {
      const msg = "Arm a paint texture first (Textures tab) — the fix re-points to it";
      st.showToast(msg);
      return msg;
    }
    const res = applyValidationFix(
      { mapDoc: st.mapDoc, presets: st.presets },
      fix,
      { paintTexture: st.paintTexture }
    );
    if (!res.ok) {
      const msg = `Fix failed: ${res.error}`;
      st.showToast(msg);
      return msg;
    }
    withHistoryLabel(`fix ${fix.kind}`, () =>
      set({ mapDoc: res.snapshot.mapDoc, presets: res.snapshot.presets }));
    const msg = `Fixed: ${res.applied}`;
    st.showToast(msg);
    return msg;
  },
  updateEntityOrigin: (id, origin) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        entities: st.mapDoc.entities.map((e) =>
          e.id === id
            ? { ...e, origin, fields: { ...e.fields, origin: `${origin[0]} ${origin[1]} ${origin[2]}` } }
            : e
        )
      }
    }))),
  updatePlaneTexture: (entityId, brushIndex, planeIndex, texture) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        entities: st.mapDoc.entities.map((e) => {
          if (e.id !== entityId || !e.brushes) return e;
          const brushes = e.brushes.map((b, bi) => bi !== brushIndex ? b : {
            ...b,
            planes: b.planes.map((p, pi) => pi !== planeIndex ? p : { ...p, texture })
          });
          return { ...e, brushes };
        })
      }
    }))),
  applyTextureToBrush: (ref, texture) =>
    withHistoryLabel("edit-field", () => set((st) => {
      if (ref.kind === "world") {
        return {
          mapDoc: {
            ...st.mapDoc,
            worldBrushes: st.mapDoc.worldBrushes.map((b, i) => i !== ref.index ? b : {
              ...b, planes: b.planes.map((p) => ({ ...p, texture }))
            })
          }
        };
      }
      const id = ref.entityId!;
      return {
        mapDoc: {
          ...st.mapDoc,
          entities: st.mapDoc.entities.map((e) => {
            if (e.id !== id || !e.brushes) return e;
            const brushes = e.brushes.map((b, i) => i !== ref.index ? b : {
              ...b, planes: b.planes.map((p) => ({ ...p, texture }))
            });
            return { ...e, brushes };
          })
        }
      };
    })),
  setPaintTexture: (paintTexture) => set({ paintTexture }),
  setPendingFacePick: (pendingFacePick) => set({ pendingFacePick }),
  setAssetRoots: () => set((st) => ({ assetRoots: [...assetIndex.roots], assetVersion: st.assetVersion + 1 })),
  gameDir: stored("emmeemap.gameDir"),
  gameExe: stored("emmeemap.gameExe"),
  rendererInfo: null as string | null,
  setRendererInfo: (rendererInfo) => set({ rendererInfo }),
  glStats: null as { programs: number; geometries: number; textures: number } | null,
  setGlStats: (glStats) => set({ glStats }),  setGameDir: (gameDir) => {
    persist("emmeemap.gameDir", gameDir);
    set({ gameDir });
  },
  setGameExe: (gameExe) => {
    persist("emmeemap.gameExe", gameExe);
    set({ gameExe });
  },
  showEnv: stored("emmeemap.showEnv") !== "0", // living backdrop defaults ON
  toggleEnv: () =>
    set((st) => {
      const showEnv = !st.showEnv;
      persist("emmeemap.showEnv", showEnv ? "1" : "0");
      return { showEnv };
    }),
  allowOverlap: stored("emmeemap.allowOverlap") === "1", // solids may interpenetrate; default off
  setAllowOverlap: (allowOverlap) =>
    set(() => {
      persist("emmeemap.allowOverlap", allowOverlap ? "1" : "0");
      return { allowOverlap };
    }),
  faceSnap: stored("emmeemap.faceSnap") !== "0", // side faces dock flush; default on
  setFaceSnap: (faceSnap) =>
    set(() => {
      persist("emmeemap.faceSnap", faceSnap ? "1" : "0");
      return { faceSnap };
    }),
  dragPaint: stored("emmeemap.dragPaint") !== "0", // hold-LMB keeps stamping; default on
  setDragPaint: (dragPaint) =>
    set(() => {
      persist("emmeemap.dragPaint", dragPaint ? "1" : "0");
      return { dragPaint };
    }),
  iceBreakable: stored("emmeemap.iceBreakable") === "1", // breakable ice slabs; default off
  setIceBreakable: (iceBreakable) =>
    set(() => {
      persist("emmeemap.iceBreakable", iceBreakable ? "1" : "0");
      return { iceBreakable };
    }),
  iceHealth: Math.max(1, Math.round(Number(stored("emmeemap.iceHealth")) || 10)), // default 10
  setIceHealth: (iceHealth) =>
    set(() => {
      const v = Math.max(1, Math.round(iceHealth) || 10);
      persist("emmeemap.iceHealth", String(v));
      return { iceHealth: v };
    }),
  boxMode: (stored("emmeemap.boxMode") === "cut" ? "cut" : "build") as "build" | "cut",
  setBoxMode: (boxMode) =>
    set(() => {
      persist("emmeemap.boxMode", boxMode);
      return { boxMode };
    }),
  cutMode: (stored("emmeemap.cutMode") === "out" ? "out" : "in") as CutMode,
  setCutMode: (cutMode) =>
    set(() => {
      persist("emmeemap.cutMode", cutMode);
      return { cutMode };
    }),
  wouldOverlap: (brush: Brush): boolean => {
    const st: ProjectState = useProject.getState();
    return st.mapDoc.worldBrushes.some((o) => brushesOverlap(brush, o));
  },
  layers: defaultLayers(),
  presets: [...kashyyykPresets(), ...embeemapPresets()],
  generatedSkies: [],
  addGeneratedSky: (sky) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      generatedSkies: [...st.generatedSkies.filter((s) => s.name !== sky.name), sky]
    }))),
  deleteGeneratedSky: (name) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      generatedSkies: st.generatedSkies.filter((s) => s.name !== name)
    }))),
  setWorldSpawn: (key, value) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      mapDoc: { ...st.mapDoc, worldspawn: { ...st.mapDoc.worldspawn, [key]: value } }
    }))),
  setLayer: (id, patch) =>
    set((st) => ({ layers: { ...st.layers, [id]: { ...st.layers[id], ...patch } } })),
  soloLayer: (id) =>
    set((st) => {
      if (id == null) {
        const next = { ...st.layers };
        for (const k of Object.keys(next) as LayerId[]) next[k] = { ...next[k], visible: true };
        return { layers: next };
      }
      const next = { ...st.layers };
      for (const k of Object.keys(next) as LayerId[]) next[k] = { ...next[k], visible: k === id };
      return { layers: next };
    }),
  addPreset: (p) =>
    set((st) => ({ presets: st.presets.some((x) => x.id === p.id) ? st.presets : [...st.presets, p] })),
  updatePreset: (id, patch) =>
    set((st) => ({ presets: st.presets.map((x) => x.id === id ? { ...x, ...patch } : x) })),
  deletePreset: (id) =>
    set((st) => ({ presets: st.presets.filter((x) => x.id !== id) })),
  modelImportSeq: 0,
  noteModelImport: (added) => {
    if (added > 0) set((st) => ({ modelImportSeq: st.modelImportSeq + 1 }));
  },
  seenModelGroups: {},
  markModelGroupSeen: (groupId) =>
    set((st) => ({ seenModelGroups: { ...st.seenModelGroups, [groupId]: st.modelImportSeq } })),
  modelPack: {},
  setModelPack: (key, on) =>
    set((st) => ({ modelPack: { ...st.modelPack, [key]: on } })),
  audioPack: {},
  setAudioPack: (key, on) =>
    set((st) => ({ audioPack: { ...st.audioPack, [key]: on } })),
  selections: {},
  stamps: {},
  saveStamp: (name, note) => {
    const st = useProject.getState();
    const ghost = st.copyGhost;
    const entities = ghost ? ghost.entities.map((e) => ({
      id: `sv_${Date.now().toString(36)}`, classname: e.classname,
      origin: [0, 0, 0] as [number, number, number], fields: { ...e.fields },
      ...(e.brushes ? { brushes: e.brushes.map(cloneBrush) } : {}),
      ...(e.patches ? { patches: e.patches.map(clonePatch) } : {}),
    })) : st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id));
    const world = ghost ? ghost.worldBrushes.map(cloneBrush)
      : st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean).map(cloneBrush);
    const worldPatches = ghost ? (ghost.worldPatches ?? []).map(clonePatch)
      : st.selectedPatches.map((i) => (st.mapDoc.worldPatches ?? [])[i]).filter(Boolean).map(clonePatch);
    if (!entities.length && !world.length && !worldPatches.length) {
      set({ toast: { id: Date.now(), text: "Nothing to save — select entities/brushes or pick up a copy first" } });
      return null;
    }
    if (entities.length + world.length > 700) {
      set({ toast: { id: Date.now(), text: `Stamp too big (${entities.length + world.length} pieces, max 700) — save a smaller chunk` } });
      return null;
    }
    const src = ghost ? [...ghost.src]
      : st.selectedWorld.map((i) => st.brushSrc[i] ?? null);
    const frag = captureStampFragment(entities, world, src, worldPatches);
    if (!frag) {
      set({ toast: { id: Date.now(), text: "Nothing to save — selection has no geometry" } });
      return null;
    }
    const id = uniqueStampName(Object.keys(st.stamps), name ?? "stamp");
    const def: StampDef = {
      name: id, ...(note ? { note } : {}),
      anchor: [...frag.anchor] as [number, number, number],
      size: stampFootprint(frag),
      entities: frag.entities.map((e) => ({
        classname: e.classname, fields: { ...e.fields },
        ...(e.origin ? { origin: [...e.origin] as [number, number, number] } : {}),
        ...(e.brushes ? { brushes: e.brushes.map(cloneBrush) } : {}),
        ...(e.patches ? { patches: e.patches.map(clonePatch) } : {}),
      })),
      worldBrushes: frag.worldBrushes.map(cloneBrush),
      worldPatches: (frag.worldPatches ?? []).map(clonePatch),
      src: [...frag.src],
    };
    set((s) => ({
      stamps: { ...s.stamps, [id]: def },
      sessionStamps: [...s.sessionStamps, id],
      stampSeq: s.stampSeq + 1,
      toast: { id: Date.now(), text: `Saved stamp "${id}" (${def.entities.length} entities, ${def.worldBrushes.length} brushes)` },
    }));
    return id;
  },
  deleteStamp: (id) =>
    set((st) => {
      if (!st.stamps[id]) return st;
      const { [id]: _drop, ...rest } = st.stamps;
      return { stamps: rest, sessionStamps: st.sessionStamps.filter((s) => s !== id) };
    }),
  placeStamp: (id, origin, yaw = 0, quiet = false) => {
    const st = useProject.getState();
    const def = st.stamps[id];
    if (!def) {
      if (!quiet) set({ toast: { id: Date.now(), text: `Stamp "${id}" is gone` } });
      return false;
    }
    const res = buildStampPlacement(st.mapDoc, st.allowOverlap, {
      anchor: [...def.anchor] as GizmoV3,
      entities: def.entities.map((e) => ({
        classname: e.classname, fields: { ...e.fields },
        ...(e.origin ? { origin: [...e.origin] as GizmoV3 } : {}),
        ...(e.brushes ? { brushes: e.brushes.map(cloneBrush) } : {}),
        ...(e.patches ? { patches: e.patches.map(clonePatch) } : {}),
      })),
      worldBrushes: def.worldBrushes.map(cloneBrush),
      worldPatches: (def.worldPatches ?? []).map(clonePatch),
      src: [...def.src],
    }, st.mapDoc.entities, origin, yaw);
    if (!res.ok) {
      if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: overlaps existing geometry — tick Allow overlaps to place it" } });
      return false;
    }
    const base = st.mapDoc.worldBrushes.length;
    const patchBase = (st.mapDoc.worldPatches ?? []).length;
    set((s) => ({
      mapDoc: {
        ...s.mapDoc,
        entities: [...s.mapDoc.entities, ...res.placement.entities],
        worldBrushes: [...s.mapDoc.worldBrushes, ...res.placement.worldBrushes],
        worldPatches: [...(s.mapDoc.worldPatches ?? []), ...res.placement.worldPatches]
      },
      brushTint: [...s.brushTint, ...res.placement.worldBrushes.map(() => null)],
      brushSrc: [...s.brushSrc, ...res.placement.src],
      selectedId: res.placement.entities.length ? res.placement.entities[res.placement.entities.length - 1].id : null,
      selectedIds: res.placement.entities.map((e) => e.id),
      selectedWorld: res.placement.worldBrushes.map((_, k) => base + k),
      selectedPatches: res.placement.worldPatches.map((_, k) => patchBase + k)
    }));
    return true;
  },
  mirrorSelection: (axis) => {
    const st = useProject.getState();
    const entities = st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id));
    const world = st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean);
    if (!entities.length && !world.length) {
      set({ toast: { id: Date.now(), text: "Nothing to mirror — select entities/brushes first" } });
      return false;
    }
    // Mirror plane = selection bbox center on that axis.
    let lo = Infinity, hi = -Infinity;
    const eat = (v: number) => { if (v < lo) lo = v; if (v > hi) hi = v; };
    const ai = axis === "x" ? 0 : 1;
    for (const e of entities) {
      const a = entityAnchor(e);
      if (a) eat(a[ai]);
      for (const b of e.brushes ?? []) { const bb = brushBBox(b); if (bb) { eat(bb.min[ai]); eat(bb.max[ai]); } }
    }
    for (const b of world) { const bb = brushBBox(b); if (bb) { eat(bb.min[ai]); eat(bb.max[ai]); } }
    if (!Number.isFinite(lo)) {
      set({ toast: { id: Date.now(), text: "Nothing to mirror — selection has no geometry" } });
      return false;
    }
    const plane = Math.round((lo + hi) / 2);
    const newWorld = world.map((b) => mirrorBrush(cloneBrush(b), axis, plane));
    const newSrc = st.selectedWorld.map((i) => st.brushSrc[i] ?? null);
    const mirrored = mirrorFragmentEntities(
      entities.map((e) => ({ classname: e.classname, fields: { ...e.fields }, origin: e.origin ? [...e.origin] as [number, number, number] : undefined, brushes: e.brushes?.map(cloneBrush) })),
      axis, plane
    );
    let n = 0;
    const { entities: fresh } = remapTargetnames(mirrored, st.mapDoc.entities, () => `e_m${Date.now().toString(36)}${(n++).toString(36)}`);
    const base = st.mapDoc.worldBrushes.length;
    set((s) => ({
      mapDoc: {
        ...s.mapDoc,
        entities: [...s.mapDoc.entities, ...fresh.map((e) => ({ ...e, origin: e.origin as [number, number, number] }))],
        worldBrushes: [...s.mapDoc.worldBrushes, ...newWorld]
      },
      brushTint: [...s.brushTint, ...newWorld.map(() => null)],
      brushSrc: [...s.brushSrc, ...newSrc],
      selectedIds: fresh.map((e) => e.id),
      selectedId: fresh.length ? fresh[fresh.length - 1].id : null,
      selectedWorld: newWorld.map((_, k) => base + k)
    }));
    st.showToast(`Mirrored ${fresh.length + newWorld.length} piece(s) across ${axis}=${plane}`);
    return true;
  },
  lastDrop: null as { ref: string; texture: string | null } | null,
  setLastDrop: (d) => set({ lastDrop: d }),
  repeatLastDrop: () => {
    const st = useProject.getState();
    const ld = st.lastDrop;
    if (!ld) {
      st.showToast("Nothing to repeat yet — drop something first");
      return false;
    }
    if (ld.texture) st.setPaintTexture(ld.texture);
    st.armPlacement(ld.ref);
    return true;
  },
  sessionStamps: [] as string[],
  stampSeq: 0,
  seenStamps: {} as Record<string, number>,
  markStampSeen: (id) =>
    set((st) => ({ seenStamps: { ...st.seenStamps, [id]: st.stampSeq } })),
  snapshots: [],
  refreshSnapshots: async (dir) => {
    if (!isDesktop()) {
      set({
        snapshots: [...webSnapshots.entries()].map(([name, s]) => ({
          name, savedAt: s.savedAt, bytes: s.text.length,
        })).sort((a, b) => a.name.localeCompare(b.name)),
      });
      return;
    }
    const snapDir = `${dir.replace(/[\\/]+$/, "")}/snapshots`;
    try {
      const { readDir, readTextFile } = await import("@tauri-apps/plugin-fs");
      const entries = await readDir(snapDir);
      const out: ProjectSnapshotMeta[] = [];
      for (const e of entries) {
        if (e.isDirectory || !e.name.endsWith(".embeemap.json")) continue;
        try {
          const text = await readTextFile(`${snapDir}/${e.name}`);
          const parsed = JSON.parse(text) as { savedAt?: unknown };
          out.push({
            name: e.name.slice(0, -".embeemap.json".length),
            savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : new Date(0).toISOString(),
            bytes: text.length,
          });
        } catch { /* skip unreadable sidecars */ }
      }
      out.sort((a, b) => a.name.localeCompare(b.name));
      set({ snapshots: out });
    } catch {
      set({ snapshots: [] }); // no snapshots dir yet
    }
  },
  saveSnapshot: async (dir, name) => {
    const clean = (name ?? "").trim() || `snap-${Date.now().toString(36)}`;
    if (!/^[\w-]{1,48}$/.test(clean)) {
      set({ toast: { id: Date.now(), text: `Bad snapshot name "${clean}" — use letters, digits, _ (max 48)` } });
      return null;
    }
    const st = useProject.getState();
    const text = serializeProject({
      mapDoc: st.mapDoc, siege: st.siege, teamConfigs: st.teamConfigs,
      icarusScripts: st.icarusScripts, gameFiles: st.gameFiles, presets: st.presets, generatedSkies: st.generatedSkies,
      modelPack: st.modelPack, audioPack: st.audioPack, selections: st.selections, stamps: st.stamps,
      editor: { layers: st.layers, groups: st.groups, brushTint: st.brushTint, brushSrc: st.brushSrc, referenceImages: st.referenceNames },
    });
    const savedAt = new Date().toISOString();
    if (!isDesktop()) {
      webSnapshots.set(clean, { text, savedAt });
      set((s) => ({
        snapshots: [...s.snapshots.filter((x) => x.name !== clean), { name: clean, savedAt, bytes: text.length }]
          .sort((a, b) => a.name.localeCompare(b.name)),
        toast: { id: Date.now(), text: `Snapshot "${clean}" kept for this session (web preview has no project dir)` },
      }));
      return clean;
    }
    try {
      const { mkdir, writeTextFile } = await import("@tauri-apps/plugin-fs");
      const snapDir = `${dir.replace(/[\\/]+$/, "")}/snapshots`;
      await mkdir(snapDir, { recursive: true });
      const existed = st.snapshots.some((x) => x.name === clean);
      await writeTextFile(`${snapDir}/${snapshotFileName(clean)}`, text);
      set((s) => ({
        snapshots: [...s.snapshots.filter((x) => x.name !== clean), { name: clean, savedAt, bytes: text.length }]
          .sort((a, b) => a.name.localeCompare(b.name)),
        toast: { id: Date.now(), text: existed ? `Snapshot "${clean}" updated` : `Snapshot "${clean}" saved` },
      }));
      return clean;
    } catch (e) {
      set({ toast: { id: Date.now(), text: `Snapshot save failed: ${String(e)}` } });
      return null;
    }
  },
  restoreSnapshot: async (dir, name) => {
    let text: string;
    if (isDesktop()) {
      const snapDir = `${dir.replace(/[\\/]+$/, "")}/snapshots`;
      try {
        const { readTextFile } = await import("@tauri-apps/plugin-fs");
        text = await readTextFile(`${snapDir}/${snapshotFileName(name)}`);
      } catch {
        const msg = `Snapshot "${name}" not found`;
        useProject.getState().showToast(msg);
        return msg;
      }
    } else {
      const hit = webSnapshots.get(name);
      if (!hit) {
        const msg = `Snapshot "${name}" not found`;
        useProject.getState().showToast(msg);
        return msg;
      }
      text = hit.text;
    }
    try {
      const { parseProjectFile } = await import("./lib/projectFile");
      useProject.getState().loadProject(parseProjectFile(text));
      const msg = `Restored snapshot "${name}"`;
      useProject.getState().showToast(msg);
      return msg;
    } catch (e) {
      const msg = `Snapshot "${name}" is corrupt: ${e instanceof Error ? e.message : String(e)}`;
      useProject.getState().showToast(msg);
      return msg;
    }
  },
  deleteSnapshot: async (dir, name) => {
    if (isDesktop()) {
      try {
        const { remove } = await import("@tauri-apps/plugin-fs");
        await remove(`${dir.replace(/[\\/]+$/, "")}/snapshots/${snapshotFileName(name)}`);
      } catch (e) {
        useProject.getState().showToast(`Snapshot delete failed: ${String(e)}`);
        return;
      }
    } else {
      webSnapshots.delete(name);
    }
    set((s) => ({ snapshots: s.snapshots.filter((x) => x.name !== name) }));
  },
  sim: { playing: false, side: 1 as 1 | 2, objectivesDone: {}, messages: [], roundOver: null, timeLeft: null, avatar: null, runId: 0, paused: false, dirty: false },
  simStart: (side) => {
    if (!hasPlayedOnce()) markPlayedOnce();
    startPlaytestRecorder();
    set((st) => {
      const spawn = st.mapDoc.entities.find((e) => e.classname === (side === 1 ? "info_player_siegeteam1" : "info_player_siegeteam2"));
      const timed = [st.siege.teams.team1, st.siege.teams.team2].map((b) => st.siege.blocks[b]?.Timed).find((t) => t != null) ?? null;
      return {
        sim: {
          playing: true, side,
          objectivesDone: {}, messages: [`Sim started — side Team ${side}`], roundOver: null,
          timeLeft: typeof timed === "number" ? timed : null,
          avatar: spawn?.origin ? [spawn.origin[0], spawn.origin[1], spawn.origin[2] + 40] : [0, 0, 120] as [number, number, number],
          runId: Date.now(), paused: false, dirty: false
        },
        playtestPath: [], playtestShots: []
      };
    });
  },
  simStartAt: (origin) => {
    if (!hasPlayedOnce()) markPlayedOnce();
    startPlaytestRecorder();
    set((st) => {
      const timed = [st.siege.teams.team1, st.siege.teams.team2].map((b) => st.siege.blocks[b]?.Timed).find((t) => t != null) ?? null;
      return {
        sim: {
          playing: true, side: st.sim.side,
          objectivesDone: {}, messages: [`Sim started here — side Team ${st.sim.side}`], roundOver: null,
          timeLeft: typeof timed === "number" ? timed : null,
          avatar: [origin[0], origin[1], origin[2] + 40] as [number, number, number],
          runId: Date.now(), paused: false, dirty: false
        },
        playtestPath: [], playtestShots: []
      };
    });
  },
  simStop: () => {
    stopPlaytestRecorder();
    set((st) => ({ sim: { ...st.sim, playing: false, paused: false } }));
  },
  simResetPlay: () => {
    startPlaytestRecorder();
    set((st) => ({
      sim: {
        ...st.sim, objectivesDone: {}, messages: [`Sim reset — side Team ${st.sim.side}`], roundOver: null, runId: Date.now(),
        paused: false, dirty: false,
        avatar: (() => {
          const spawn = st.mapDoc.entities.find((e) => e.classname === (st.sim.side === 1 ? "info_player_siegeteam1" : "info_player_siegeteam2"));
          return (spawn?.origin ? [spawn.origin[0], spawn.origin[1], spawn.origin[2] + 40] : [0, 0, 120]) as [number, number, number];
        })(),
        timeLeft: (() => {
          const timed = [st.siege.teams.team1, st.siege.teams.team2].map((b) => st.siege.blocks[b]?.Timed).find((t) => t != null);
          return typeof timed === "number" ? timed : null;
        })()
      },
      playtestPath: [], playtestShots: []
    }));
  },
  simPause: () => set((st) => (st.sim.playing && !st.sim.paused ? { sim: { ...st.sim, paused: true } } : st)),
  simResume: () => set((st) => (st.sim.paused ? { sim: { ...st.sim, paused: false } } : st)),
  simMarkDirty: () => set((st) => (st.sim.playing && !st.sim.dirty ? { sim: { ...st.sim, dirty: true } } : st)),
  simObjective: (side, index, done) =>
    set((st) => ({
      sim: { ...st.sim, objectivesDone: { ...st.sim.objectivesDone, [`${side}:${index}`]: done } }
    })),
  simMessage: (text) =>
    set((st) => ({ sim: { ...st.sim, messages: [...st.sim.messages.slice(-49), text] } })),
  simRoundOver: (text) =>
    set((st) => ({ sim: { ...st.sim, roundOver: text } })),
  simTick: (timeLeft) =>
    set((st) => (st.sim.timeLeft === timeLeft ? st : { sim: { ...st.sim, timeLeft } })),
  icarusScripts: [tutorialScaleScript()],
  addScript: (name) =>
    set((st) => st.icarusScripts.some((s) => s.name === name)
      ? st
      : { icarusScripts: [...st.icarusScripts, createScript(name)] }),
  updateScript: (name, patch) =>
    set((st) => ({ icarusScripts: st.icarusScripts.map((s) => s.name === name ? { ...s, ...patch } : s) })),
  deleteScript: (name) =>
    set((st) => ({ icarusScripts: st.icarusScripts.filter((s) => s.name !== name) })),
  loadProject: (p: ProjectFile) => {
    // New document: the old stacks are meaningless; suppress the journal push, then clear.
    historySuppressOnce = true;
    past.length = 0;
    future.length = 0;
    historyLastLabel = "";
    const layers = defaultLayers();
    if (p.editor?.layers) {
      for (const k of Object.keys(layers) as LayerId[]) {
        const saved = (p.editor.layers as Partial<Record<LayerId, { visible?: boolean; locked?: boolean }>>)[k];
        if (saved) layers[k] = { visible: saved.visible ?? true, locked: saved.locked ?? false };
      }
    }
    // F2 BSP ghost defaults to hidden (it only exists while a BSP is loaded
    // this session); an explicit saved visible flag is still honored.
    if (!p.editor?.layers || (p.editor.layers as Partial<Record<string, { visible?: boolean }>>).bspref === undefined) {
      layers.bspref = { visible: false, locked: false };
    }
    const groups = Array.isArray(p.editor?.groups)
      ? (p.editor.groups as EditorGroup[]).filter((g) => g && typeof g.id === "string").map((g) => ({
          id: g.id, name: String(g.name ?? "Group"), memberIds: (g.memberIds ?? []).filter((m) => typeof m === "string")
        }))
      : [];
    // Drop group members that no longer exist in the loaded doc.
    const liveIds = new Set(p.mapDoc.entities.map((e) => e.id));
    const cleanGroups = groups.map((g) => ({ ...g, memberIds: g.memberIds.filter((m) => liveIds.has(m)) }));
    // Editor-only tint: accept a parallel array, pad/truncate to the brush list.
    const rawTint = Array.isArray(p.editor?.brushTint) ? p.editor.brushTint : [];
    const brushTint: (string | null)[] = p.mapDoc.worldBrushes.map((_, i) => {
      const v = rawTint[i];
      if (typeof v !== "string") return null;
      const n = normalizeHex(v);
      return n && n !== DEFAULT_WORLD_TINT ? n : null;
    });
    // Editor-only brick provenance: same treatment (def id + 0-359 yaw).
    const rawSrc = Array.isArray(p.editor?.brushSrc) ? p.editor.brushSrc : [];
    const brushSrc: (BrushSrc | null)[] = p.mapDoc.worldBrushes.map((_, i) => {
      const v = rawSrc[i] as { brick?: unknown; yaw?: unknown } | null | undefined;
      if (!v || typeof v !== "object") return null;
      const brick = typeof v.brick === "string" ? v.brick : null;
      const yaw = typeof v.yaw === "number" && Number.isFinite(v.yaw) ? ((Math.round(v.yaw) % 360) + 360) % 360 : 0;
      return brick || yaw !== 0 ? { brick, yaw } : null;
    });
    set({
      mapDoc: {
        ...p.mapDoc,
        // Old saves predate waypoints: normalize (missing → empty, garbage → cleaned).
        waypoints: normalizeWaypoints((p.mapDoc as { waypoints?: unknown }).waypoints),
        // Old saves predate bookmarks too: same treatment.
        cameraBookmarks: normalizeBookmarks((p.mapDoc as { cameraBookmarks?: unknown }).cameraBookmarks),
        // Old saves predate patches (missing → empty; shape otherwise trusted).
        worldPatches: Array.isArray(p.mapDoc.worldPatches) ? p.mapDoc.worldPatches : [],
      },
      siege: p.siege,
      teamConfigs: p.teamConfigs,
      icarusScripts: p.icarusScripts,
      gameFiles: p.gameFiles ? normalizeAuthoredGameFiles(p.gameFiles) : {},
      presets: Array.isArray(p.presets) && p.presets.length > 0 ? p.presets as Preset[] : [...kashyyykPresets(), ...embeemapPresets()],
      modelPack: (p.modelPack && typeof p.modelPack === "object" && !Array.isArray(p.modelPack))
        ? Object.fromEntries(Object.entries(p.modelPack).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>
        : {},
      audioPack: (p.audioPack && typeof p.audioPack === "object" && !Array.isArray(p.audioPack))
        ? Object.fromEntries(Object.entries(p.audioPack).filter(([, v]) => typeof v === "boolean")) as Record<string, boolean>
        : {},
      selections: (p.selections && typeof p.selections === "object" && !Array.isArray(p.selections))
        ? Object.fromEntries(
            Object.entries(p.selections).filter(([, v]) =>
              v && typeof v === "object" && Array.isArray((v as SelectionDef).min) && Array.isArray((v as SelectionDef).max))
          ) as Record<string, SelectionDef>
        : {},
      stamps: (p.stamps && typeof p.stamps === "object" && !Array.isArray(p.stamps))
        ? Object.fromEntries(
            Object.entries(p.stamps).filter(([, v]) => {
              const s = v as Partial<StampDef>;
              return s && typeof s === "object" && typeof s.name === "string" &&
                Array.isArray(s.anchor) && Array.isArray(s.size) &&
                Array.isArray(s.entities) && Array.isArray(s.worldBrushes) && Array.isArray(s.src);
            })
          ) as Record<string, StampDef>
        : {},
      sessionStamps: [],
      seenStamps: {},
      generatedSkies: Array.isArray(p.generatedSkies)
        ? (p.generatedSkies as GeneratedSky[]).filter((s) => s && typeof s.name === "string" && typeof s.description === "string")
        : [],
      layers,
      groups: cleanGroups,
      brushTint,
      brushSrc,      // C1 reference images: keep editor-listed disk names, drop the viewer
      // selection (bytes resolve lazily; web drops are session-only anyway).
      referenceNames: Array.isArray(p.editor?.referenceImages)
        ? (p.editor.referenceImages as unknown[]).filter((n): n is string => typeof n === "string" && n.length > 0)
        : [],
      // F2 BSP reference: session-only bytes, dropped on load; layer off
      // by default (a saved visible flag is honored, like other layers).
      bspRef: null,
      activeReference: null,
      selectedId: null,
      selectedIds: [],
      selectedWorld: [],
      selectedPatches: [],
      placeArmed: null,
      copyGhost: null,
      paintTexture: null,
      pendingFacePick: null,
      undoDepth: 0,
      redoDepth: 0,
      playtestPath: [],
      playtestShots: []
    });
    clearPlaytestRecorder();
  },
  addEntity: (classname) =>
    set((st) => {
      const inst = {
        id: `e_${Date.now().toString(36)}`,
        classname,
        origin: [0, 0, 64] as [number, number, number],
        fields: { classname, origin: "0 0 64" }
      };
      return { mapDoc: { ...st.mapDoc, entities: [...st.mapDoc.entities, inst] }, selectedId: inst.id, selectedIds: [inst.id] };
    }),
  deleteEntity: (id) =>
    set((st) => ({
      mapDoc: { ...st.mapDoc, entities: st.mapDoc.entities.filter((e) => e.id !== id) },
      selectedId: st.selectedId === id ? null : st.selectedId,
      selectedIds: st.selectedIds.filter((x) => x !== id),
      groups: st.groups.map((g) => ({ ...g, memberIds: g.memberIds.filter((m) => m !== id) }))
    })),
  cameraJump: null,
  requestCameraJump: (target) =>
    set({ cameraJump: { pos: [target[0] + 280, target[1] - 320, target[2] + 240], target, seq: Date.now() } }),
  jumpCamera: (pos, target) =>
    set({ cameraJump: { pos: [...pos], target: [...target], seq: Date.now() } }),
  tool: "select" as PaintTool,
  setTool: (tool) =>
    set({
      tool,
      // Leaving Place/Copy disarms it — Select/Move/Box/Face never place.
      ...(tool === "place" ? null : { placeArmed: null }),
      ...(tool === "copy" ? null : { copyGhost: null })
    }),
  asideTab: "place" as AsideTab,
  setAsideTab: (asideTab) => set({ asideTab }),
  drawerTab: "checklist" as DrawerTab,
  setDrawerTab: (drawerTab) => set({ drawerTab }),
  drawerOpen: (() => {
    try { return localStorage.getItem("emmeemap.drawer") !== "closed"; }
    catch { return true; }
  })(),
  setDrawerOpen: (drawerOpen) => {
    try { localStorage.setItem("emmeemap.drawer", drawerOpen ? "open" : "closed"); } catch { /* private mode — session only */ }
    set({ drawerOpen });
  },
  paletteOpen: false,
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  xray: false,
  setXray: (xray) => set({ xray }),
  planInset: false,
  setPlanInset: (planInset) => set({ planInset }),
  activeRoomId: null,
  setActiveRoomId: (activeRoomId) => set({ activeRoomId }),
  planHalf: 1200,
  setPlanHalf: (planHalf) => set({ planHalf: Math.min(4000, Math.max(300, Math.round(planHalf))) }),
  moveDialogOpen: false,
  setMoveDialogOpen: (moveDialogOpen) => set({ moveDialogOpen }),
  tintInTextured: stored("emmeemap.tintInTextured") === "1", // default OFF: true paint reads
  setTintInTextured: (tintInTextured) =>
    set(() => {
      persist("emmeemap.tintInTextured", tintInTextured ? "1" : "0");
      return { tintInTextured };
    }),
  sketch: stored("emmeemap.sketch") === "1", // default OFF: full textured viewport
  setSketch: (sketch) =>
    set(() => {
      persist("emmeemap.sketch", sketch ? "1" : "0");
      return { sketch };
    }),
  referenceNames: [],
  setReferenceNames: (referenceNames) => set({ referenceNames }),
  activeReference: null,
  setActiveReference: (activeReference) => set({ activeReference }),
  bspRef: null,
  setBspRef: (bspRef) => set({ bspRef }),
  referenceOpacity: (() => {
    try {
      const v = Number(localStorage.getItem("emmeemap.referenceOpacity"));
      return Number.isFinite(v) ? Math.min(1, Math.max(0.15, v)) : 0.85;
    } catch { return 0.85; }
  })(),
  setReferenceOpacity: (v) =>
    set(() => {
      const referenceOpacity = Math.min(1, Math.max(0.15, v));
      persist("emmeemap.referenceOpacity", String(referenceOpacity));
      return { referenceOpacity };
    }),
  referenceOnTop: stored("emmeemap.referenceOnTop") !== "0", // default ON: floats above everything
  setReferenceOnTop: (referenceOnTop) =>
    set(() => {
      persist("emmeemap.referenceOnTop", referenceOnTop ? "1" : "0");
      return { referenceOnTop };
    }),
  referenceViewerXY: (() => {
    try {
      const raw = localStorage.getItem("emmeemap.referenceViewerXY");
      if (!raw) return null;
      const p = JSON.parse(raw) as unknown;
      if (Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n))) {
        return [Math.max(0, Math.round(p[0])), Math.max(0, Math.round(p[1]))] as [number, number];
      }
      return null;
    } catch { return null; }
  })(),
  setReferenceViewerXY: (referenceViewerXY) =>
    set(() => {
      persist("emmeemap.referenceViewerXY", referenceViewerXY ? JSON.stringify(referenceViewerXY) : null);
      return { referenceViewerXY };
    }),
  referenceOverlay: (() => {
    try {
      const raw = localStorage.getItem("emmeemap.referenceOverlay");
      if (!raw) return null;
      const p = JSON.parse(raw) as unknown;
      if (!p || typeof p !== "object") return null;
      const o = p as Record<string, unknown>;
      if (typeof o["scale"] !== "number" || typeof o["dx"] !== "number" || typeof o["dy"] !== "number") return null;
      return {
        scale: Math.min(200, Math.max(25, Math.round(o["scale"] as number))),
        dx: Math.min(2000, Math.max(-2000, Math.round(o["dx"] as number))),
        dy: Math.min(2000, Math.max(-2000, Math.round(o["dy"] as number))),
      };
    } catch { return null; }
  })(),
  setReferenceOverlay: (referenceOverlay) =>
    set(() => {
      persist("emmeemap.referenceOverlay", referenceOverlay ? JSON.stringify(referenceOverlay) : null);
      return { referenceOverlay };
    }),
  referenceLayout: ((): "float" | "overlay" | "side" => {
    try {
      const v = localStorage.getItem("emmeemap.referenceLayout");
      return v === "overlay" || v === "side" ? v : "float";
    } catch { return "float"; }
  })(),
  setReferenceLayout: (referenceLayout) =>
    set(() => {
      persist("emmeemap.referenceLayout", referenceLayout);
      return { referenceLayout };
    }),
  saveCameraBookmark: (name) => {
    const st = useProject.getState();
    const pose = currentCameraPose() ?? rtsFrame(computeFit(st.mapDoc));
    const { list, name: final } = addBookmark(normalizeBookmarks(st.mapDoc.cameraBookmarks), name ?? "", pose.pos, pose.target);
    if (!final) {
      st.showToast("Bookmark list is full (24) — delete one first");
      return;
    }
    set({ mapDoc: { ...st.mapDoc, cameraBookmarks: list } });
    st.showToast(`Saved bookmark "${final}"`);
  },
  deleteCameraBookmark: (name) =>
    set((st) => ({ mapDoc: { ...st.mapDoc, cameraBookmarks: deleteBookmark(normalizeBookmarks(st.mapDoc.cameraBookmarks), name) } })),
  gotoCameraBookmark: (name) => {
    const st = useProject.getState();
    const hit = normalizeBookmarks(st.mapDoc.cameraBookmarks).find((b) => b.name === name);
    if (!hit) { st.showToast(`Bookmark "${name}" is gone`); return; }
    st.jumpCamera([...hit.pos], [...hit.target]);
    st.showToast(`Bookmark "${name}"`);
  },
  cycleCameraBookmark: () => {
    const st = useProject.getState();
    const list = normalizeBookmarks(st.mapDoc.cameraBookmarks);
    if (!list.length) { st.showToast("No camera bookmarks — press B to save this view"); return; }
    bookmarkCycleIdx = (bookmarkCycleIdx + 1) % list.length;
    const hit = list[bookmarkCycleIdx];
    st.jumpCamera([...hit.pos], [...hit.target]);
    st.showToast(`Bookmark "${hit.name}" (${bookmarkCycleIdx + 1}/${list.length})`);
  },
  projectDir: "",
  setProjectDir: (projectDir) => {
    const st = useProject.getState();
    if (st.projectDir === projectDir) return;
    set({ projectDir });
  },
  playtestPath: [],
  playtestShots: [],
  notePlaytestSample: () =>
    set({ playtestPath: [...getPlaytestPath()], playtestShots: [...getPlaytestShots()] }),
  savePlaytestRun: () => {
    const st = useProject.getState();
    if (isDesktop()) {
      const stamp = getPlaytestRunStamp();
      const body = {
        map: st.mapDoc.mapName, savedAt: new Date().toISOString(),
        path: getPlaytestPath(),
        shots: getPlaytestShots().map((s) => ({ name: s.name, at: s.at, pos: s.pos, target: s.target })),
      };
      const dir = `${st.projectDir.replace(/[\\/]+$/, "")}\\${PLAYTEST_DIR}\\${stamp}`;
      void (async () => {
        try {
          const { mkdir, writeTextFile } = await import("@tauri-apps/plugin-fs");
          await mkdir(dir, { recursive: true });
          await writeTextFile(`${dir}\\path.json`, JSON.stringify(body, null, 2));
          st.showToast(`Playtest run saved → ${dir} (${body.path.length} pts, ${body.shots.length} shots)`);
        } catch (e) {
          st.showToast(`Playtest save failed: ${String(e)}`);
        }
      })();
    } else {
      st.showToast(`Run kept for this session (web preview has no project dir): ${getPlaytestPath().length} pts, ${getPlaytestShots().length} shots`);
    }
  },
  clearPlaytestRun: () => {
    clearPlaytestRecorder();
    set({ playtestPath: [], playtestShots: [] });
  },
  savePlaytestCopy: async (dir) => {
    const st = useProject.getState();
    const { doc, label } = buildPlaytestCopyDoc(st.mapDoc, st.selectedWorld, st.selectedIds);
    const clean = (`playtest-${st.mapDoc.mapName}`.replace(/[^A-Za-z0-9_-]/g, "") || "playtest-map").slice(0, 48);
    const text = serializeProject({
      mapDoc: doc, siege: st.siege, teamConfigs: st.teamConfigs,
      icarusScripts: st.icarusScripts, gameFiles: st.gameFiles, presets: st.presets, generatedSkies: st.generatedSkies,
      modelPack: st.modelPack, audioPack: st.audioPack, selections: st.selections, stamps: st.stamps,
      editor: { layers: st.layers, groups: st.groups, brushTint: st.brushTint, brushSrc: st.brushSrc, referenceImages: st.referenceNames },
    });
    const savedAt = new Date().toISOString();
    if (!isDesktop()) {
      webSnapshots.set(clean, { text, savedAt });
      set((s) => ({
        snapshots: [...s.snapshots.filter((x) => x.name !== clean), { name: clean, savedAt, bytes: text.length }]
          .sort((a, b) => a.name.localeCompare(b.name)),
        toast: { id: Date.now(), text: `Playtest copy "${clean}" kept for this session (${label}) — restore it from Snapshots` },
      }));
      return;
    }
    try {
      const { mkdir, writeTextFile } = await import("@tauri-apps/plugin-fs");
      const snapDir = `${dir.replace(/[\\/]+$/, "")}/snapshots`;
      await mkdir(snapDir, { recursive: true });
      await writeTextFile(`${snapDir}/${clean}.embeemap.json`, text);
      await st.refreshSnapshots(dir);
      st.showToast(`Playtest copy "${clean}" saved (${label}) — no compile needed, restore it from Snapshots`);
    } catch (e) {
      st.showToast(`Playtest copy failed: ${String(e)}`);
    }
  },
  placeArmed: brickRef("floor") as string | null,
  // Arming switches to the Place tool: Select itself is never armed.
  armPlacement: (classname) => set({ placeArmed: classname, tool: "place" as PaintTool }),
  cancelPlacement: () => set({ placeArmed: null }),
  copyGhost: null as CopyGhost | null,
  armCopy: () => {
    const st = useProject.getState();
    const entities = st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id));
    const world = st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean);
    const worldPatchesSel = st.selectedPatches.map((i) => (st.mapDoc.worldPatches ?? [])[i]).filter(Boolean);
    if (!entities.length && !world.length && !worldPatchesSel.length) return false;
    // Anchor = center of the union bbox (entity anchors + brush boxes).
    let min: GizmoV3 | null = null;
    let max: GizmoV3 | null = null;
    const eat = (p: GizmoV3) => {
      if (!min || !max) { min = [...p] as GizmoV3; max = [...p] as GizmoV3; return; }
      for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
        if (p[a] < min[a]) min[a] = p[a];
        if (p[a] > max[a]) max[a] = p[a];
      }
    };
    for (const e of entities) { const a = entityAnchor(e); if (a) eat(a); }
    for (const b of world) { const bb = brushBBox(b); if (bb) { eat(bb.min); eat(bb.max); } }
    for (const p of worldPatchesSel) { const bb = patchBBox(p); eat(bb.min); eat(bb.max); }
    if (!min || !max) return false;
    const anchor: GizmoV3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const size: GizmoV3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    set({
      copyGhost: {
        entities: entities.map((e) => ({
          classname: e.classname,
          fields: { ...e.fields },
          brushes: e.brushes?.map(cloneBrush),
          patches: e.patches?.map(clonePatch)
        })),
        worldBrushes: world.map(cloneBrush),
        worldPatches: worldPatchesSel.map(clonePatch),
        src: st.selectedWorld.map((i) => st.brushSrc[i] ?? null),
        anchor,
        size
      },
      tool: "copy"
    });
    return true;
  },
  cancelCopy: () => set({ copyGhost: null }),
  stampCopy: (origin, yaw = 0, quiet = false) => {
    const st = useProject.getState();
    const snap = st.copyGhost;
    if (!snap) return false;
    const res = buildStampPlacement(st.mapDoc, st.allowOverlap, snap, st.mapDoc.entities, origin, yaw);
    if (!res.ok) {
      if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: overlaps existing geometry — tick Allow overlaps to place it" } });
      return false;
    }
    const { entities: newEntities, worldBrushes: newBrushes, worldPatches: newPatches, src: newSrc } = res.placement;
    const base = st.mapDoc.worldBrushes.length;
    const patchBase = (st.mapDoc.worldPatches ?? []).length;
    set((s) => ({
      mapDoc: {
        ...s.mapDoc,
        entities: [...s.mapDoc.entities, ...newEntities],
        worldBrushes: [...s.mapDoc.worldBrushes, ...newBrushes],
        worldPatches: [...(s.mapDoc.worldPatches ?? []), ...newPatches]
      },
      brushTint: [...s.brushTint, ...newBrushes.map(() => null)],
      brushSrc: [...s.brushSrc, ...newSrc],
      selectedId: newEntities.length ? newEntities[newEntities.length - 1].id : null,
      selectedIds: newEntities.map((e) => e.id),
      selectedWorld: newBrushes.map((_, k) => base + k),
      selectedPatches: newPatches.map((_, k) => patchBase + k)
    }));
    return true;
  },
  npcDraft: { side: 1 as 1 | 2 | 0, behavior: "guard" as "guard" | "patrol" | "wander" },
  setNpcDraft: (patch) =>
    set((st) => ({ npcDraft: { ...st.npcDraft, ...patch } })),
  placeEntity: (classname, origin) => {
    const st = useProject.getState();
    const extra = isNpcClassname(classname) ? npcDropFields(st.npcDraft.side, st.npcDraft.behavior) : {};
    const inst = buildPlacedEntity(classname, origin, extra);
    set((s) => ({
      mapDoc: { ...s.mapDoc, entities: [...s.mapDoc.entities, inst] },
      selectedId: inst.id,
      selectedIds: [inst.id]
    }));
    return inst.id;
  },
  placeEntityWithFields: (classname, origin, fields) => {
    const inst = buildPlacedEntity(classname, origin, fields);
    set((s) => ({
      mapDoc: { ...s.mapDoc, entities: [...s.mapDoc.entities, inst] },
      selectedId: inst.id,
      selectedIds: [inst.id]
    }));
    return inst.id;
  },
  /** Drop an objective kit: pre-linked entities, auto-grouped, stem never collides. */
  placeKit: (kit, origin) => {
    const st = useProject.getState();
    const side = st.npcDraft.side === 0 ? 1 : st.npcDraft.side;
    const stem = uniqueStem(st.mapDoc.entities, kitBase(kit));
    const { entities, groupName } = buildKit(kit, origin, { stem, side });
    const ids = entities.map((e) => e.id);
    // Single history entry: group is created inline, not via a second set().
    const gid = `g_${Date.now().toString(36)}`;
    set((s) => ({
      mapDoc: { ...s.mapDoc, entities: [...s.mapDoc.entities, ...entities] },
      selectedId: ids[ids.length - 1],
      selectedIds: ids,
      groups: [...s.groups, { id: gid, name: groupName, memberIds: [...ids] }]
    }));
    return ids;
  },
  placeGlass: (def, origin, texture, yaw = 0, quiet = false) => {
    const st0 = useProject.getState();
    let inst: EntityInstance | null = null;
    try {
      inst = buildGlassEntity(origin, def, texture || def.texture, yaw);
    } catch {
      if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: degenerate glass drop" } });
      return null;
    }
    // Overlap rule applies to the solid volume like bricks (glass collides).
    if (!st0.allowOverlap && inst.brushes?.length) {
      const boxes = inst.brushes.map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b);
      const union = unionContact(boxes);
      let brushes = inst.brushes;
      if (union) {
        const shift = snapShift(union, obstacleBoxes(st0.mapDoc));
        if (shift[0] || shift[1] || shift[2]) {
          const d: GizmoV3 = [shift[0], shift[1], shift[2]];
          brushes = brushes.map((b) => translateBrush(b, d));
          const movedOrigin: GizmoV3 = [origin[0] + d[0], origin[1] + d[1], origin[2] + d[2]];
          inst = { ...inst, origin: movedOrigin as [number, number, number], fields: { ...inst.fields, origin: `${movedOrigin[0]} ${movedOrigin[1]} ${movedOrigin[2]}` }, brushes };
        }
      }
      if (brushes.some((b) => st0.mapDoc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
        if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: overlaps existing geometry — tick Allow overlaps to place it" } });
        return null;
      }
    }
    const finalInst = inst;
    set((s) => ({
      mapDoc: { ...s.mapDoc, entities: [...s.mapDoc.entities, finalInst] },
      selectedId: finalInst.id,
      selectedIds: [finalInst.id]
    }));
    return finalInst.id;
  },
  placeIce: (def, origin, texture, yaw = 0, quiet = false) => {
    const st0 = useProject.getState();
    const side = texture || def.texture;
    if (st0.iceBreakable) {
      // Breakable ON: func_breakable brush entity with the armed health.
      let inst: EntityInstance | null = null;
      try {
        inst = buildIceEntity(origin, def, side, yaw, st0.iceHealth);
      } catch {
        if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: degenerate ice drop" } });
        return null;
      }
      // Overlap rule applies to the solid volume like glass (ice collides).
      if (!st0.allowOverlap && inst.brushes?.length) {
        const boxes = inst.brushes.map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b);
        const union = unionContact(boxes);
        let brushes = inst.brushes;
        if (union) {
          const shift = snapShift(union, obstacleBoxes(st0.mapDoc));
          if (shift[0] || shift[1] || shift[2]) {
            const d: GizmoV3 = [shift[0], shift[1], shift[2]];
            brushes = brushes.map((b) => translateBrush(b, d));
            const movedOrigin: GizmoV3 = [origin[0] + d[0], origin[1] + d[1], origin[2] + d[2]];
            inst = { ...inst, origin: movedOrigin as [number, number, number], fields: { ...inst.fields, origin: `${movedOrigin[0]} ${movedOrigin[1]} ${movedOrigin[2]}` }, brushes };
          }
        }
        if (brushes.some((b) => st0.mapDoc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
          if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: overlaps existing geometry — tick Allow overlaps to place it" } });
          return null;
        }
      }
      const finalInst = inst;
      set((s) => ({
        mapDoc: { ...s.mapDoc, entities: [...s.mapDoc.entities, finalInst] },
        selectedId: finalInst.id,
        selectedIds: [finalInst.id]
      }));
      return finalInst.id;
    }
    // Breakable OFF: plain worldspawn slab (structural, seals the map).
    let brushes: Brush[];
    try {
      brushes = [buildIceBrush(origin, def, side, yaw)];
    } catch {
      if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: degenerate ice drop" } });
      return null;
    }
    if (!st0.allowOverlap) {
      const union = unionContact(brushes.map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b));
      if (union) {
        const shift = snapShift(union, obstacleBoxes(st0.mapDoc));
        if (shift[0] || shift[1] || shift[2]) {
          const d: GizmoV3 = [shift[0], shift[1], shift[2]];
          brushes = brushes.map((b) => translateBrush(b, d));
        }
      }
      if (brushes.some((b) => st0.mapDoc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
        if (!quiet) set({ toast: { id: Date.now(), text: "Blocked: overlaps existing geometry — tick Allow overlaps to place it" } });
        return null;
      }
    }
    let ni: number[] = [];
    set((s) => {
      ni = brushes.map((_, k) => s.mapDoc.worldBrushes.length + k);
      return {
        mapDoc: { ...s.mapDoc, worldBrushes: [...s.mapDoc.worldBrushes, ...brushes] },
        brushTint: [...s.brushTint, ...brushes.map(() => null)],
        brushSrc: [...s.brushSrc, ...brushes.map(() => null)],
        selectedWorld: ni,
        selectedId: null,
        selectedIds: []
      };
    });
    return ni;
  },
  cutBrush: (ref, rect, mode) => {
    const st0 = useProject.getState();
    const src: Brush | null = ref.kind === "world"
      ? st0.mapDoc.worldBrushes[ref.index] ?? null
      : st0.mapDoc.entities.find((e) => e.id === ref.entityId)?.brushes?.[ref.index] ?? null;
    if (!src) {
      set({ toast: { id: Date.now(), text: "Cut: brush not found (reselect)" } });
      return 0;
    }
    const pieces = cutBrushPieces(src, rect, mode);
    if (!pieces.length) {
      set({ toast: { id: Date.now(), text: "Cut blocked: rect misses, covers all (Out), or brush is rotated — use axis-aligned" } });
      return 0;
    }
    withHistoryLabel("cut-brush", () => set((st) => {
      if (ref.kind === "world") {
        const worldBrushes = [...st.mapDoc.worldBrushes];
        worldBrushes.splice(ref.index, 1, ...pieces);
        const brushTint = [...st.brushTint];
        const brushSrc = [...st.brushSrc];
        // Cut pieces are free geometry (no longer brick-sized): clear provenance.
        brushTint.splice(ref.index, 1, ...pieces.map(() => null));
        brushSrc.splice(ref.index, 1, ...pieces.map(() => null));
        const base = ref.index;
        const sel = pieces.map((_, k) => base + k);
        return { mapDoc: { ...st.mapDoc, worldBrushes }, brushTint, brushSrc, selectedWorld: sel, selectedId: null, selectedIds: [] };
      }
      const id = ref.entityId!;
      return {
        mapDoc: {
          ...st.mapDoc,
          entities: st.mapDoc.entities.map((e) => {
            if (e.id !== id || !e.brushes) return e;
            const next = [...e.brushes];
            next.splice(ref.index, 1, ...pieces);
            return { ...e, brushes: next };
          })
        },
        selectedId: id,
        selectedIds: [id],
        selectedWorld: [],
        selectedPatches: []
      };
    }));
    return pieces.length;
  },
  addWorldBrush: (brush) =>
    set((st) => ({ mapDoc: { ...st.mapDoc, worldBrushes: [...st.mapDoc.worldBrushes, brush] }, brushTint: [...st.brushTint, null], brushSrc: [...st.brushSrc, null] })),
  packJob: { includeMapSource: false, longName: "", arenaType: "MB", fraglimit: "10", bsp: null, extras: [] as PackExtra[] },
  setPackJob: (patch) =>
    set((st) => ({ packJob: { ...st.packJob, ...patch } })),
  setPackExtras: (fn) =>
    set((st) => ({ packJob: { ...st.packJob, extras: fn(st.packJob.extras) } })),
  updateWorldPlaneTexture: (brushIndex, planeIndex, texture) =>
    withHistoryLabel("edit-field", () => set((st) => ({
      mapDoc: {
        ...st.mapDoc,
        worldBrushes: st.mapDoc.worldBrushes.map((b, i) => i !== brushIndex ? b : {
          ...b,
          planes: b.planes.map((p, pi) => pi !== planeIndex ? p : { ...p, texture })
        })
      }
    }))),
  terraformStroke: (cells, opts) => {
    const st = useProject.getState();
    const allow = opts?.allowOverlap ?? st.allowOverlap;
    const next = [...st.mapDoc.worldBrushes];
    let applied = 0, skipped = 0;
    for (const c of cells) {
      const cur = next[c.index];
      if (!cur) { skipped++; continue; }
      let moved: Brush;
      if (c.top) {
        const idx = topFaceIndex(cur);
        if (idx < 0) { skipped++; continue; }
        moved = {
          ...cur,
          planes: cur.planes.map((p, pi) => pi !== idx ? p : { ...p, p1: c.top![0], p2: c.top![1], p3: c.top![2] }),
        };
      } else {
        moved = setTopHeight(cur, c.newZ);
        if (moved === cur) { skipped++; continue; }
      }
      if (!brushHasVolume(moved)) { skipped++; continue; }
      if (!allow && st.mapDoc.worldBrushes.some((o, j) => j !== c.index && brushesOverlap(moved, o))) { skipped++; continue; }
      next[c.index] = moved;
      applied++;
    }
    if (!applied) return { applied, skipped };
    withHistoryLabel("terraform", () => set(() => ({
      mapDoc: { ...useProject.getState().mapDoc, worldBrushes: next }
    })));
    return { applied, skipped };
  },
  terrainPatch: (opts) => {
    const st = useProject.getState();
    const allow = opts.allowOverlap ?? st.allowOverlap;
    const tx = Math.max(1, Math.floor(opts.tilesX));
    const ty = Math.max(1, Math.floor(opts.tilesY));
    const tile = Math.max(16, Math.round(opts.tile / 8) * 8);
    const x0 = opts.cx - (tx * tile) / 2;
    const y0 = opts.cy - (ty * tile) / 2;
    const made: Brush[] = [];
    let skipped = 0;
    for (let ix = 0; ix < tx; ix++) {
      for (let iy = 0; iy < ty; iy++) {
        const brush = createBoxBrush(
          [x0 + ix * tile, y0 + iy * tile, opts.baseZ],
          [x0 + (ix + 1) * tile, y0 + (iy + 1) * tile, opts.baseZ + 16],
          opts.texture
        );
        if (!allow && (st.mapDoc.worldBrushes.some((o) => brushesOverlap(brush, o)) || made.some((m) => brushesOverlap(brush, m)))) { skipped++; continue; }
        made.push(brush);
      }
    }
    if (!made.length) return { placed: 0, skipped };
    const base = st.mapDoc.worldBrushes.length;
    withHistoryLabel("terraform", () => set((s) => ({
      mapDoc: { ...s.mapDoc, worldBrushes: [...s.mapDoc.worldBrushes, ...made] },
      brushTint: [...s.brushTint, ...made.map(() => null)],
      brushSrc: [...s.brushSrc, ...made.map(() => null)],
      selectedWorld: made.map((_, k) => base + k),
      selectedIds: [],
      selectedId: null
    })));
    return { placed: made.length, skipped };
  },
  setSiege: (siege) => set({ siege }),
  setMapName: (name) =>
    withHistoryLabel("edit-field", () => set((st) => ({ mapDoc: { ...st.mapDoc, mapName: name }, siege: { ...st.siege, mapName: name } }))),
  ensureTeamConfig: (fileName, displayName, side = 1) =>
    set((st) => st.teamConfigs[fileName]
      ? st
      : { teamConfigs: { ...st.teamConfigs, [fileName]: createDefaultTeamConfig(fileName, displayName, side) } }),
  updateTeamConfig: (fileName, cfg) =>
    set((st) => ({ teamConfigs: { ...st.teamConfigs, [fileName]: cfg } })),
  setGameFiles: (files) => set(() => ({ gameFiles: normalizeAuthoredGameFiles(files) })),
  setGameFile: (file) => set((st) => {
    const clean = normalizeAuthoredGameFile(file);
    return { gameFiles: { ...st.gameFiles, [clean.path]: clean } };
  }),
  removeGameFile: (path) => set((st) => {
    const wanted = path.replace(/\\/g, "/").toLowerCase();
    const key = Object.keys(st.gameFiles).find(k => k.toLowerCase() === wanted);
    if (!key) return st;
    const next = { ...st.gameFiles };
    delete next[key];
    return { gameFiles: next };
  }),
  undoDepth: 0,
  redoDepth: 0,
  undo: () => {
    if (!past.length) return;
    const st = useProject.getState();
    const entry = past.pop()!;
    future.push({ label: entry.label, snapshot: docSnapshot(st) });
    historyApplying = true;
    set({
      mapDoc: entry.snapshot.mapDoc, siege: entry.snapshot.siege,
      teamConfigs: entry.snapshot.teamConfigs, icarusScripts: entry.snapshot.icarusScripts,
      gameFiles: entry.snapshot.gameFiles ?? {},
      presets: entry.snapshot.presets, generatedSkies: entry.snapshot.generatedSkies, groups: entry.snapshot.groups,
      modelPack: entry.snapshot.modelPack ?? {}, audioPack: entry.snapshot.audioPack ?? {}, stamps: entry.snapshot.stamps ?? {},
      brushTint: entry.snapshot.brushTint, brushSrc: entry.snapshot.brushSrc,
      selectedId: null, selectedIds: [], selectedWorld: [], selectedPatches: [],
      undoDepth: past.length, redoDepth: future.length
    });
    historyApplying = false;
  },
  redo: () => {
    if (!future.length) return;
    const st = useProject.getState();
    const entry = future.pop()!;
    past.push({ label: entry.label, snapshot: docSnapshot(st) });
    historyApplying = true;
    set({
      mapDoc: entry.snapshot.mapDoc, siege: entry.snapshot.siege,
      teamConfigs: entry.snapshot.teamConfigs, icarusScripts: entry.snapshot.icarusScripts,
      gameFiles: entry.snapshot.gameFiles ?? {},
      presets: entry.snapshot.presets, generatedSkies: entry.snapshot.generatedSkies, groups: entry.snapshot.groups,
      modelPack: entry.snapshot.modelPack ?? {}, audioPack: entry.snapshot.audioPack ?? {}, stamps: entry.snapshot.stamps ?? {},
      brushTint: entry.snapshot.brushTint, brushSrc: entry.snapshot.brushSrc,
      selectedId: null, selectedIds: [], selectedWorld: [], selectedPatches: [],
      undoDepth: past.length, redoDepth: future.length
    });
    historyApplying = false;
  },
  clearHistory: () => {
    past.length = 0;
    future.length = 0;
    historyLastLabel = "";
    set({ undoDepth: 0, redoDepth: 0 });
  }
}));

// Journal every document-slice swap (but never the undo/redo/load applications themselves).
useProject.subscribe((s, prev) => {
  if (historyApplying) return;
  if (historySuppressOnce) { historySuppressOnce = false; return; }
  const changed = s.mapDoc !== prev.mapDoc || s.siege !== prev.siege ||
    s.teamConfigs !== prev.teamConfigs || s.icarusScripts !== prev.icarusScripts ||
    s.gameFiles !== prev.gameFiles ||
    s.presets !== prev.presets || s.stamps !== prev.stamps || s.groups !== prev.groups || s.brushTint !== prev.brushTint ||
    s.brushSrc !== prev.brushSrc;
  if (!changed) return;
  const label = pendingHistoryLabel ?? `edit#${++historyEditSeq}`;
  const now = Date.now();
  if (pendingHistoryLabel === "edit-field" && historyLastLabel === "edit-field" && now - historyLastTime < COALESCE_MS) {
    historyLastTime = now; // typing burst: keep the pre-burst snapshot, extend the window
  } else {
    past.push({ label, snapshot: docSnapshot(prev) });
    if (past.length > MAX_HISTORY) past.shift();
    future.length = 0;
    historyLastLabel = label;
    historyLastTime = now;
  }
  useProject.setState({ undoDepth: past.length, redoDepth: future.length });
});
