// Fresh Three.js viewport: world + brush volumes + point entities.
// P1: fit-to-bbox interior camera, toolbar, status bar. No floating overlays.
// Tools: select (1), build block (2, floor or wall-face extrude), face paint (3),
// terraform sculpt (4). Left button belongs to the active tool; RIGHT-drag orbits,
// middle-drag pans, wheel zooms.
// Left button belongs to the active tool; RIGHT-drag orbits,
// middle-drag pans, wheel zooms.
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { ConvexGeometry } from "three/examples/jsm/geometries/ConvexGeometry.js";
import type { Brush, EntityInstance, Patch } from "../types/entities";
import { useProject, type BrushRef, type PatchRef } from "../store";
import { entityColor, getEntityDef } from "../lib/registry";
import { layerOf } from "../lib/layers";
import { createBoxBrush, facePolygon, findFacePlane, orientedPlanes } from "../lib/paint";
import { computeFit, interiorFrame, loadCamMode, panOffset, reportCameraPose, rtsFrame, saveCamMode, type CamMode } from "../lib/cameraRig";
import { getPlaytestRunStamp, PLAYTEST_DIR, playtestShotDue, recordPlaytestSample, recordPlaytestShot, type PlaytestFrame } from "../lib/playtest";
import { SCORE_GRID } from "../lib/overlayScore";
import { describeRenderer } from "../lib/glInfo";
import { cloudTransforms, ENV_COLORS, makeCloudTexture, makeGrassTexture, makeSkyDome } from "../lib/environment";
import { getRotateKey, useHotkeys } from "../lib/hotkeys";
import { MUSIC_NEXT_EVENT, MUSIC_TOGGLE_EVENT } from "../lib/audio";
import { strokeShouldDrop, strokeStepForSize } from "../lib/stroke";
import { planTerraformStroke, terraformEmptyReason, topCenter, TERRAFORM_DEFAULTS, type TerraformFalloff, type TerraformMode } from "../lib/terraform";
import { disposeObject } from "../lib/dispose";
import { LruCache } from "../lib/lru";
import { brushBBox, brushCentroid, entityAnchor, lockedResizeTotals, snapValue, unionBBox, type V3 as GizmoV3 } from "../lib/gizmo";
import { tessellatePatch } from "../lib/patchMesh";
import { patchCentroid } from "../lib/patch";
import { isNpcClassname } from "../lib/palette";
import { brickDef, brickIdFromRef, buildBrickBrushes, describeBrush, isBrickRef } from "../lib/bricks";
import { brushContactBox, dockToFace, dominantAxis, snapShift, unionContact, type ContactBox } from "../lib/contact";
import { cutRectFromDraft } from "../lib/clip";
import { glassDef, glassIdFromRef, isGlassRef, isGlassTexture, buildGlassBrush } from "../lib/glass";
import { buildIceBrush, iceDef, iceIdFromRef, isIceRef, isIceTexture } from "../lib/ice";
import { SELECTION_BLUE, SKETCH_BACKGROUND, SKETCH_INK, overlayFallbackColor, worldBaseColor, worldEdgeColor } from "../lib/viewTint";
import { isKitRef, kitDef, kitIdFromRef, uniqueStem } from "../lib/kits";
import { allChains, chainFrom, chainPoints, nearestSegment, traceChain } from "../lib/paths";
import { pointInBrush, pushOut, resolvePath, SimEngine, type SimSide } from "../lib/sim";
import { getThumbnailUrl } from "../lib/assets";
import { isModelRef, modelBasename, modelKeyFromRef, MODEL_DROP_CLASSNAME } from "../lib/modelPlace";
import { isStampRef, stampIdFromRef } from "../lib/stamps";
import { detectRooms, ROOM_COLORS, type DoorGap, type Room, type RoomScan } from "../lib/rooms";
import { waypointOrphans, WAYPOINT_FLAGS } from "../lib/waypoints";
import { parseBsp } from "../lib/bsp";

/** F2 BSP reference ghost: violet wireframe, depth-tested like model ghosts. */
const BSP_GHOST_COLOR = 0xa78bfa;

/** D2 waypoint marker colors: cyan default, orange orphan, blue selected. */
const WP_COLOR = 0x22d3ee;
const WP_ORPHAN_COLOR = 0xfb923c;
const WP_NODE_R = 10;
import { getModelView, modelCacheVersion, peekModelGeometry, peekModelView } from "../lib/models/cache";
import SimHud from "./SimHud";

/** Shared empty rooms array (stable identity so memo/effects don't churn). */
const EMPTY_ROOMS: Room[] = [];
const EMPTY_DOORS: DoorGap[] = [];
const EMPTY_WALLS: { minX: number; minY: number; maxX: number; maxY: number }[] = [];
const EMPTY_SCAN: RoomScan = { rooms: EMPTY_ROOMS, doors: EMPTY_DOORS, walls: EMPTY_WALLS, step: 16, eyeZ: 0, notes: [] };

function makeTag(text: string, sub: string, color: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 256; c.height = 80;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(4,7,12,0.8)";
  g.beginPath();
  if (typeof (g as unknown as { roundRect?: Function }).roundRect === "function") {
    (g as unknown as { roundRect: (x: number, y: number, w: number, h: number, r: number) => void }).roundRect(2, 2, 252, 76, 12);
  } else {
    g.rect(2, 2, 252, 76);
  }
  g.fill();
  g.strokeStyle = color; g.lineWidth = 4; g.stroke();
  g.fillStyle = "#fff"; g.font = "bold 30px system-ui, sans-serif"; g.textAlign = "center";
  g.fillText(text.slice(0, 18), 128, 40);
  g.fillStyle = color; g.font = "24px system-ui, sans-serif";
  g.fillText(sub.slice(0, 26), 128, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  (tex.userData as Record<string, unknown>).own = true;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(120, 37.5, 1);
  return sp;
}

function isNpcEntity(e: { classname: string }): boolean {
  return e.classname === "NPC_spawner" || e.classname.startsWith("NPC_");
}

function npcLabel(e: { classname: string; fields: Record<string, string> }): { name: string; sub: string } {
  const t = e.fields["npc_type"];
  const name = t && t.length ? t.replace(/^NPC_/, "") : e.classname.replace(/^NPC_/, "");
  const raw = (e.fields["sim_behavior"] || "guard").toLowerCase();
  return { name, sub: ["guard", "patrol", "wander"].includes(raw) ? raw : "guard" };
}

function npcColor(e: { fields: Record<string, string> }): string {
  const s = e.fields["sim_side"];
  if (s === "1") return "#ff6666";
  if (s === "2") return "#6699ff";
  return "#22d3ee";
}

interface NpcSim {
  id: string;
  home: [number, number, number];
  pos: [number, number, number];
  mode: "guard" | "patrol" | "wander";
  speed: number;
  radius: number;
  path: [number, number, number][];
  wp: number;
  waitUntil: number;
  tx: number; ty: number; tz: number;
  dead: boolean;
}

const PLAYER_RADIUS = 20;
const AVATAR_SPEED = 260;
const AVATAR_SPRINT = 560;

type V3 = [number, number, number];
const SNAP = 8;
const DEFAULT_PAINT_TEXTURE = "common/caulk";

function brushPoints(brush: Brush): V3[] {
  const planes = brush.planes.map((pl) => {
    const va = new THREE.Vector3(...pl.p1), vb = new THREE.Vector3(...pl.p2), vc = new THREE.Vector3(...pl.p3);
    const n = new THREE.Vector3().subVectors(vb, va).cross(new THREE.Vector3().subVectors(vc, va));
    if (n.lengthSq() < 1e-8) return null;
    n.normalize();
    return { n, d: n.dot(va) };
  }).filter(Boolean) as { n: THREE.Vector3; d: number }[];
  const pts: V3[] = [];
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++)
      for (let k = j + 1; k < planes.length; k++) {
        const m = new THREE.Matrix3().set(
          planes[i].n.x, planes[i].n.y, planes[i].n.z,
          planes[j].n.x, planes[j].n.y, planes[j].n.z,
          planes[k].n.x, planes[k].n.y, planes[k].n.z
        );
        if (Math.abs(m.determinant()) < 1e-6) continue;
        const p = new THREE.Vector3(planes[i].d, planes[j].d, planes[k].d).applyMatrix3(m.invert());
        pts.push([p.x, p.y, p.z]);
      }
  if (!pts.length) return [];
  const c = pts.reduce((acc, p) => [acc[0] + p[0] / pts.length, acc[1] + p[1] / pts.length, acc[2] + p[2] / pts.length], [0, 0, 0] as V3);
  for (const pl of planes) {
    if (pl.n.x * c[0] + pl.n.y * c[1] + pl.n.z * c[2] - pl.d > 0) { pl.n.negate(); pl.d = -pl.d; }
  }
  const EPS = 0.5;
  return pts.filter((p) => planes.every((pl) => pl.n.x * p[0] + pl.n.y * p[1] + pl.n.z * p[2] - pl.d <= EPS));
}

function brushMesh(brush: Brush, color: number, opacity: number): THREE.Object3D | null {
  const pts = brushPoints(brush);
  if (pts.length < 4) return null;
  const geo = new ConvexGeometry(pts.map((p) => new THREE.Vector3(...p)) as any);
  const mat = new THREE.MeshLambertMaterial({ color, transparent: opacity < 1, opacity });
  return new THREE.Mesh(geo, mat);
}

/** 2D plan inset: square top-down minimap, CSS px (GL scissor math matches). */
const PLAN_PX = 240;
const PLAN_MARGIN = 8;
const PLAN_BOTTOM = 44;

/** Inset rect in CSS px, bottom-right anchored (mirrors the GL scissor). Pure for tests. */
export function planInsetRect(viewW: number, viewH: number, size = PLAN_PX): { x: number; y: number; w: number; h: number } {
  void viewH;
  return { x: Math.max(0, Math.round(viewW - size - PLAN_MARGIN)), y: PLAN_BOTTOM, w: size, h: size };
}

/** Box-projected UVs so a single preview texture reads at ~1:128 world scale. */
function applyBoxUVs(geo: THREE.BufferGeometry, scale = 1 / 128) {
  geo.computeVertexNormals();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    n.fromBufferAttribute(nor, i);
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    let u = 0, w = 0;
    if (ax >= ay && ax >= az) { u = v.y; w = v.z; }
    else if (ay >= ax && ay >= az) { u = v.x; w = v.z; }
    else { u = v.x; w = v.y; }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = w * scale;
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

const texLoader = new THREE.TextureLoader();
// Scene-view texture cache: bounded — every entry holds a GPU upload, so an
// unbounded cache leaks VRAM on strict drivers until they reset.
const texCache = new LruCache<THREE.Texture>(48, (tex) => { try { tex.dispose(); } catch { /* ignore */ } });

interface Draft {
  start: V3;
  current: V3;
  /** Build plane: xy = floor/ceiling slab, xz = wall facing ±y, yz = wall facing ±x. */
  plane: "xy" | "xz" | "yz";
  /** Fixed coordinate of the build plane (snapped hit or gridZ). */
  fixed: number;
  /** Cut mode: when set, this drag carves cutTarget instead of building. */
  cutTarget?: BrushRef;
}
interface HoverFace { ref: BrushRef; plane: number }
interface DropHit { point: V3; normal: V3 | null; fromFace: boolean }

/**
 * Highlight registry: every selection-tinted fill mesh, rebuilt with the
 * scene. The lightweight highlight effect recolors these in place so plain
 * clicks and tint picks never trigger a full scene rebuild.
 */
interface HlRec {
  fill: THREE.Mesh;
  wire: THREE.Mesh | null;
  brushRef: BrushRef | null;
  entityId: string | null;
  npcId: string | null;
  /** World brushes pass their edge color source; entity brushes keep black wires. */
  edged: boolean;
  /** Patches only: selection identity + control overlay group. */
  patchRef?: PatchRef | null;
  ctrl?: THREE.Object3D | null;
}

/** Right-click context menu (mouse-first discovery). Built at open time from the hit. */
export interface CtxItem {
  label: string;
  disabled?: boolean;
  danger?: boolean;
  action?: () => void;
}
export interface CtxMenu {
  x: number;
  y: number;
  title: string;
  items: CtxItem[];
}

function getBrush(mapDoc: { worldBrushes: Brush[]; entities: { id: string; brushes?: Brush[] }[] }, ref: BrushRef): Brush | null {
  if (ref.kind === "world") return mapDoc.worldBrushes[ref.index] ?? null;
  const e = mapDoc.entities.find((x) => x.id === ref.entityId);
  return e?.brushes?.[ref.index] ?? null;
}

/**
 * E4 screenshot capture: the viewport canvas downsampled to the C3 working
 * grid + a full PNG for the run folder. Null when unreadable (caller backs
 * the cadence off and tries again next window).
 */
function capturePlaytestFrame(canvas: HTMLCanvasElement | null): PlaytestFrame | null {
  if (!canvas || !canvas.width || !canvas.height) return null;
  try {
    const c = document.createElement("canvas");
    c.width = SCORE_GRID;
    c.height = SCORE_GRID;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, 0, 0, SCORE_GRID, SCORE_GRID);
    const data = ctx.getImageData(0, 0, SCORE_GRID, SCORE_GRID).data;
    const gray = new Float64Array(SCORE_GRID * SCORE_GRID);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
    }
    const bin = atob((canvas.toDataURL("image/png").split(",")[1] ?? ""));
    const png = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) png[i] = bin.charCodeAt(i);
    return { gray, png };
  } catch {
    return null;
  }
}

export default function Viewport() {
  const mount = useRef<HTMLDivElement>(null);
  const mapDoc = useProject((s) => s.mapDoc);
  const selectedId = useProject((s) => s.selectedId);
  const selectedIds = useProject((s) => s.selectedIds);
  const paintTexture = useProject((s) => s.paintTexture);
  const setPaintTexture = useProject((s) => s.setPaintTexture);
  const tool = useProject((s) => s.tool);
  const setTool = useProject((s) => s.setTool);
  const setWaypointFlags = useProject((s) => s.setWaypointFlags);
  const setWaypointWeight = useProject((s) => s.setWaypointWeight);
  const deleteWaypoint = useProject((s) => s.deleteWaypoint);
  const moveWaypoint = useProject((s) => s.moveWaypoint);
  const boxMode = useProject((s) => s.boxMode);
  const setBoxMode = useProject((s) => s.setBoxMode);
  const cutMode = useProject((s) => s.cutMode);
  const setCutMode = useProject((s) => s.setCutMode);
  const assetRoots = useProject((s) => s.assetRoots);
  const layers = useProject((s) => s.layers);
  const setLayer = useProject((s) => s.setLayer);
  const xray = useProject((s) => s.xray);
  const tintInTextured = useProject((s) => s.tintInTextured);
  const setTintInTextured = useProject((s) => s.setTintInTextured);
  const sketch = useProject((s) => s.sketch);
  const setSketch = useProject((s) => s.setSketch);
  const planInset = useProject((s) => s.planInset);
  const planHalf = useProject((s) => s.planHalf);
  const setPlanHalf = useProject((s) => s.setPlanHalf);
  const setPlanInset = useProject((s) => s.setPlanInset);
  const planInsetRef = useRef(planInset); planInsetRef.current = planInset;
  const planHalfRef = useRef(planHalf); planHalfRef.current = planHalf;
  const cameraJump = useProject((s) => s.cameraJump);
  const playing = useProject((s) => s.sim.playing);
  const simRunId = useProject((s) => s.sim.runId);
  const playingRef = useRef(playing); playingRef.current = playing;
  const paused = useProject((s) => s.sim.paused);
  const pausedRef = useRef(paused); pausedRef.current = paused;
  const [showTextures, setShowTextures] = useState(true);
  const [viewSeq, setViewSeq] = useState(0); // bump to re-fit camera
  // Camera stability: the scene rebuilds on EVERY doc edit (drops, moves,
  // undos), but the camera must NOT refit then — same pixel must retrace the
  // same ray so click-select works after a drop. Refit only on mount, Reset
  // view (viewSeq), camera-mode toggle, or a new/opened map (mapName).
  // lastViewRef carries the live camera across rebuilds: the effect cleanup
  // nulls camRef BEFORE the next setup runs, so setup cannot read it back.
  const fitSigRef = useRef<string | null>(null);
  const lastViewRef = useRef<{ pos: [number, number, number]; tgt: [number, number, number] } | null>(null);
  // RTS top-down is the default framing; interior three-quarter stays one click away.
  // View preference (localStorage), not project state — same framing every map you open.
  const [camMode, setCamModeState] = useState<CamMode>(() => loadCamMode());
  const setCamMode = (m: CamMode) => { saveCamMode(m); setCamModeState(m); };
  const [snap, setSnap] = useState(true);
  const [gridZ, setGridZ] = useState(0);
  const [boxH, setBoxH] = useState(16); // slab default: floors are the most-placed thing
  const [draft, setDraft] = useState<Draft | null>(null);
  // Terraform sculpt settings: stepped-terrace landscaping on ground-slab tops.
  const [terraMode, setTerraMode] = useState<TerraformMode>("raise");
  const [terraStrength, setTerraStrength] = useState<number>(TERRAFORM_DEFAULTS.strength);
  const [terraRadius, setTerraRadius] = useState<number>(TERRAFORM_DEFAULTS.radius);
  const [terraFalloff, setTerraFalloff] = useState<TerraformFalloff>("smooth");
  const [terraMaxSlab, setTerraMaxSlab] = useState<number>(TERRAFORM_DEFAULTS.maxSlab);
  // Tall solids (toolbar toggle, default off): sculpt the solid under the
  // cursor even above Max slab H. Radius still scopes the stamp; thickness +
  // volume + overlap guards still apply.
  const [terraTall, setTerraTall] = useState(false);
  const [terraTile, setTerraTile] = useState<number>(TERRAFORM_DEFAULTS.tile);
  const [terraPatchW, setTerraPatchW] = useState<number>(4);
  const [terraPatchH, setTerraPatchH] = useState<number>(4);
  const [hoverFace, setHoverFace] = useState<HoverFace | null>(null);
  // Live gizmo drag offset (snapped) — status-bar readout only, committed on release.
  const [dragDelta, setDragDelta] = useState<GizmoV3 | null>(null);
  // Toolbox placement: ghost marker follows the cursor while armed.
  const placeArmed = useProject((s) => s.placeArmed);
  const copyGhost = useProject((s) => s.copyGhost);
  const allowOverlap = useProject((s) => s.allowOverlap);
  const faceSnap = useProject((s) => s.faceSnap);
  const brushSrc = useProject((s) => s.brushSrc);
  // Drop yaw (12 stops of 30°): hold R + wheel while placing/copying.
  const [dropYaw, setDropYaw] = useState(0);
  const dropYawRef = useRef(dropYaw); dropYawRef.current = dropYaw;
  const rotateHeldRef = useRef(false);
  // Fresh arm = fresh yaw (brick/glass defs may carry their own default, e.g. diamond lanterns).
  useEffect(() => {
    if (placeArmed?.startsWith("brick:")) {
      try { setDropYaw(brickDef(brickIdFromRef(placeArmed) ?? "")?.defaultYaw ?? 0); }
      catch { setDropYaw(0); }
    } else setDropYaw(0);
  }, [placeArmed, copyGhost]);
  const npcDraft = useProject((s) => s.npcDraft);
  const [dropPoint, setDropPoint] = useState<V3 | null>(null);
  const [dropHit, setDropHit] = useState<DropHit | null>(null);
  // B2 rooms: detected only while sketch mode is on (pure detectRooms call,
  // memoized on the doc). Fills render below; the Layers tab lists them.
  // B3: doors ride the same scan; the active room gets a bbox outline.
  const scan = useMemo(() => sketch ? detectRooms(mapDoc) : EMPTY_SCAN, [mapDoc, sketch]);
  const rooms = scan.rooms;
  const roomsRef = useRef<Room[]>([]);
  roomsRef.current = rooms;
  const doorsRef = useRef<DoorGap[]>([]);
  doorsRef.current = scan.doors;
  const activeRoomId = useProject((s) => s.activeRoomId);
  const outlineRef = useRef<THREE.LineSegments | null>(null);
  // D2 waypoint tool: drop/link mode + forceJump toggle live here (overlay row).
  const [wpMode, setWpMode] = useState<"drop" | "link">("drop");
  const wpModeRef = useRef<"drop" | "link">("drop");
  wpModeRef.current = wpMode;
  const [wpForceJump, setWpForceJump] = useState(false);
  const wpForceJumpRef = useRef(false);
  wpForceJumpRef.current = wpForceJump;
  const selectedWaypoints = useProject((s) => s.selectedWaypoints);
  const wpSelKey = [...selectedWaypoints].sort().join(",");
  const wpMeshes = useRef(new Map<string, THREE.Mesh>());
  const wpDragRef = useRef<{ id: string; moved: boolean; mesh: THREE.Mesh; z: number } | null>(null);
  // Overlay readouts (counts + single selection), derived per render.
  const wpNodes = mapDoc.waypoints.nodes;
  const wpCount = wpNodes.length;
  const wpOrphans = useMemo(() => waypointOrphans(wpNodes), [mapDoc]).size;
  const wpSel = selectedWaypoints.length === 1 ? wpNodes.find((n) => n.id === selectedWaypoints[0]) ?? null : null;
  const wpSelCount = selectedWaypoints.length;
  // Imported-model meshes resolve async (parse on demand, cached by key);
  // each resolution bumps the tick so scene + ghost rebuild with real geometry.
  const [modelTick, setModelTick] = useState(0);
  const modelKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const e of mapDoc.entities) {
      const m = e.fields["model"];
      if (typeof m === "string" && m.trim()) keys.add(m.trim());
    }
    const armed = modelKeyFromRef(placeArmed);
    if (armed) keys.add(armed);
    return [...keys];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapDoc, placeArmed]);
  useEffect(() => {
    let live = true;
    const pending = modelKeys.filter((k) => !peekModelView(k));
    if (!pending.length) return;
    Promise.all(pending.map((k) => getModelView(k).catch(() => undefined))).then(() => {
      if (live) setModelTick(modelCacheVersion());
    });
    return () => { live = false; };
  }, [modelKeys]);
  // Right-click context menu + sim_radius ring resize state.
  const [ctxMenu, setCtxMenu] = useState<CtxMenu | null>(null);
  const ctxMenuRef = useRef<CtxMenu | null>(null);
  const [ringDrag, setRingDrag] = useState<{ id: string; radius: number } | null>(null);
  const ringDragRef = useRef<{ id: string; radius: number } | null>(null);

  // Refs mirrored for use inside the scene effect (never in its dep list).
  const toolRef = useRef(tool); toolRef.current = tool;
  const paintRef = useRef<string | null>(null); paintRef.current = paintTexture;
  const snapRef = useRef(snap); snapRef.current = snap;
  const gridZRef = useRef(gridZ); gridZRef.current = gridZ;
  const boxHRef = useRef(boxH); boxHRef.current = boxH;
  const terraModeRef = useRef(terraMode); terraModeRef.current = terraMode;
  const terraStrengthRef = useRef(terraStrength); terraStrengthRef.current = terraStrength;
  const terraRadiusRef = useRef(terraRadius); terraRadiusRef.current = terraRadius;
  const terraFalloffRef = useRef(terraFalloff); terraFalloffRef.current = terraFalloff;
  const terraMaxSlabRef = useRef(terraMaxSlab); terraMaxSlabRef.current = terraMaxSlab;
  const terraTallRef = useRef(terraTall); terraTallRef.current = terraTall;
  // Last silent-terraform toast (ms): empty stamps explain themselves, at most
  // one hint per 2.5s so drag sweeps don't spam the console.
  const terraNoOpAt = useRef(0);
  // Terraform stroke state: last stamped point (24u step gate), flatten target
  // captured at stroke start, and the latest hover point for the patch builder.
  const terraLastRef = useRef<GizmoV3 | null>(null);
  const terraTargetRef = useRef<number | null>(null);
  const terraHoverRef = useRef<GizmoV3 | null>(null);
  const boxModeRef = useRef(boxMode); boxModeRef.current = boxMode;
  const cutModeRef = useRef(cutMode); cutModeRef.current = cutMode;
  const draftRef = useRef<Draft | null>(null);
  const hoverRef = useRef<HoverFace | null>(null);
  const downPosRef = useRef<{ x: number; y: number } | null>(null);
  const camRef = useRef<{ camera: THREE.PerspectiveCamera; controls: OrbitControls } | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const ghostRef = useRef<THREE.Mesh | null>(null);
  const hiRef = useRef<THREE.Mesh | null>(null);
  const npcMeshes = useRef(new Map<string, THREE.Object3D>());
  // Highlight registry (rebuilt with the scene; the highlight effect recolors it).
  const hlRef = useRef<HlRec[]>([]);
  // True while the move gizmo is being dragged — click-to-select is suppressed.
  const gizmoDragRef = useRef(false);
  // Sim-radius ring meshes by NPC id (overlay effect owns them; pointerdown hit-tests).
  const ringMeshes = useRef(new Map<string, THREE.Mesh>());
  // Corner resize handles (Move tool): 8 bbox-corner spheres; drag resizes the selection.
  const cornerMeshes = useRef(new Map<number, THREE.Mesh>());
  /** Control-vertex drag handles (selected patches only), rebuilt with the scene. */
  const ctrlHandles = useRef<THREE.Mesh[]>([]);
  const [cornerDrag, setCornerDrag] = useState<{ corner: number; totals: V3; locked: 0 | 1 | 2 | null } | null>(null);
  const cornerDragRef = useRef<{ corner: number; start: V3; totals: V3; locked: 0 | 1 | 2 | null } | null>(null);
  /** Patch control-vertex drag: ray/plane → snapped delta, committed once on pointerup. */
  const ctrlDragRef = useRef<{
    patchRef: import("../store").PatchRef; vert: number; start: V3;
    delta: V3; joint: boolean; planeNormal: V3;
  } | null>(null);
  // Face resize handles (Move tool): 6 bbox-face diamonds; drag moves ONE face.
  const faceMeshes = useRef(new Map<number, THREE.Mesh>());
  const [faceDrag, setFaceDrag] = useState<{ face: number; totals: V3 } | null>(null);
  const faceDragRef = useRef<{ face: number; start: V3; totals: V3 } | null>(null);
  const pathGroupRef = useRef<THREE.Group | null>(null);
  const ringGroupRef = useRef<THREE.Group | null>(null);
  const cornerGroupRef = useRef<THREE.Group | null>(null);
  // Placement ghost marker (separate overlay effect owns its lifecycle).
  const dropGhostRef = useRef<THREE.Group | null>(null);
  // F2 BSP reference ghost (own effect below; never enters pickables).
  const bspGhostRef = useRef<THREE.Group | null>(null);
  const bspRef = useProject((s) => s.bspRef);
  const dropPointRef = useRef<GizmoV3 | null>(null);
  const dropHitRef = useRef<DropHit | null>(null);
  // Drag-to-drop stroke: while the button is held in Place/Copy, every step
  // drops another copy. The suppress flag eats the trailing click's drop.
  const strokeLastRef = useRef<GizmoV3 | null>(null);
  const strokeSuppressClickRef = useRef(false);
  // Throttle for the grid-fallback toast: at most one nudge per 15s.
  const lastVoidToastRef = useRef(0);
  // Stable keys so the scene effect re-runs on membership change, not array identity.
  const selectedIdsKey = [...selectedIds].sort().join(",");
  const selectedSetRef = useRef<Set<string>>(new Set());
  selectedSetRef.current = new Set(selectedIds);
  const selectedWorld = useProject((s) => s.selectedWorld);
  const selectedWorldKey = [...selectedWorld].sort((a, b) => a - b).join(",");
  const selectedWorldRef = useRef<number[]>([]);
  selectedWorldRef.current = [...selectedWorld];
  const selectedPatches = useProject((s) => s.selectedPatches);
  const selectedPatchesKey = [...selectedPatches].sort((a, b) => a - b).join(",");
  const selectedPatchesRef = useRef<number[]>([]);
  selectedPatchesRef.current = [...selectedPatches];
  // Editor-only view tint (parallel to worldBrushes; null = default green).
  const brushTint = useProject((s) => s.brushTint);
  const brushTintKey = brushTint.map((t) => t ?? "").join("|");
  const brushTintRef = useRef<(string | null)[]>([]);
  brushTintRef.current = brushTint;
  // live sim state (owned by the play-mode effect below)
  const simRef = useRef<{
    engine: SimEngine;
    avatar: [number, number, number];
    keys: Set<string>;
    npcs: Map<string, NpcSim>;
    inside: Set<string>;
    holdT: Map<string, number>;
    holdFired: Set<string>;
    timerNext: Map<string, number>;
    added: number;
    lastSec: number;
    over: boolean;
    avatarMesh: THREE.Object3D | null;
    downAt: { x: number; y: number } | null;
  } | null>(null);
  const assetVersion = useProject((s) => s.assetVersion);
  // Living-environment backdrop (grass + sky + clouds). Editor-only, default ON.
  const showEnv = useProject((s) => s.showEnv);

  // Renderer + GL context live across content rebuilds: selection/paint/tint
  // must never recreate the context (recreation storms crash strict drivers).
  // Disposed only on unmount (separate effect below).
  useEffect(() => {
    return () => {
      try { rendererRef.current?.dispose(); } catch { /* ignore */ }
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    const el = mount.current!;
    let renderer = rendererRef.current;
    if (!renderer) {
      // preserveDrawingBuffer: the side-by-side heatmap reads viewport pixels
      // on demand (C4). Minor perf cost, big capture reliability win.
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      try {
        const glCtx = renderer.getContext();
        if (glCtx) useProject.getState().setRendererInfo(describeRenderer(glCtx));
      } catch {
        /* diagnostic must never break the viewport */
      }
      el.appendChild(renderer.domElement);
      rendererRef.current = renderer;
    }
    const scene = new THREE.Scene();
    // B1 sketch: paper backdrop for the architect diagram (env hides with it).
    scene.background = new THREE.Color(sketch ? SKETCH_BACKGROUND : showEnv ? ENV_COLORS.horizon : 0x0b0e13);
    sceneRef.current = scene;
    const camera = new THREE.PerspectiveCamera(55, 1, 1, 40000);
    camera.up.set(0, 0, 1); // Z-up world: correct orbiting + meaningful polar limits
    // Plan-inset camera: top-down ortho, screen X = world X, screen Y = world Y.
    const topCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 10000);
    // Framing preset per camera mode (RTS top-down default, interior on toggle).
    const fit = computeFit(mapDoc);
    const frame = camMode === "rts" ? rtsFrame(fit) : interiorFrame(fit);
    const controls = new OrbitControls(camera, renderer.domElement);
    // Left button belongs to the active tool; orbit with right-drag, pan with middle.
    (controls.mouseButtons as unknown as { LEFT: number }).LEFT = -1;
    controls.mouseButtons.MIDDLE = THREE.MOUSE.PAN;
    controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    // Free orbit in every mode — the mapper can swing underneath to inspect floors.
    controls.maxPolarAngle = Math.PI;
    // The scene rebuilds on every doc edit, but the camera only refits on
    // mount / Reset view / mode toggle / new-or-opened map. Otherwise the same
    // pixel must retrace the same ray (click-select after a drop depends on it).
    const fitSig = `${viewSeq}|${camMode}|${mapDoc.mapName}`;
    if (fitSigRef.current !== fitSig) {
      fitSigRef.current = fitSig;
      camera.position.set(...frame.pos);
      controls.target.set(...frame.target);
    } else if (lastViewRef.current) {
      camera.position.set(...lastViewRef.current.pos);
      controls.target.set(...lastViewRef.current.tgt);
    }
    camRef.current = { camera, controls };
    scene.add(new THREE.AmbientLight(0xffffff, showEnv ? 1.0 : 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, showEnv ? 1.5 : 1.2);
    sun.position.set(fit.center[0] + 400, fit.center[1] - 600, fit.center[2] + 900);
    scene.add(sun);
    // Sketch hides the living backdrop: the diagram sits on paper + grid.
    if (showEnv && !sketch) {
      // Hemisphere fill: blue sky bounce above, green ground bounce below.
      scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x3d5a2e, 0.5));
      scene.fog = new THREE.Fog(ENV_COLORS.horizon, fit.dist * 1.5, fit.dist * 4);
      // Grass ground plane (z=-0.5: under floor slabs, above nothing).
      const gspan = Math.max(fit.dist * 1.6, 1024);
      const grassTex = makeGrassTexture();
      grassTex.repeat.set(gspan / 128, gspan / 128);
      const grass = new THREE.Mesh(
        new THREE.PlaneGeometry(gspan, gspan),
        new THREE.MeshLambertMaterial({ map: grassTex })
      );
      // PlaneGeometry spans X×Y facing +Z — already the ground plane in our Z-up world.
      grass.position.set(fit.center[0], fit.center[1], -0.5);
      scene.add(grass);
      // Sky dome + billboard clouds.
      scene.add(makeSkyDome(fit.dist * 2.5, fit.center));
      const cloudTex = makeCloudTexture();
      for (const c of cloudTransforms(fit.dist, fit.center)) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.85, fog: false, depthWrite: false }));
        sp.position.set(...c.pos);
        sp.scale.set(c.scale, c.scale * 0.45, 1);
        scene.add(sp);
      }
    }
    if (layers.grid.visible) {
      const span = Math.max(fit.dist * 1.6, 1024);
      const grid = new THREE.GridHelper(span, Math.max(16, Math.round(span / 64)), 0x334155, 0x1e293b);
      grid.rotation.x = Math.PI / 2;
      grid.position.set(fit.center[0], fit.center[1], 0);
      scene.add(grid);
    }

    const pickables: THREE.Object3D[] = [];
    const textured: THREE.Mesh[] = [];
    const hl: HlRec[] = [];
    ctrlHandles.current = [];
    const group = new THREE.Group();
    scene.add(group);

    const addBrush = (b: Brush, tint: number, opacity: number, opts: { selected: boolean; brushRef?: BrushRef; entityId?: string; edge?: number }) => {
      const m = brushMesh(b, opts.selected ? SELECTION_BLUE : tint, opacity);
      if (!m) return;
      const mesh = m as THREE.Mesh;
      if (opts.brushRef) {
        mesh.userData.brushRef = opts.brushRef;
        if (opts.entityId) mesh.userData.entityId = opts.entityId;
        pickables.push(mesh);
      }
      // Per-face textured overlays: one polygon mesh per plane, each carrying
      // that plane's own texture. The base convex mesh stays pickable (single
      // raycast target); overlays are visual only and never enter pickables.
      // This is what makes single-face paint visible: painting the top of a
      // floor slab changes only that polygon's thumbnail, not the whole brush.
      // B1 sketch: no textured overlays — paper fills + ink edges only.
      if (showTextures && !sketch) {
        try {
          const oriented = orientedPlanes(b);
          b.planes.forEach((pl, pi) => {
            if (!pl.texture || pl.texture === "system/trigger") return;
            const poly = facePolygon(b, pi);
            if (!poly || poly.length < 3) return;
            const n = oriented[pi]?.n;
            const eps = 0.3;
            const off = n ? [poly[0][0] + 0, poly[0][1] + 0, poly[0][2] + 0] : null;
            void off;
            const tris: number[] = [];
            const ox = n ? n[0] * eps : 0, oy = n ? n[1] * eps : 0, oz = n ? n[2] * eps : 0;
            for (let k = 1; k < poly.length - 1; k++) {
              tris.push(
                poly[0][0] + ox, poly[0][1] + oy, poly[0][2] + oz,
                poly[k][0] + ox, poly[k][1] + oy, poly[k][2] + oz,
                poly[k + 1][0] + ox, poly[k + 1][1] + oy, poly[k + 1][2] + oz
              );
            }
            const geo = new THREE.BufferGeometry();
            geo.setAttribute("position", new THREE.Float32BufferAttribute(tris, 3));
            geo.computeVertexNormals();
            applyBoxUVs(geo);
            const glassy = isGlassTexture(pl.texture);
            // Ice is the slippery surface property: pale-blue faces flag it
            // with no asset thumbnail needed (pixels are generated at pack).
            const icy = isIceTexture(pl.texture);
            // Unloaded faces read as the brush base (clay/selected), never
            // white: slow or unresolvable thumbnails blend into the brush.
            const faceBase = overlayFallbackColor({ selected: opts.selected, tint, glassy, icy });
            const face = new THREE.Mesh(
              geo,
              new THREE.MeshLambertMaterial({
                color: faceBase,
                transparent: glassy || opacity < 1,
                opacity: glassy ? Math.min(opacity, 0.45) : opacity,
                polygonOffset: true,
                polygonOffsetFactor: -1,
                polygonOffsetUnits: -2,
                ...(glassy ? { depthWrite: false } : {})
              })
            );
            face.userData.texKey = pl.texture;
            // Keep selection readable through texture: selected brushes get a
            // blue wire edge (drawn below), faces stay true-texture.
            textured.push(face);
            group.add(face);
          });
        } catch {
          /* degenerate brush — base mesh still shows */
        }
      }
      group.add(mesh);
      // Flat mode: black definition edges. Textured mode: the edge follows the
      // tint toggle (tint edges only when tint-in-textured is ON, else black).
      // Sketch mode: ink edges on paper, always.
      const edgeColor = sketch ? SKETCH_INK : showTextures && opts.edge !== undefined ? opts.edge : 0x000000;
      const wire = brushMesh(b, edgeColor, 1);
      let wireMesh: THREE.Mesh | null = null;
      if (wire) {
        wireMesh = wire as THREE.Mesh;
        wireMesh.material = new THREE.MeshBasicMaterial({ color: edgeColor, wireframe: true, transparent: true, opacity: 0.25 });
        group.add(wireMesh);
      }
      hl.push({ fill: mesh, wire: wireMesh, brushRef: opts.brushRef ?? null, entityId: opts.entityId ?? null, npcId: null, edged: opts.edge !== undefined });
    };

    // Patches: tessellated preview mesh (double-sided) + control overlay
    // shown on selection (always for degenerate grids with no mesh).
    // In-game density is NOT the shader's q3map_tessSize (no patch effect):
    // runtime r_subdivisions (default 4) or compile-time patchSubdivisions
    // for -patchmeta. Preview tracks the true curve within ~0.18u; the
    // engine-side chord ghost at default cvars can reach ~2.3u.
    const addPatch = (patch: Patch, opts: { selected: boolean; patchRef?: PatchRef; entityId?: string; tint: number }) => {
      const tess = tessellatePatch(patch);
      const ctrl = new THREE.Group();
      const lp: number[] = [];
      const pp: number[] = [];
      const at = (r: number, c: number) => patch.verts[r * patch.height + c]!.xyz;
      for (let r = 0; r < patch.width; r++) {
        for (let c = 0; c + 1 < patch.height; c++) lp.push(...at(r, c), ...at(r, c + 1));
      }
      for (let c = 0; c < patch.height; c++) {
        for (let r = 0; r + 1 < patch.width; r++) lp.push(...at(r, c), ...at(r + 1, c));
      }
      for (const v of patch.verts) pp.push(...v.xyz);
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
      ctrl.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x111827 })));
      const ptGeo = new THREE.BufferGeometry();
      ptGeo.setAttribute("position", new THREE.Float32BufferAttribute(pp, 3));
      ctrl.add(new THREE.Points(ptGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 5, sizeAttenuation: false })));
      ctrl.visible = opts.selected || !tess;
      ctrl.userData.always = !tess;
      group.add(ctrl);
      if (opts.selected && opts.patchRef) {
        // Draggable control-point handles (Move tool): one small sphere per
        // control vert, raycast-only (never pickables — no click-select).
        patch.verts.forEach((v, vi) => {
          const dot = new THREE.Mesh(
            new THREE.SphereGeometry(3, 8, 6),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          );
          dot.position.set(v.xyz[0], v.xyz[1], v.xyz[2]);
          dot.userData.ctrlPatchRef = opts.patchRef;
          dot.userData.ctrlVert = vi;
          ctrlHandles.current.push(dot);
          group.add(dot);
        });
      }

      let fill: THREE.Mesh;
      if (tess) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(tess.positions, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(tess.uvs, 2));
        geo.setIndex(new THREE.BufferAttribute(tess.indices, 1));
        geo.computeVertexNormals();
        fill = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: opts.selected ? SELECTION_BLUE : opts.tint, side: THREE.DoubleSide }));
        if (opts.patchRef) {
          fill.userData.patchRef = opts.patchRef;
          if (opts.entityId) fill.userData.entityId = opts.entityId;
          pickables.push(fill);
        }
        if (showTextures && !sketch) {
          fill.userData.texKey = patch.shader;
          textured.push(fill);
        }
        group.add(fill);
      } else {
        fill = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshLambertMaterial({ color: opts.tint, side: THREE.DoubleSide }));
      }
      hl.push({ fill, wire: null, brushRef: null, entityId: opts.entityId ?? null, npcId: null, edged: false, patchRef: opts.patchRef ?? null, ctrl });
    };

    const tintOf = (i: number): number =>
      worldBaseColor({
        showTextures,
        tintInTextured,
        tint: brushTintRef.current[i],
        sketch,
      });

    const edgeOf = (i: number): number =>
      worldEdgeColor({
        showTextures,
        tintInTextured,
        tint: brushTintRef.current[i],
        selected: selectedWorldRef.current.includes(i),
        sketch,
      });

    if (layers.world.visible) {
      const locked = layers.world.locked;
      // X-ray: world shells go translucent so point entities read through.
      const worldOpacity = xray ? 0.12 : 1;
      mapDoc.worldBrushes.forEach((b, i) => addBrush(b, tintOf(i), worldOpacity, {
        selected: selectedWorldRef.current.includes(i),
        brushRef: locked ? undefined : { kind: "world", index: i },
        edge: selectedWorldRef.current.includes(i) ? SELECTION_BLUE : edgeOf(i)
      }));
      (mapDoc.worldPatches ?? []).forEach((p, i) => addPatch(p, {
        selected: selectedPatchesRef.current.includes(i),
        patchRef: locked ? undefined : { kind: "worldPatch", index: i },
        tint: 0x8f8574,
      }));
    }
    npcMeshes.current.clear();
    for (const e of mapDoc.entities) {
      const layer = layerOf(e.classname);
      if (!layers[layer].visible) continue;
      const locked = layers[layer].locked;
      const def = getEntityDef(e.classname);
      const [r, g, bl] = entityColor(e.classname, e.fields["side"]);
      const color = new THREE.Color(r, g, bl).getHex();
      if (e.patches?.length) {
        const selE = selectedSetRef.current.has(e.id);
        e.patches.forEach((p, pi) => addPatch(p, {
          selected: selE,
          patchRef: locked ? undefined : { kind: "entityPatch", index: pi, entityId: e.id },
          entityId: locked ? undefined : e.id,
          tint: color,
        }));
      }
      if (e.brushes?.length) {
        const isTrig = e.brushes.some((x) => x.planes.some((p) => p.texture === "system/trigger"));
        const isGlass = e.classname === "func_glass" || e.brushes.some((x) => x.planes.some((p) => isGlassTexture(p.texture)));
        const sel = selectedSetRef.current.has(e.id);
        e.brushes.forEach((b, bi) => addBrush(b, isTrig ? 0x22c55e : color, isTrig ? 0.35 : isGlass ? 0.55 : 0.85, {
          selected: sel,
          brushRef: locked ? undefined : { kind: "entity", index: bi, entityId: e.id },
          entityId: locked ? undefined : e.id
        }));
      } else if (e.origin && !e.patches?.length) {
        const modelKey = typeof e.fields["model"] === "string" ? e.fields["model"].trim() : "";
        const modelGeo = modelKey ? peekModelGeometry(modelKey) : undefined;
        const modelView = modelKey && !modelGeo ? peekModelView(modelKey) : undefined;
        if (modelGeo) {
          // Session-imported model: real mesh at the entity origin (shared
          // cached geometry — disposal skips it via userData.shared).
          const mesh = new THREE.Mesh(
            modelGeo,
            new THREE.MeshLambertMaterial({ color, emissive: selectedSetRef.current.has(e.id) ? 0x1e40af : 0x000000 })
          );
          mesh.position.set(e.origin[0], e.origin[1], e.origin[2]);
          if (!locked) {
            mesh.userData.entityId = e.id;
            pickables.push(mesh);
          }
          hl.push({ fill: mesh, wire: null, brushRef: null, entityId: e.id, npcId: null, edged: false });
          const triCount = modelGeo.index ? modelGeo.index.count / 3 : modelGeo.attributes.position.count / 3;
          const tag = makeTag(modelBasename(modelKey), `${Math.round(triCount)} tris · mesh`, `#${new THREE.Color(color).getHexString()}`);
          tag.position.set(0, 0, 44);
          tag.userData.entityId = e.id;
          mesh.add(tag);
          group.add(mesh);
          continue;
        }
        const size: V3 = def?.bbox
          ? [def.bbox[1][0] - def.bbox[0][0], def.bbox[1][1] - def.bbox[0][1], def.bbox[1][2] - def.bbox[0][2]]
          : [16, 16, 16];
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(size[0], 8), Math.max(size[1], 8), Math.max(size[2], 8)),
          new THREE.MeshLambertMaterial({ color, emissive: selectedSetRef.current.has(e.id) ? 0x1e40af : 0x000000 })
        );
        mesh.position.set(e.origin[0], e.origin[1], e.origin[2] + 8);
        if (!locked) {
          mesh.userData.entityId = e.id;
          pickables.push(mesh);
        }
        hl.push({ fill: mesh, wire: null, brushRef: null, entityId: e.id, npcId: isNpcEntity(e) ? e.id : null, edged: false });
        if (modelKey && modelView && (modelView.status === "proxy" || modelView.status === "error")) {
          // Skeletal/failed import: labeled box so the placement stays visible + honest.
          const tag = makeTag(modelBasename(modelKey), modelView.status === "proxy" ? "proxy preview" : "unreadable", "#f59e0b");
          tag.position.set(0, 0, 44);
          tag.userData.entityId = e.id;
          mesh.add(tag);
        } else if (isNpcEntity(e)) {
          const { name, sub } = npcLabel(e);
          const tag = makeTag(name, sub, npcColor(e));
          tag.position.set(0, 0, 44);
          tag.userData.entityId = e.id;
          mesh.add(tag);
          npcMeshes.current.set(e.id, mesh);
        }
        group.add(mesh);
      }
    }
    // B2 room fills (sketch only): one flat pastel mesh per room at floor+1,
    // pickable by roomId (click selects the bounding walls). Deliberately NOT
    // in the hl registry — the highlight pass must never recolor fills.
    // B3: name tags (name + WxD + area), door diamonds, active-room outline.
    if (sketch && layers.world.visible && !layers.world.locked) {
      const m1 = (u: number): string => (u / 39.37).toFixed(1);
      rooms.forEach((room, ri) => {
        const pos: number[] = [];
        for (const q of room.quads) {
          const z = room.floorZ + 1;
          pos.push(
            q.x0, q.y0, z, q.x1, q.y0, z, q.x1, q.y1, z,
            q.x0, q.y0, z, q.x1, q.y1, z, q.x0, q.y1, z
          );
        }
        if (pos.length) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          geo.computeVertexNormals();
          const mesh = new THREE.Mesh(
            geo,
            new THREE.MeshBasicMaterial({ color: ROOM_COLORS[ri % ROOM_COLORS.length] })
          );
          mesh.userData.roomId = room.id;
          pickables.push(mesh);
          group.add(mesh);
        }
        // Name + dimensions tag (sprites face the camera, so it reads in the
        // 3/4 view and flat in the plan inset alike). Click selects the room.
        const rw = Math.round(room.bbox.maxX - room.bbox.minX);
        const rh = Math.round(room.bbox.maxY - room.bbox.minY);
        const tag = makeTag(room.name, `${rw}×${rh}u · ${m1(rw)}×${m1(rh)}m`, "#1F2937");
        tag.position.set(room.cx, room.cy, room.floorZ + 96);
        tag.userData.roomId = room.id;
        pickables.push(tag);
        group.add(tag);
      });
      for (const d of doorsRef.current) {
        const s = Math.max(d.w, d.h, 32) * 0.35;
        const dg = new THREE.PlaneGeometry(s * 2, s * 2);
        const dm = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ color: SKETCH_INK, side: THREE.DoubleSide }));
        dm.rotation.z = Math.PI / 4;
        dm.position.set(d.cx, d.cy, d.floorZ + 1);
        group.add(dm);
      }
    }
    // D2 waypoint graph: node spheres (pickable) + link lines. Rebuilt with
    // the scene on every doc edit; selection recolors cheaply below.
    {
      wpMeshes.current.clear();
      const orphans = waypointOrphans(mapDoc.waypoints.nodes);
      const selW = new Set(useProject.getState().selectedWaypoints);
      for (const n of mapDoc.waypoints.nodes) {
        const geo = new THREE.SphereGeometry(WP_NODE_R, 12, 8);
        const mesh = new THREE.Mesh(
          geo,
          new THREE.MeshBasicMaterial({ color: selW.has(n.id) ? SELECTION_BLUE : orphans.has(n.id) ? WP_ORPHAN_COLOR : WP_COLOR })
        );
        mesh.position.set(n.pos[0], n.pos[1], n.pos[2]);
        mesh.userData.waypointId = n.id;
        pickables.push(mesh);
        wpMeshes.current.set(n.id, mesh);
        group.add(mesh);
      }
      const byId = new Map(mapDoc.waypoints.nodes.map((n) => [n.id, n.pos]));
      const plain: number[] = [];
      const jump: number[] = [];
      for (const n of mapDoc.waypoints.nodes) {
        for (const l of n.links) {
          const q = byId.get(l.to);
          if (!q) continue;
          (l.forceJump ? jump : plain).push(n.pos[0], n.pos[1], n.pos[2], q[0], q[1], q[2]);
        }
      }
      const linkMesh = (pts: number[], color: number) => {
        if (!pts.length) return;
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
        group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.85 })));
      };
      linkMesh(plain, 0x4ade80);
      linkMesh(jump, 0xfbbf24);
    }
    hlRef.current = hl;

    // Phase-4 pause survival: scene rebuilds on every doc edit, but live sim state
    // (avatar, NPC positions, deaths) lives in simRef. Re-parent + re-sync here so a
    // mapper can drag things mid-pause and resume with the sim intact.
    const live = simRef.current;
    if (live?.avatarMesh) {
      scene.add(live.avatarMesh);
      live.avatarMesh.position.set(live.avatar[0], live.avatar[1], live.avatar[2]);
    }
    if (live) {
      for (const [id, n] of live.npcs) {
        const mesh = npcMeshes.current.get(id);
        if (mesh) { mesh.visible = !n.dead; mesh.position.set(n.pos[0], n.pos[1], n.pos[2] + 8); }
      }
    }

    const ray = new THREE.Raycaster();
    const ndc = (ev: PointerEvent | MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      return new THREE.Vector2(
        ((ev.clientX - rect.left) / rect.width) * 2 - 1,
        -((ev.clientY - rect.top) / rect.height) * 2 + 1
      );
    };
    const snapV = (v: number) => (snapRef.current ? Math.round(v / SNAP) * SNAP : v);
    const gridPlaneHit = (ev: PointerEvent | MouseEvent): V3 | null => {
      ray.setFromCamera(ndc(ev), camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -gridZRef.current);
      const pt = new THREE.Vector3();
      if (!ray.ray.intersectPlane(plane, pt)) return null;
      return [snapV(pt.x), snapV(pt.y), gridZRef.current];
    };

    const faceNormalOf = (hit: { face?: { normal: THREE.Vector3 } | null; object: THREE.Object3D }): V3 | null => {
      const n = hit.face?.normal;
      if (!n) return null;
      // ConvexGeometry faces carry object-space normals; meshes here are never
      // rotated (yaw lives in brush planes), so object == world.
      // Guard the degenerate case anyway.
      if (!Number.isFinite(n.x + n.y + n.z)) return null;
      const l = Math.hypot(n.x, n.y, n.z) || 1;
      return [n.x / l, n.y / l, n.z / l];
    };

    // Toolbox drop hit: snapped face hit when hovering geometry (with its
    // normal for flush docking), else the grid plane.
    const dropHitFor = (ev: PointerEvent | MouseEvent): DropHit | null => {
      ray.setFromCamera(ndc(ev), camera);
      const hit = ray.intersectObjects(pickables, false)[0];
      if (hit) {
        const p = hit.point;
        return {
          point: [snapV(p.x), snapV(p.y), snapV(p.z)],
          normal: faceNormalOf(hit),
          fromFace: true
        };
      }
      const g = gridPlaneHit(ev);
      return g ? { point: g, normal: null, fromFace: false } : null;
    };

    // Legacy point-only accessor (path inserts, Play Here, context menu).
    const dropPointFor = (ev: PointerEvent | MouseEvent): V3 | null => dropHitFor(ev)?.point ?? null;

    // Flush-dock a raw drop point against the hovered face when Face snap is
    // on: side faces dock the side, floor seats the base, ceiling hangs the
    // top — instead of centering the volume inside the wall. Returns the
    // adjusted origin; the caller still runs contact snap + overlap blocking.
    const dockedPointForBrick = (raw: V3, hit: DropHit): V3 => {
      const st = useProject.getState();
      if (!st.faceSnap || !hit.fromFace || !hit.normal) return raw;
      const bref = st.placeArmed ? brickIdFromRef(st.placeArmed) : null;
      const gref = st.placeArmed ? glassIdFromRef(st.placeArmed) : null;
      const iref = st.placeArmed ? iceIdFromRef(st.placeArmed) : null;
      const yaw = dropYawRef.current;
      let boxes: ContactBox[] = [];
      if (bref) {
        try {
          const built = buildBrickBrushes(raw, brickDef(bref), "dock/probe", yaw);
          boxes = built.map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b);
        } catch { return raw; }
      } else if (gref) {
        try {
          const built = buildGlassBrush(raw, glassDef(gref), "dock/probe", yaw);
          const bb = brushContactBox(built);
          if (bb) boxes = [bb];
          else return raw;
        } catch { return raw; }
      } else if (iref) {
        try {
          const built = buildIceBrush(raw, iceDef(iref), "dock/probe", yaw);
          const bb = brushContactBox(built);
          if (bb) boxes = [bb];
          else return raw;
        } catch { return raw; }
      } else if (st.copyGhost && toolRef.current === "copy") {
        const size = st.copyGhost.size;
        boxes = [{ min: [raw[0] - size[0] / 2, raw[1] - size[1] / 2, raw[2]] as V3, max: [raw[0] + size[0] / 2, raw[1] + size[1] / 2, raw[2] + size[2]] as V3 }];
      } else {
        return raw;
      }
      const union = unionContact(boxes);
      if (!union) return raw;
      const s = dockToFace(union, raw, hit.normal);
      // Snap the docked result so flush faces stay exactly coplanar.
      const out: V3 = [snapV(raw[0] + s[0]), snapV(raw[1] + s[1]), snapV(raw[2] + s[2])];
      // Z base convention: docking a floor face (+Z) is already exact; keep the
      // snapped hit so slabs never hover 8u above the floor.
      return out;
    };

    // Shared drop path for clicks and drag-strokes: returns true when something
    // actually landed (blocked drops are silent here when quiet).
    const armedFootprint = (): V3 | null => {
      const st = useProject.getState();
      if (toolRef.current === "place" && st.placeArmed) {
        if (isKitRef(st.placeArmed)) {
          const kid = kitIdFromRef(st.placeArmed);
          return kid ? [...kitDef(kid).footprint] as V3 : null;
        }
        if (isBrickRef(st.placeArmed)) {
          const bid = brickIdFromRef(st.placeArmed);
          return bid ? [...brickDef(bid).size] as V3 : null;
        }
        if (isGlassRef(st.placeArmed)) {
          const gid = glassIdFromRef(st.placeArmed);
          return gid ? [...glassDef(gid).size] as V3 : null;
        }
        if (isIceRef(st.placeArmed)) {
          const iid = iceIdFromRef(st.placeArmed);
          return iid ? [...iceDef(iid).size] as V3 : null;
        }
        const stampId = stampIdFromRef(st.placeArmed);
        if (stampId) {
          const stamp = useProject.getState().stamps[stampId];
          if (stamp) return [...stamp.size] as V3;
          return [16, 16, 16];
        }
        const modelKey = modelKeyFromRef(st.placeArmed);
        if (modelKey) {
          const g = peekModelGeometry(modelKey);
          if (g?.boundingBox) {
            const b = g.boundingBox;
            return [Math.max(b.max.x - b.min.x, 8), Math.max(b.max.y - b.min.y, 8), Math.max(b.max.z - b.min.z, 8)];
          }
          const def = getEntityDef(MODEL_DROP_CLASSNAME);
          if (def?.bbox) return [def.bbox[1][0] - def.bbox[0][0], def.bbox[1][1] - def.bbox[0][1], def.bbox[1][2] - def.bbox[0][2]];
          return [16, 16, 16];
        }
        const def = getEntityDef(st.placeArmed);
        if (def?.bbox) return [def.bbox[1][0] - def.bbox[0][0], def.bbox[1][1] - def.bbox[0][1], def.bbox[1][2] - def.bbox[0][2]];
        return [16, 16, 16];
      }
      if (toolRef.current === "copy" && st.copyGhost) return [...st.copyGhost.size] as V3;
      return null;
    };
    // True when p sits further than VOID_DROP_FAR from every world solid
    // (same obstacle set as the overlap rule). Empty map → false (no frame
    // of reference yet, and everything is legitimately grid-built).
    const VOID_DROP_FAR = 1024;
    const voidDropFar = (p: V3): boolean => {
      let best = Infinity, any = false;
      for (const b of useProject.getState().mapDoc.worldBrushes) {
        const bb = brushContactBox(b);
        if (!bb) continue;
        any = true;
        const dx = p[0] < bb.min[0] ? bb.min[0] - p[0] : p[0] > bb.max[0] ? p[0] - bb.max[0] : 0;
        const dy = p[1] < bb.min[1] ? bb.min[1] - p[1] : p[1] > bb.max[1] ? p[1] - bb.max[1] : 0;
        const dz = p[2] < bb.min[2] ? bb.min[2] - p[2] : p[2] > bb.max[2] ? p[2] - bb.max[2] : 0;
        const d = Math.hypot(dx, dy, dz);
        if (d < best) best = d;
      }
      return any && best > VOID_DROP_FAR;
    };
    const dropArmedAt = (hit: DropHit, quiet: boolean): boolean => {
      const p = hit.point;
      const st = useProject.getState();
      // Grid fallback far from all world solids: the ray hit nothing, so the
      // drop lands wherever the grid plane is — often out of view. Nudge the
      // mapper once in a while (click path only; quiet strokes stay silent).
      if (!hit.fromFace && !quiet) {
        const now = performance.now();
        if (now - lastVoidToastRef.current > 15000 && voidDropFar(p)) {
          lastVoidToastRef.current = now;
          st.showToast("Dropped on the grid far from map geometry — Reset view frames the whole map");
        }
      }
      const t = toolRef.current;
      if (t === "place" && st.placeArmed) {
        // Repeat key re-arms whatever landed here last.
        const noteDrop = () => {
          const s = useProject.getState();
          if (s.placeArmed) s.setLastDrop({ ref: s.placeArmed, texture: s.paintTexture });
        };
        if (isKitRef(st.placeArmed)) {
          const kid = kitIdFromRef(st.placeArmed);
          if (!kid) return false;
          st.placeKit(kid, p);
          noteDrop();
          return true;
        } else if (isBrickRef(st.placeArmed)) {
          const bid = brickIdFromRef(st.placeArmed);
          if (!bid) return false;
          const def = brickDef(bid);
          const at = dockedPointForBrick(p, hit);
          const landed = st.placeBrick(def, at, st.paintTexture ?? def.texture, dropYawRef.current, quiet).length > 0;
          if (landed) noteDrop();
          return landed;
        } else if (isGlassRef(st.placeArmed)) {
          const gid = glassIdFromRef(st.placeArmed);
          if (!gid) return false;
          const def = glassDef(gid);
          const at = dockedPointForBrick(p, hit);
          const landed = st.placeGlass(def, at, st.paintTexture ?? def.texture, dropYawRef.current, quiet) !== null;
          if (landed) noteDrop();
          return landed;
        } else if (isIceRef(st.placeArmed)) {
          const iid = iceIdFromRef(st.placeArmed);
          if (!iid) return false;
          const def = iceDef(iid);
          const at = dockedPointForBrick(p, hit);
          const landed = st.placeIce(def, at, st.paintTexture ?? def.texture, dropYawRef.current, quiet) !== null;
          if (landed) noteDrop();
          return landed;
        } else if (isModelRef(st.placeArmed)) {
          const key = modelKeyFromRef(st.placeArmed);
          if (!key) return false;
          st.placeEntityWithFields(MODEL_DROP_CLASSNAME, p, { model: key });
          noteDrop();
          return true;
        } else if (isStampRef(st.placeArmed)) {
          const sid = stampIdFromRef(st.placeArmed);
          if (!sid) return false;
          const landed = st.placeStamp(sid, p, dropYawRef.current, quiet);
          if (landed) noteDrop();
          return landed;
        } else {
          st.placeEntity(st.placeArmed, p);
          noteDrop();
          return true;
        }
      }
      if (t === "copy" && st.copyGhost) {
        const at = st.faceSnap && hit.fromFace && hit.normal
          ? (() => {
              const size = st.copyGhost!.size;
              const probe: ContactBox = { min: [p[0] - size[0] / 2, p[1] - size[1] / 2, p[2]] as V3, max: [p[0] + size[0] / 2, p[1] + size[1] / 2, p[2] + size[2]] as V3 };
              const s = dockToFace(probe, p, hit.normal);
              return [snapV(p[0] + s[0]), snapV(p[1] + s[1]), snapV(p[2] + s[2])] as V3;
            })()
          : p;
        return st.stampCopy(at, dropYawRef.current, quiet);
      }
      return false;
    };

    const killNpc = (id: string) => {
      const s = simRef.current;
      if (!s) return;
      const doc = useProject.getState().mapDoc;
      const e = doc.entities.find((x) => x.id === id);
      const n = s.npcs.get(id);
      if (!e || !n || n.dead) return;
      n.dead = true;
      const mesh = npcMeshes.current.get(id);
      if (mesh) mesh.visible = false;
      const st = useProject.getState();
      st.simMessage(`${e.fields["npc_type"] || e.classname} eliminated`);
      if (e.fields["target"]) s.engine.fireTargetname(doc, e.fields["target"], st.sim.side as SimSide);
    };

    const onPointerDown = (ev: PointerEvent) => {
      downPosRef.current = { x: ev.clientX, y: ev.clientY };
      if (ev.button !== 2) closeMenu();
      // Patch control-point drag (Move tool): grab a sphere handle.
      if (ev.button === 0 && toolRef.current === "move" && ctrlHandles.current.length) {
        ray.setFromCamera(ndc(ev), camera);
        const hh = ray.intersectObjects(ctrlHandles.current, false)[0];
        const ref = hh?.object.userData.ctrlPatchRef as PatchRef | undefined;
        const vert = hh?.object.userData.ctrlVert as number | undefined;
        if (ref && vert !== undefined) {
          const st = useProject.getState();
          const patch = ref.kind === "worldPatch"
            ? (st.mapDoc.worldPatches ?? [])[ref.index]
            : st.mapDoc.entities.find((e) => e.id === ref.entityId)?.patches?.[ref.index];
          const p = patch?.verts[vert]?.xyz;
          if (p) {
            // Drag plane faces the camera; Ctrl = joint (neighbours follow).
            const planeNormal: V3 = [camera.getWorldDirection(new THREE.Vector3()).x, camera.getWorldDirection(new THREE.Vector3()).y, camera.getWorldDirection(new THREE.Vector3()).z];
            ctrlDragRef.current = { patchRef: ref, vert, start: [...p] as V3, delta: [0, 0, 0], joint: ev.ctrlKey, planeNormal };
            st.setFocusedPatchControl({ patchRef: ref, vert });
            controls.enabled = false;
            return;
          }
        }
      }
      // Corner-handle resize (Move tool): drag a bbox corner to expand the room.
      if (ev.button === 0 && toolRef.current === "move" && cornerMeshes.current.size) {
        ray.setFromCamera(ndc(ev), camera);
        const chit = ray.intersectObjects([...cornerMeshes.current.values()], false)[0];
        const corner = chit?.object.userData.cornerIndex as number | undefined;
        if (corner !== undefined) {
          const st = useProject.getState();
          const brushes: Brush[] = [
            ...st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean),
            ...st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id)).flatMap((e) => e.brushes ?? [])
          ];
          const bb = unionBBox(brushes);
          if (bb) {
            const start: V3 = [
              corner & 1 ? bb.max[0] : bb.min[0],
              corner & 2 ? bb.max[1] : bb.min[1],
              corner & 4 ? bb.max[2] : bb.min[2]
            ];
            cornerDragRef.current = { corner, start, totals: [0, 0, 0], locked: null };
            setCornerDrag({ corner, totals: [0, 0, 0], locked: null });
            controls.enabled = false;
            return;
          }
        }
      }
      // Face-handle resize (Move tool): drag a bbox face diamond to move ONE face.
      if (ev.button === 0 && toolRef.current === "move" && faceMeshes.current.size) {
        ray.setFromCamera(ndc(ev), camera);
        const fhit = ray.intersectObjects([...faceMeshes.current.values()], false)[0];
        const face = fhit?.object.userData.faceIndex as number | undefined;
        if (face !== undefined) {
          const st = useProject.getState();
          const brushes: Brush[] = [
            ...st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean),
            ...st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id)).flatMap((e) => e.brushes ?? [])
          ];
          const bb = unionBBox(brushes);
          if (bb) {
            const axis = (face >> 1) as 0 | 1 | 2;
            const start: V3 = [0, 0, 0];
            start[axis] = (face & 1) ? bb.max[axis] : bb.min[axis];
            faceDragRef.current = { face, start, totals: [0, 0, 0] };
            setFaceDrag({ face, totals: [0, 0, 0] });
            controls.enabled = false;
            return;
          }
        }
      }
      // sim_radius ring resize (select tool; rings only exist when editable)
      if (ev.button === 0 && (toolRef.current === "select" || toolRef.current === "move") && ringMeshes.current.size) {
        ray.setFromCamera(ndc(ev), camera);
        const rhit = ray.intersectObjects([...ringMeshes.current.values()], false)[0];
        const rid = rhit?.object.userData.npcId as string | undefined;
        if (rid) {
          const ent = useProject.getState().mapDoc.entities.find((x) => x.id === rid);
          if (ent?.origin) {
            const r0 = Math.max(32, Math.round((parseFloat(ent.fields["sim_radius"] ?? "") || 256) / 8) * 8);
            ringDragRef.current = { id: rid, radius: r0 };
            setRingDrag({ id: rid, radius: r0 });
            controls.enabled = false;
            return;
          }
        }
      }
      // Paused sim behaves like edit mode (grab + drag things, then resume).
      if (playingRef.current && !pausedRef.current) return;
      // Fresh stroke state per press (all tools): a stale suppress flag from a
      // drag-paint stroke released off-canvas must never eat the next click in
      // Select/Move/Box/Face — the onClick consult below is place/copy-only.
      if (ev.button === 0) {
        strokeLastRef.current = null;
        strokeSuppressClickRef.current = false;
        terraLastRef.current = null;
        terraTargetRef.current = null;
      }
      // D2 waypoint tool: pointerdown only starts a potential node drag here;
      // clicks (drop/select/link) are handled in move/up/click below.
      if (ev.button === 0 && toolRef.current === "waypoint") {
        ray.setFromCamera(ndc(ev), camera);
        const whit = ray.intersectObjects(pickables, false)[0];
        const wid = whit?.object.userData.waypointId as string | undefined;
        if (wid) {
          const node = useProject.getState().mapDoc.waypoints.nodes.find((n) => n.id === wid);
          if (node) {
            wpDragRef.current = { id: wid, moved: false, mesh: whit!.object as THREE.Mesh, z: node.pos[2] };
            if (camRef.current) camRef.current.controls.enabled = false;
            return;
          }
        }
      }
      if (ev.button !== 0 || toolRef.current !== "box") return;
      // Build block: start on a hovered face when possible (walls paint
      // vertically), else on the grid plane. The draft plane follows the
      // hovered face normal: xy for floors/ceilings, xz/yz for walls.
      // Cut mode: the first face hit picks the single target brush; the rect
      // is drawn on that face plane and carves only that brush on release.
      ray.setFromCamera(ndc(ev), camera);
      const bhit = ray.intersectObjects(pickables, false)[0];
      let plane: Draft["plane"] = "xy";
      let fixed = gridZRef.current;
      let p: V3 | null = null;
      let cutTarget: BrushRef | undefined;
      if (bhit) {
        const n = faceNormalOf(bhit);
        const ax = n ? dominantAxis(n) : null;
        const hp: V3 = [snapV(bhit.point.x), snapV(bhit.point.y), snapV(bhit.point.z)];
        if (ax === 0) { plane = "yz"; fixed = hp[0]; p = hp; }
        else if (ax === 1) { plane = "xz"; fixed = hp[1]; p = hp; }
        else if (ax === 2) { plane = "xy"; fixed = hp[2]; p = hp; }
        else { p = gridPlaneHit(ev); }
        if (boxModeRef.current === "cut") {
          const ref = bhit.object.userData.brushRef as BrushRef | undefined;
          if (!ref) {
            useProject.getState().showToast("Cut: start the drag on a solid brush face");
            return;
          }
          cutTarget = ref;
        }
      } else {
        if (boxModeRef.current === "cut") {
          useProject.getState().showToast("Cut: start the drag on a solid brush face");
          return;
        }
        p = gridPlaneHit(ev);
      }
      if (!p) return;
      const d: Draft = { start: p, current: p, plane, fixed, ...(cutTarget ? { cutTarget } : {}) };
      draftRef.current = d;
      setDraft(d);
    };
    // Shared terraform stamp: plan from the pointer point, commit one undo step.
    const terraStamp = (p: GizmoV3, ev: PointerEvent | MouseEvent | null): void => {
      const st = useProject.getState();
      const cap = terraTallRef.current ? Number.POSITIVE_INFINITY : terraMaxSlabRef.current;
      let target = terraTargetRef.current;
      let hitWorld: number | null = null;
      let hitEntity = false;
      let ref: BrushRef | undefined;
      if (ev) {
        ray.setFromCamera(ndc(ev), camera);
        const hit = ray.intersectObjects(pickables, false)[0];
        ref = hit?.object.userData.brushRef as BrushRef | undefined;
        if (ref) {
          if (ref.kind === "world") hitWorld = ref.index;
          else hitEntity = true;
        }
      }
      if (target === null) {
        let topZ: number | null = null;
        if (ref) {
          const hb = getBrush(st.mapDoc, ref);
          const tc = hb ? topCenter(hb) : null;
          if (tc) topZ = tc.z;
        }
        target = topZ === null ? gridZRef.current : Math.round(topZ);
        terraTargetRef.current = target;
      }
      const baseOpts = {
        center: [p[0], p[1]] as [number, number],
        radius: terraRadiusRef.current,
        mode: terraModeRef.current,
        strength: terraStrengthRef.current,
        falloff: terraFalloffRef.current,
        maxSlab: cap,
        targetHeight: target,
      };
      let plan = planTerraformStroke(st.mapDoc.worldBrushes, baseOpts);
      if (!plan.length && terraTallRef.current && hitWorld != null) {
        // Tall toggle on but the tile middle is out of reach: re-stamp centered
        // on the hit solid's own top so it still sculpts (same radius rule,
        // just anchored where the mapper clicked).
        const hb = st.mapDoc.worldBrushes[hitWorld];
        const tc = hb ? topCenter(hb) : null;
        if (tc) {
          const need = Math.hypot(tc.center[0] - p[0], tc.center[1] - p[1]) + 1;
          plan = planTerraformStroke(st.mapDoc.worldBrushes, {
            ...baseOpts,
            center: tc.center,
            radius: Math.max(terraRadiusRef.current, need),
          });
        }
      }
      if (!plan.length) {
        const now = (typeof performance !== "undefined" ? performance.now() : 0);
        if (now - terraNoOpAt.current > 2500) {
          terraNoOpAt.current = now;
          st.showToast(terraformEmptyReason({
            brushes: st.mapDoc.worldBrushes,
            center: [p[0], p[1]],
            radius: terraRadiusRef.current,
            maxSlab: cap,
            mode: terraModeRef.current,
            hitWorld,
            hitEntity,
          }));
        }
        return;
      }
      const r = st.terraformStroke(plan.map((c) => ({ index: c.index, newZ: c.newZ, top: c.top })));
      if (r.skipped > 0) st.showToast(`Terraformed ${r.applied} tile${r.applied === 1 ? "" : "s"} (${r.skipped} skipped: blocked or too thin)`);
    };
    const onPointerMove = (ev: PointerEvent) => {
      // Patch control-point drag: ray/plane intersection → snapped delta.
      // Preview is state-only (no store write); commit once on pointerup.
      if (ctrlDragRef.current) {
        const d = ctrlDragRef.current;
        d.joint = ev.ctrlKey;
        ray.setFromCamera(ndc(ev), camera);
        const n = new THREE.Vector3(...d.planeNormal);
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(...d.start));
        const hit = new THREE.Vector3();
        if (ray.ray.intersectPlane(plane, hit)) {
          const snap = (v: number) => Math.round(v / 8) * 8;
          d.delta = [snap(hit.x - d.start[0]), snap(hit.y - d.start[1]), snap(hit.z - d.start[2])];
          // Live preview: shift the grabbed handle in place (joint
          // neighbours move at commit); no store write until pointerup.
          for (const handle of ctrlHandles.current) {
            const hr = handle.userData.ctrlPatchRef as PatchRef | undefined;
            const hv = handle.userData.ctrlVert as number | undefined;
            if (hv !== d.vert || !hr || hr.kind !== d.patchRef.kind || hr.index !== d.patchRef.index) continue;
            if (hr.kind === "entityPatch" && hr.entityId !== d.patchRef.entityId) continue;
            handle.position.set(d.start[0] + d.delta[0], d.start[1] + d.delta[1], d.start[2] + d.delta[2]);
          }
        }
        return;
      }
      // Corner-handle resize in progress (commits once on pointerup).
      // Closest approach of the pointer ray to each axis line through the
      // grabbed corner; the dominant axis locks so a horizontal drag can't
      // grow the block vertically (Shift frees all three axes).
      if (cornerDragRef.current) {
        const d = cornerDragRef.current;
        ray.setFromCamera(ndc(ev), camera);
        const ro = ray.ray.origin, rd = ray.ray.direction;
        const raw: V3 = [0, 0, 0];
        for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
          const ax = new THREE.Vector3();
          ax.setComponent(a, 1);
          const start = new THREE.Vector3(d.start[0], d.start[1], d.start[2]);
          const w0 = new THREE.Vector3().subVectors(start, ro);
          const b = ax.dot(rd);
          const dd = ax.dot(w0);
          const ee = rd.dot(w0);
          const denom = 1 - b * b;
          if (Math.abs(denom) < 1e-6) continue;
          const t = (b * ee - dd) / denom;
          if (!Number.isFinite(t)) continue;
          raw[a] = Math.round(Math.max(-4096, Math.min(4096, t)) / 8) * 8;
        }
        const { totals, locked } = lockedResizeTotals(raw, d.locked, ev.shiftKey);
        cornerDragRef.current = { corner: d.corner, start: d.start, totals, locked };
        setCornerDrag({ corner: d.corner, totals, locked });
        return;
      }
      // Face-handle resize: same closest-approach math, but only the face's
      // own axis ever moves — the two other axes can't drift, by construction.
      if (faceDragRef.current) {
        const d = faceDragRef.current;
        const axis = (d.face >> 1) as 0 | 1 | 2;
        ray.setFromCamera(ndc(ev), camera);
        const ro = ray.ray.origin, rd = ray.ray.direction;
        const totals: V3 = [0, 0, 0];
        const ax = new THREE.Vector3();
        ax.setComponent(axis, 1);
        const start = new THREE.Vector3(d.start[0], d.start[1], d.start[2]);
        const w0 = new THREE.Vector3().subVectors(start, ro);
        const b = ax.dot(rd);
        const dd = ax.dot(w0);
        const ee = rd.dot(w0);
        const denom = 1 - b * b;
        if (Math.abs(denom) >= 1e-6) {
          const t = (b * ee - dd) / denom;
          if (Number.isFinite(t)) totals[axis] = Math.round(Math.max(-4096, Math.min(4096, t)) / 8) * 8;
        }
        faceDragRef.current = { face: d.face, start: d.start, totals };
        setFaceDrag({ face: d.face, totals });
        return;
      }
      // sim_radius ring resize in progress (commits once on pointerup)
      if (ringDragRef.current) {
        const d = ringDragRef.current;
        const ent = useProject.getState().mapDoc.entities.find((x) => x.id === d.id);
        if (ent?.origin) {
          ray.setFromCamera(ndc(ev), camera);
          const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -ent.origin[2]);
          const pt = new THREE.Vector3();
          if (ray.ray.intersectPlane(plane, pt)) {
            const r = Math.min(2048, Math.max(32, Math.round(Math.hypot(pt.x - ent.origin[0], pt.y - ent.origin[1]) / 8) * 8));
            ringDragRef.current = { id: d.id, radius: r };
            setRingDrag({ id: d.id, radius: r });
          }
        }
        return;
      }
      // D2 waypoint node drag: XY plane at the node's height, snapped live,
      // committed once on pointerup (gizmoDrag-style suppress follows a move).
      if (wpDragRef.current) {
        const d = wpDragRef.current;
        ray.setFromCamera(ndc(ev), camera);
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -d.z);
        const pt = new THREE.Vector3();
        if (ray.ray.intersectPlane(plane, pt)) {
          const s = snapRef.current;
          const nx = s ? Math.round(pt.x / 8) * 8 : Math.round(pt.x);
          const ny = s ? Math.round(pt.y / 8) * 8 : Math.round(pt.y);
          d.mesh.position.set(nx, ny, d.z);
          const dp = downPosRef.current;
          if (dp && Math.hypot(ev.clientX - dp.x, ev.clientY - dp.y) > 6) d.moved = true;
        }
        return;
      }
      const t = toolRef.current;
      if (playingRef.current && !pausedRef.current) return;
      const paintHover = (ev2: PointerEvent | MouseEvent): HoverFace | null => {
        ray.setFromCamera(ndc(ev2), camera);
        const hit = ray.intersectObjects(pickables, false)[0];
        const ref = hit?.object.userData.brushRef as BrushRef | undefined;
        if (hit && ref && hit.face) {
          const brush = getBrush(mapDoc, ref);
          if (brush) {
            const n = hit.face.normal;
            const plane = findFacePlane(brush, [n.x, n.y, n.z]);
            if (plane >= 0) return { ref, plane };
          }
        }
        return null;
      };
      const paintAt = (h: HoverFace, whole: boolean): void => {
        const tex = paintRef.current;
        if (!tex) return;
        const st = useProject.getState();
        if (whole) {
          if (h.ref.kind === "world") st.applyTextureToBrush(h.ref, tex);
          else if (h.ref.entityId) st.applyTextureToBrush(h.ref, tex);
        } else {
          if (h.ref.kind === "world") st.updateWorldPlaneTexture(h.ref.index, h.plane, tex);
          else if (h.ref.kind === "entity" && h.ref.entityId) st.updatePlaneTexture(h.ref.entityId, h.ref.index, h.plane, tex);
        }
      };
      // Placement ghost follows the cursor in Place (armed entry) and Copy (picked-up clone).
      const armed = useProject.getState().placeArmed;
      const copied = useProject.getState().copyGhost;
      if ((armed && t === "place") || (copied && t === "copy")) {
        if (ev.buttons !== 0 && !(ev.buttons & 1)) {
          if (dropPointRef.current) { dropPointRef.current = null; dropHitRef.current = null; setDropPoint(null); setDropHit(null); }
        } else {
          const hit = dropHitFor(ev);
          const p = hit?.point ?? null;
          const prev = dropPointRef.current;
          const same = prev && p && prev[0] === p[0] && prev[1] === p[1] && prev[2] === p[2];
          if (!same) { dropPointRef.current = p; dropHitRef.current = hit; setDropPoint(p); setDropHit(hit); }
          // Drag-to-drop stroke: holding the button paints repeats every footprint
          // (gated by the Drag paint toggle — point mode skips this entirely).
          if ((ev.buttons & 1) && hit && useProject.getState().dragPaint) {
            const size = armedFootprint();
            if (size && strokeShouldDrop(strokeLastRef.current, hit.point, strokeStepForSize(size))) {
              if (dropArmedAt(hit, true)) {
                strokeLastRef.current = hit.point;
                strokeSuppressClickRef.current = true;
              }
            }
          }
        }
        return; // face hover + box draft stay dormant while placing
      }
      if (dropPointRef.current) { dropPointRef.current = null; dropHitRef.current = null; setDropPoint(null); setDropHit(null); }
      if (t === "face") {
        const h = paintHover(ev);
        // Click-drag paints: every new face under the button gets the texture.
        // Shift held = whole brush; plain = single face. Hover highlight still
        // tracks when no button is held.
        if (ev.buttons & 1) {
          if (h) {
            const prev = hoverRef.current;
            const changed = !prev || prev.plane !== h.plane || prev.ref.index !== h.ref.index || prev.ref.kind !== h.ref.kind || prev.ref.entityId !== h.ref.entityId;
            if (changed) { hoverRef.current = h; setHoverFace(h); }
            if (paintRef.current) paintAt(h, ev.shiftKey);
          }
          return;
        }
        if (h) {
          const prev = hoverRef.current;
          if (!prev || prev.plane !== h.plane || prev.ref.index !== h.ref.index || prev.ref.kind !== h.ref.kind || prev.ref.entityId !== h.ref.entityId) {
            hoverRef.current = h;
            setHoverFace(h);
          }
          return;
        }
        if (hoverRef.current) { hoverRef.current = null; setHoverFace(null); }
        return;
      }
      if (t === "terraform") {
        const hit = dropHitFor(ev);
        const p = hit?.point ?? null;
        terraHoverRef.current = p;
        // LMB drag stamps height changes every 24u of travel; the click
        // handler below stamps once for stationary clicks.
        if (p && (ev.buttons & 1)) {
          const last = terraLastRef.current;
          if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) >= 24) {
            terraStamp(p, ev);
            terraLastRef.current = p;
          }
        }
        return;
      }
      if (t === "box" && draftRef.current) {
        const base = draftRef.current;
        ray.setFromCamera(ndc(ev), camera);
        const n = base.plane === "xy"
          ? new THREE.Vector3(0, 0, 1)
          : base.plane === "xz" ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
        const plane = new THREE.Plane(n, -base.fixed);
        const pt = new THREE.Vector3();
        if (!ray.ray.intersectPlane(plane, pt)) return;
        const p: V3 = base.plane === "xy"
          ? [snapV(pt.x), snapV(pt.y), base.fixed]
          : base.plane === "xz" ? [snapV(pt.x), base.fixed, snapV(pt.z)] : [base.fixed, snapV(pt.y), snapV(pt.z)];
        const d = { ...base, current: p };
        draftRef.current = d;
        setDraft(d);
      }
    };
    const onPointerUp = (ev: PointerEvent) => {
      // Commit a patch control-point drag (one store write per drag).
      if (ctrlDragRef.current) {
        const d = ctrlDragRef.current;
        ctrlDragRef.current = null;
        controls.enabled = true;
        gizmoDragRef.current = true; // suppress the click that follows a drag
        if (d.delta.some((v) => v !== 0)) {
          useProject.getState().movePatchControl(d.patchRef, d.vert, d.delta, d.joint);
        }
        return;
      }
      // commit a corner-handle resize (one store write per drag; rejected ops are no-ops)
      if (cornerDragRef.current) {
        const d = cornerDragRef.current;
        cornerDragRef.current = null;
        setCornerDrag(null);
        controls.enabled = true;
        gizmoDragRef.current = true; // suppress the click that follows a corner drag
        const st = useProject.getState();
        const brushes: Brush[] = [
          ...st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean),
          ...st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id)).flatMap((e) => e.brushes ?? [])
        ];
        const bb = unionBBox(brushes);
        if (bb && d.totals.some((v) => v !== 0)) {
          const moves: Array<{ axis: 0 | 1 | 2; face: number; delta: number }> = [];
          for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
            if (d.totals[a] === 0) continue;
            const onMax = (d.corner & (1 << a)) !== 0;
            moves.push({ axis: a, face: onMax ? bb.max[a] : bb.min[a], delta: d.totals[a] });
          }
          if (moves.length) st.resizeSelected(moves);
        }
        return;
      }
      // commit a face-handle resize: exactly one face moves along its normal.
      if (faceDragRef.current) {
        const d = faceDragRef.current;
        faceDragRef.current = null;
        setFaceDrag(null);
        controls.enabled = true;
        gizmoDragRef.current = true; // suppress the click that follows a face drag
        const st = useProject.getState();
        const brushes: Brush[] = [
          ...st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean),
          ...st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id)).flatMap((e) => e.brushes ?? [])
        ];
        const bb = unionBBox(brushes);
        const axis = (d.face >> 1) as 0 | 1 | 2;
        if (bb && d.totals[axis] !== 0) {
          const onMax = (d.face & 1) !== 0;
          st.resizeSelected([{ axis, face: onMax ? bb.max[axis] : bb.min[axis], delta: d.totals[axis] }]);
        }
        return;
      }
      // commit a sim_radius ring resize (one store write per drag)
      if (ringDragRef.current) {
        const d = ringDragRef.current;
        ringDragRef.current = null;
        setRingDrag(null);
        controls.enabled = true;
        gizmoDragRef.current = true; // suppress the click that follows a ring drag
        useProject.getState().updateEntityField(d.id, "sim_radius", String(d.radius));
        return;
      }
      // D2 waypoint node drag: one store write per drag (snap applied live).
      // A stationary press falls through to the click logic below (select).
      if (wpDragRef.current) {
        const d = wpDragRef.current;
        wpDragRef.current = null;
        if (camRef.current) camRef.current.controls.enabled = true;
        if (!d.moved) {
          // fall through to click handling
        } else {
          const p = d.mesh.position;
          useProject.getState().moveWaypoint(d.id, [p.x, p.y, d.z]);
          return;
        }
      }
      terraLastRef.current = null;
      terraTargetRef.current = null;
      if (playingRef.current && !pausedRef.current) return;
      if (ev.button !== 0 || toolRef.current !== "box") return;
      const d = draftRef.current;
      draftRef.current = null;
      setDraft(null);
      if (!d) return;
      const stCut = useProject.getState();
      if (boxModeRef.current === "cut") {
        if (!d.cutTarget) return;
        const rect = cutRectFromDraft(d.plane, d.start, d.current, snapRef.current ? (v: number) => Math.round(v / SNAP) * SNAP : (v: number) => v);
        if (!rect) {
          stCut.showToast("Cut: drag a larger rectangle (min 8x8)");
          return;
        }
        const n = stCut.cutBrush(d.cutTarget, rect, cutModeRef.current);
        if (n > 0) stCut.showToast(cutModeRef.current === "in" ? `Cut In: kept 1 piece` : `Cut Out: ${n} pieces — hole punched through`);
        return;
      }
      const thick = Math.max(boxHRef.current, 8);
      let min: V3, max: V3;
      if (d.plane === "xy") {
        min = [Math.min(d.start[0], d.current[0]), Math.min(d.start[1], d.current[1]), d.fixed];
        max = [Math.max(d.start[0], d.current[0]), Math.max(d.start[1], d.current[1]), d.fixed + thick];
      } else if (d.plane === "xz") {
        min = [Math.min(d.start[0], d.current[0]), d.fixed, Math.min(d.start[2], d.current[2])];
        max = [Math.max(d.start[0], d.current[0]), d.fixed + thick, Math.max(d.start[2], d.current[2])];
      } else {
        min = [d.fixed, Math.min(d.start[1], d.current[1]), Math.min(d.start[2], d.current[2])];
        max = [d.fixed + thick, Math.max(d.start[1], d.current[1]), Math.max(d.start[2], d.current[2])];
      }
      try {
        const brush = createBoxBrush(min, max, paintRef.current ?? DEFAULT_PAINT_TEXTURE);
        const st = useProject.getState();
        if (!st.allowOverlap && st.wouldOverlap(brush)) {
          st.showToast("Blocked: overlaps existing geometry — tick Allow overlaps to paint it");
          return;
        }
        st.addWorldBrush(brush);
      } catch {
        /* degenerate drag — ignored, hint stays in the status bar */
      }
    };
    const onClick = (ev: MouseEvent) => {
      if (gizmoDragRef.current) { gizmoDragRef.current = false; return; }
      // Active (unpaused) sim: click (not drag) kills the NPC under the cursor.
      // Paused sim falls through to the edit tools below.
      if (playingRef.current && !pausedRef.current) {
        // click (not drag) kills the NPC under the cursor
        const dp = downPosRef.current;
        if (dp && Math.hypot(ev.clientX - dp.x, ev.clientY - dp.y) > 6) return;
        ray.setFromCamera(ndc(ev), camera);
        const hit = ray.intersectObjects([...npcMeshes.current.values()], true)[0];
        if (hit) {
          let o: THREE.Object3D | null = hit.object;
          while (o && !o.userData.entityId) o = o.parent;
          const id = o?.userData.entityId as string | undefined;
          if (id) killNpc(id);
        }
        return;
      }
      const t = toolRef.current;
      if (t === "terraform") {
        // Stationary click stamps once (drags already stamped in the move handler).
        const dp = downPosRef.current;
        if (!(dp && Math.hypot(ev.clientX - dp.x, ev.clientY - dp.y) > 6)) {
          const hit0t = dropHitFor(ev);
          if (hit0t) {
            terraStamp(hit0t.point, ev);
            terraLastRef.current = hit0t.point;
          }
        }
        return;
      }
      if (t === "box") return; // drag commits handle this tool
      // Place tool: click drops the armed entry, stays armed.
      // Copy tool: click stamps the picked-up clone, stays armed.
      // Select never places — it only ever selects.
      const st0 = useProject.getState();
      if ((t === "place" && st0.placeArmed) || (t === "copy" && st0.copyGhost)) {
        // A drag-stroke already dropped here — swallow the trailing click so a
        // sweep doesn't end with a duplicate drop. Select/Move/Box/Face never
        // consult this flag (their pointerdown above already cleared it).
        if (strokeSuppressClickRef.current && ev.button === 0) { strokeSuppressClickRef.current = false; return; }
        const dp = downPosRef.current;
        if (dp && Math.hypot(ev.clientX - dp.x, ev.clientY - dp.y) > 6) return;
        const hit0 = dropHitFor(ev);
        if (hit0) dropArmedAt(hit0, false);
        return;
      }
      ray.setFromCamera(ndc(ev), camera);
      const hit = ray.intersectObjects(pickables, false)[0];
      if (t === "face") {
        const tex = paintRef.current;
        if (!tex) {
          if (hit) useProject.getState().showToast("Arm a texture in Textures first — then click faces to paint");
          return;
        }
        // Resolve the face fresh at click time (never rely on stale hover):
        // the topmost pickable under the cursor decides the brush + plane.
        const ref = hit?.object.userData.brushRef as BrushRef | undefined;
        if (hit?.face && ref) {
          const brush = getBrush(useProject.getState().mapDoc, ref);
          const n = hit.face.normal;
          const plane = brush ? findFacePlane(brush, [n.x, n.y, n.z]) : -1;
          if (plane >= 0) {
            const h = { ref, plane };
            hoverRef.current = h;
            setHoverFace(h);
            const st = useProject.getState();
            const whole = (ev as MouseEvent).shiftKey;
            if (whole) {
              st.applyTextureToBrush(ref, tex);
            } else if (ref.kind === "world") st.updateWorldPlaneTexture(ref.index, plane, tex);
            else if (ref.kind === "entity" && ref.entityId) st.updatePlaneTexture(ref.entityId, ref.index, plane, tex);
            return;
          }
        }
        // Clicked empty space or degenerate normal: keep hover as-is.
        return;
      }
      // select tool (Ctrl/Cmd-click adds to the selection, click clears it)
      // Alt+click a spawn = Play Here: start the sim at that spawn (side kept).
      const additive = ev.ctrlKey || ev.metaKey;
      // D2 waypoint tool FIRST (before the empty-click bail): sky clicks
      // must still drop (grid plane), not just clear the selection.
      if (t === "waypoint") {
        const st = useProject.getState();
        const dp0 = downPosRef.current;
        if (dp0 && Math.hypot(ev.clientX - dp0.x, ev.clientY - dp0.y) > 6) return; // was a drag
        const wid = hit?.object.userData.waypointId as string | undefined;
        if (wid) {
          if (wpModeRef.current === "link") {
            const sel = st.selectedWaypoints;
            if (sel.length === 1 && sel[0] !== wid) {
              st.toggleWaypointLink(sel[0], wid, wpForceJumpRef.current);
              st.toggleWaypoint(wid, false); // chain: keep linking from here
            } else {
              st.toggleWaypoint(wid, additive);
            }
          } else {
            st.toggleWaypoint(wid, additive);
          }
          return;
        }
        // Empty space or sky: drop a node at feet (surface hit) or grid plane.
        const dh = dropHitFor(ev);
        const gp = dh ? dh.point : gridPlaneHit(ev);
        if (!gp) { if (!additive) st.clearSelection(); return; }
        const prev = st.selectedWaypoints.length === 1 ? st.selectedWaypoints[0] : null;
        const nid = st.addWaypoint([gp[0], gp[1], gp[2]]);
        if (nid && wpModeRef.current === "link" && prev) {
          st.toggleWaypointLink(prev, nid, wpForceJumpRef.current);
        }
        return;
      }
      if (!hit) { if (!additive) useProject.getState().clearSelection(); return; }
      // B2: clicking a room fill (sketch only) selects its bounding walls.
      const roomId = hit.object.userData.roomId as string | undefined;
      if (roomId && t === "select") {
        const st = useProject.getState();
        const room = roomsRef.current.find((r) => r.id === roomId);
        if (room) {
          if (!additive) st.clearSelection();
          for (const bi of room.brushIndices) st.toggleWorldBrush(bi, true);
          st.setActiveRoomId(room.id);
          return;
        }
      }
      const brushRef = hit.object.userData.brushRef as BrushRef | undefined;
      if (paintRef.current && brushRef && t === "select") {
        // legacy whole-brush paint only in select mode if a paint texture is armed — no: paint lives in face tool now
      }
      const id = hit.object.userData.entityId as string | undefined;
      if (id && ev.altKey) {
        const target = useProject.getState().mapDoc.entities.find((e) => e.id === id);
        if (target?.origin && target.classname.startsWith("info_player_")) {
          useProject.getState().simStartAt(target.origin);
          return;
        }
      }
      const patchRef = hit.object.userData.patchRef as PatchRef | undefined;
      if (patchRef?.kind === "worldPatch") useProject.getState().toggleWorldPatch(patchRef.index, additive);
      else if (id) useProject.getState().toggleSelected(id, additive);
      else if (brushRef?.kind === "world") useProject.getState().toggleWorldBrush(brushRef.index, additive);
      else if (!additive) useProject.getState().clearSelection();
    };
    // ---- Phase 5: context menu, double-click path insert, radius rings ----
    const insertAfterCorner = (cornerId: string) => {
      const st = useProject.getState();
      const c = st.mapDoc.entities.find((x) => x.id === cornerId);
      if (!c?.origin) return;
      const next = c.fields["target"]
        ? st.mapDoc.entities.find((x) => x.fields["targetname"] === c.fields["target"])
        : undefined;
      const mid: V3 = next?.origin
        ? [Math.round((c.origin[0] + next.origin[0]) / 2 / 8) * 8, Math.round((c.origin[1] + next.origin[1]) / 2 / 8) * 8, Math.round((c.origin[2] + next.origin[2]) / 2 / 8) * 8]
        : [c.origin[0] + 128, c.origin[1], c.origin[2]];
      const tn = uniqueStem(st.mapDoc.entities, "path");
      st.placeEntityWithFields("path_corner", mid, { targetname: tn, ...(c.fields["target"] ? { target: c.fields["target"] } : {}) });
      st.updateEntityField(cornerId, "target", tn);
    };

    const deleteCornerRewire = (cornerId: string) => {
      const st = useProject.getState();
      const c = st.mapDoc.entities.find((x) => x.id === cornerId);
      if (!c) return;
      const myTn = c.fields["targetname"];
      const myTarget = c.fields["target"];
      if (myTn) {
        const pred = st.mapDoc.entities.find((x) => x.fields["target"] === myTn);
        if (pred) st.updateEntityField(pred.id, "target", myTarget ?? "");
      }
      st.deleteEntity(cornerId);
    };

    const ensureTargetname = (ent: EntityInstance): string => {
      const st = useProject.getState();
      if (ent.fields["targetname"]) return ent.fields["targetname"];
      const tn = uniqueStem(st.mapDoc.entities, "link");
      st.updateEntityField(ent.id, "targetname", tn);
      return tn;
    };

    const patrolNearestRoute = (npcId: string) => {
      const st = useProject.getState();
      const npc = st.mapDoc.entities.find((x) => x.id === npcId);
      const o = npc?.origin;
      if (!o) return;
      let best: EntityInstance | null = null;
      let bd = 1500;
      for (const c of st.mapDoc.entities) {
        if (c.classname !== "path_corner" || !c.origin) continue;
        const d = Math.hypot(c.origin[0] - o[0], c.origin[1] - o[1], c.origin[2] - o[2]);
        if (d < bd) { bd = d; best = c; }
      }
      if (!best) return;
      const chain = traceChain(useProject.getState().mapDoc.entities, best.id);
      const head = chain.length ? chain[0] : best;
      let htn = head.fields["targetname"];
      if (!htn) {
        htn = uniqueStem(useProject.getState().mapDoc.entities, "path");
        useProject.getState().updateEntityField(head.id, "targetname", htn);
      }
      const s3 = useProject.getState();
      s3.updateEntityField(npcId, "sim_behavior", "patrol");
      s3.updateEntityField(npcId, "sim_path", htn);
    };

    const buildMenu = (ev: MouseEvent): CtxMenu | null => {
      const st = useProject.getState();
      const doc = st.mapDoc;
      ray.setFromCamera(ndc(ev), camera);
      const hit = ray.intersectObjects(pickables, false)[0];
      const id = hit?.object.userData.entityId as string | undefined;
      const brushRef = hit?.object.userData.brushRef as BrushRef | undefined;
      const items: CtxItem[] = [];
      if (id) {
        const e = doc.entities.find((x) => x.id === id);
        if (!e) return null;
        const def = getEntityDef(e.classname);
        const title = `${e.classname}${e.fields["targetname"] ? ` \u00b7 ${e.fields["targetname"]}` : ""}`;
        const isNpc = isNpcEntity(e);
        if (isNpc) {
          const sideKey = def?.keys.some((k) => k.name === "sim_side") ? "sim_side" : def?.keys.some((k) => k.name === "side") ? "side" : null;
          if (sideKey) {
            const cur = e.fields[sideKey] ?? "0";
            items.push({ label: `Side: Team 1${cur === "1" ? " \u2713" : ""}`, action: () => useProject.getState().updateEntityField(id, sideKey, "1") });
            items.push({ label: `Side: Team 2${cur === "2" ? " \u2713" : ""}`, action: () => useProject.getState().updateEntityField(id, sideKey, "2") });
            items.push({ label: `Side: unset${cur !== "1" && cur !== "2" ? " \u2713" : ""}`, action: () => useProject.getState().updateEntityField(id, sideKey, "0") });
          }
          items.push({ label: "Guard here", action: () => useProject.getState().updateEntityField(id, "sim_behavior", "guard") });
          const near = doc.entities.some((x) => x.classname === "path_corner" && x.origin && e.origin &&
            Math.hypot(x.origin[0] - e.origin[0], x.origin[1] - e.origin[1], x.origin[2] - e.origin[2]) < 1500);
          items.push({ label: "Patrol nearest route", disabled: !near, action: () => patrolNearestRoute(id) });
        }
        if (e.classname === "path_corner") {
          items.push({ label: "Select chain", action: () => { const s2 = useProject.getState(); s2.selectMultiple(traceChain(s2.mapDoc.entities, id).map((x) => x.id)); } });
          items.push({ label: "Insert corner after", action: () => insertAfterCorner(id) });
          items.push({ label: "Delete corner (rewire)", danger: true, action: () => deleteCornerRewire(id) });
        }
        if (e.classname.startsWith("trigger_") && def?.keys.some((k) => k.name === "teamuser")) {
          const cur = e.fields["teamuser"] ?? "0";
          items.push({ label: `Team user: Any${cur === "0" ? " \u2713" : ""}`, action: () => useProject.getState().updateEntityField(id, "teamuser", "0") });
          items.push({ label: `Team user: Team 1${cur === "1" ? " \u2713" : ""}`, action: () => useProject.getState().updateEntityField(id, "teamuser", "1") });
          items.push({ label: `Team user: Team 2${cur === "2" ? " \u2713" : ""}`, action: () => useProject.getState().updateEntityField(id, "teamuser", "2") });
        }
        // Cross-link: a lone selection gains this entity as its target (or patrol start).
        const selIds = st.selectedIds.filter((x) => x !== id);
        if (selIds.length === 1) {
          const sel = doc.entities.find((x) => x.id === selIds[0]);
          if (sel) {
            if (isNpcEntity(sel) && e.classname === "path_corner") {
              items.push({ label: `Set as patrol start for selected`, action: () => { const tn = ensureTargetname(e); const s2 = useProject.getState(); s2.updateEntityField(sel.id, "sim_behavior", "patrol"); s2.updateEntityField(sel.id, "sim_path", tn); } });
            } else if (!isNpcEntity(sel)) {
              items.push({ label: `Link selected here (target)`, action: () => { const tn = ensureTargetname(e); useProject.getState().updateEntityField(sel.id, "target", tn); } });
            }
          }
        }
        if (brushRef && hit?.face) {
          const brush = getBrush(doc, brushRef);
          const n = hit.face.normal;
          const plane = brush ? findFacePlane(brush, [n.x, n.y, n.z]) : -1;
          const tex = paintRef.current;
          if (tex && plane >= 0) {
            items.push({
              label: `Paint face (${tex.length > 40 ? tex.slice(0, 40) + "\u2026" : tex})`,
              action: () => { const s2 = useProject.getState(); if (brushRef.kind === "world") s2.updateWorldPlaneTexture(brushRef.index, plane, tex); else if (brushRef.entityId) s2.updatePlaneTexture(brushRef.entityId, brushRef.index, plane, tex); }
            });
            items.push({
              label: `Paint whole brush (${tex.length > 40 ? tex.slice(0, 40) + "\u2026" : tex})`,
              action: () => { const s2 = useProject.getState(); s2.applyTextureToBrush(brushRef, tex); }
            });
          } else if (plane >= 0) {
            items.push({ label: "Paint face \u2014 arm a texture in Textures first", disabled: true });
          }
        }
        return { x: ev.clientX, y: ev.clientY, title, items };
      }
      // Empty space: drop points from the face under the cursor, else the grid.
      const hit0 = dropHitFor(ev);
      const p = hit0?.point ?? null;
      const title = p ? `Empty (${p.map((v) => Math.round(v)).join(", ")})` : "Empty";
      if (p && hit0) {
        items.push({ label: "Place path_corner here", action: () => { const s2 = useProject.getState(); const tn = uniqueStem(s2.mapDoc.entities, "path"); s2.placeEntityWithFields("path_corner", p, { targetname: tn }); } });
        items.push({ label: "Place light here", action: () => useProject.getState().placeEntity("light", p) });
        if (st.selectedIds.length || st.selectedWorld.length) {
          const n = st.selectedIds.length + st.selectedWorld.length;
          items.push({ label: `Mirror-copy selection across X (${n})`, action: () => useProject.getState().mirrorSelection("x") });
          items.push({ label: `Mirror-copy selection across Y (${n})`, action: () => useProject.getState().mirrorSelection("y") });
        }
        if (st.placeArmed) {
          const kid = kitIdFromRef(st.placeArmed);
          const bid = brickIdFromRef(st.placeArmed);
          const gid = glassIdFromRef(st.placeArmed);
          const iid = iceIdFromRef(st.placeArmed);
          const mid = modelKeyFromRef(st.placeArmed);
          const stampId = stampIdFromRef(st.placeArmed);
          const stampName = stampId ? useProject.getState().stamps[stampId]?.name ?? stampId : null;
          items.push({
            label: kid ? `Drop ${kitDef(kid).label} here` : bid ? `Drop ${brickDef(bid).label} here${st.faceSnap && hit0.fromFace ? " (face-docked)" : ""}` : gid ? `Drop ${glassDef(gid).label} here${st.faceSnap && hit0.fromFace ? " (face-docked)" : ""}` : iid ? `Drop ${iceDef(iid).label} here${st.faceSnap && hit0.fromFace ? " (face-docked)" : ""}` : mid ? `Drop ${modelBasename(mid)} here (misc_model)` : stampName ? `Drop stamp "${stampName}" here` : `Drop ${st.placeArmed} here`,
            action: () => {
              const s2 = useProject.getState();
              if (kid) s2.placeKit(kid, p);
              else if (bid) {
                const def = brickDef(bid);
                // Same flush-dock as click/drag drops when Face snap is on.
                let at = p;
                if (s2.faceSnap && hit0.fromFace && hit0.normal) {
                  try {
                    const built = buildBrickBrushes(p, def, s2.paintTexture ?? def.texture, dropYawRef.current)
                      .map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b);
                    const u = unionContact(built);
                    if (u) {
                      const s = dockToFace(u, p, hit0.normal);
                      at = [Math.round((p[0] + s[0]) / 8) * 8, Math.round((p[1] + s[1]) / 8) * 8, Math.round((p[2] + s[2]) / 8) * 8] as V3;
                    }
                  } catch { /* fall back to centered */ }
                }
                s2.placeBrick(def, at, s2.paintTexture ?? def.texture, dropYawRef.current);
              }
              else if (gid) {
                const def = glassDef(gid);
                let at = p;
                if (s2.faceSnap && hit0.fromFace && hit0.normal) {
                  try {
                    const bb = brushContactBox(buildGlassBrush(p, def, s2.paintTexture ?? def.texture, dropYawRef.current));
                    if (bb) {
                      const s = dockToFace(bb, p, hit0.normal);
                      at = [Math.round((p[0] + s[0]) / 8) * 8, Math.round((p[1] + s[1]) / 8) * 8, Math.round((p[2] + s[2]) / 8) * 8] as V3;
                    }
                  } catch { /* fall back to centered */ }
                }
                s2.placeGlass(def, at, s2.paintTexture ?? def.texture, dropYawRef.current);
              }
              else if (iid) {
                const def = iceDef(iid);
                let at = p;
                if (s2.faceSnap && hit0.fromFace && hit0.normal) {
                  try {
                    const bb = brushContactBox(buildIceBrush(p, def, s2.paintTexture ?? def.texture, dropYawRef.current));
                    if (bb) {
                      const s = dockToFace(bb, p, hit0.normal);
                      at = [Math.round((p[0] + s[0]) / 8) * 8, Math.round((p[1] + s[1]) / 8) * 8, Math.round((p[2] + s[2]) / 8) * 8] as V3;
                    }
                  } catch { /* fall back to centered */ }
                }
                s2.placeIce(def, at, s2.paintTexture ?? def.texture, dropYawRef.current);
              }
              else if (mid) s2.placeEntityWithFields(MODEL_DROP_CLASSNAME, p, { model: mid });
              else if (stampId) s2.placeStamp(stampId, p, dropYawRef.current);
              else if (s2.placeArmed) s2.placeEntity(s2.placeArmed, p);
            }
          });
        }
        if (st.copyGhost) {
          const n = st.copyGhost.entities.length + st.copyGhost.worldBrushes.length;
          items.push({ label: `Stamp copy here (${n})`, action: () => useProject.getState().stampCopy(p, dropYawRef.current) });
        }
      }
      return { x: ev.clientX, y: ev.clientY, title, items };
    };

    const onContextMenu = (ev: MouseEvent) => {
      ev.preventDefault();
      const dp = downPosRef.current;
      if (dp && Math.hypot(ev.clientX - dp.x, ev.clientY - dp.y) > 6) return; // was an orbit drag
      const st = useProject.getState();
      if (st.sim.playing && !st.sim.paused) return; // no editing menu mid-play
      const m = buildMenu(ev);
      if (m && m.items.length) openMenu(m); else closeMenu();
    };

    const onDoubleClick = (ev: MouseEvent) => {
      const st = useProject.getState();
      if (st.sim.playing && !st.sim.paused) return;
      if (toolRef.current !== "select" || st.placeArmed) return;
      const p = dropPointFor(ev);
      if (!p) return;
      let best: { ch: EntityInstance[]; index: number; point: V3 } | null = null;
      let bestDist = Infinity;
      for (const ch of allChains(st.mapDoc.entities)) {
        const h = nearestSegment(chainPoints(ch), p);
        if (h && h.dist < bestDist) { bestDist = h.dist; best = { ch, index: h.index, point: h.point }; }
      }
      if (!best || bestDist > 128) return;
      const prev = best.ch[best.index];
      const prevTarget = prev.fields["target"];
      const tn = uniqueStem(st.mapDoc.entities, "path");
      const sp: V3 = [Math.round(best.point[0] / 8) * 8, Math.round(best.point[1] / 8) * 8, Math.round(best.point[2] / 8) * 8];
      st.placeEntityWithFields("path_corner", sp, { targetname: tn, ...(prevTarget ? { target: prevTarget } : {}) });
      st.updateEntityField(prev.id, "target", tn);
    };

    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("click", onClick);
    dom.addEventListener("contextmenu", onContextMenu);
    dom.addEventListener("dblclick", onDoubleClick);

    // Async texture preview: dominant texture per brush, box-projected UVs.
    if (textured.length) {
      (async () => {
        for (const mesh of textured) {
          if (!alive) return;
          const key = mesh.userData.texKey as string;
          try {
            const cacheKey = key.toLowerCase();
            let tex = texCache.get(cacheKey);
            if (!tex) {
              const url = await getThumbnailUrl(key);
              if (!url || !alive) continue;
              tex = await texLoader.loadAsync(url);
              tex.colorSpace = THREE.SRGBColorSpace;
              tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
              texCache.set(cacheKey, tex);
            }
            if (!alive) continue;
            const geo = mesh.geometry as THREE.BufferGeometry;
            if (!geo.getAttribute("uv")) applyBoxUVs(geo);
            const mat = mesh.material as THREE.MeshLambertMaterial;
            mat.map = tex;
            mat.color.set(0xffffff);
            mat.needsUpdate = true;
          } catch {
            /* keep flat color when the texture can't load */
          }
        }
      })();
    }

    // Phase-1 move gizmo (select tool, idle): TransformControls on a proxy at the
    // selection center. Drags preview a snapped delta in the status bar; the store
    // commits once on release so the scene rebuilds exactly once per move.
    let gizmo: TransformControls | null = null;
    let gizmoProxy: THREE.Object3D | null = null;
    let gizmoHelper: THREE.Object3D | null = null;
    let gizmoStart: THREE.Vector3 | null = null;
    const selIds = [...selectedSetRef.current];
    const wsel = [...selectedWorldRef.current];
    // Move tool owns the gizmo (Select never moves anything). Entities and world
    // brushes share one anchor so mixed selections move together.
    // Phase-4 pause: the sim is frozen but the map is editable — gizmo stays up.
    const anchorPts: V3[] = [];
    for (const sid of selIds) {
      const ent = mapDoc.entities.find((x) => x.id === sid);
      const a = ent ? entityAnchor(ent) : null;
      if (a) anchorPts.push(a);
    }
    for (const wi of wsel) {
      const b = mapDoc.worldBrushes[wi];
      const c = b ? brushCentroid(b) : null;
      if (c) anchorPts.push(c);
    }
    for (const pi of selectedPatchesRef.current) {
      const pp = (mapDoc.worldPatches ?? [])[pi];
      if (pp) anchorPts.push(patchCentroid(pp));
    }
    const anchor = toolRef.current === "move" && anchorPts.length > 0 && (!playingRef.current || pausedRef.current)
      ? [anchorPts.reduce((s, p) => s + p[0], 0) / anchorPts.length, anchorPts.reduce((s, p) => s + p[1], 0) / anchorPts.length, anchorPts.reduce((s, p) => s + p[2], 0) / anchorPts.length] as V3
      : null;
    if (anchor) {
      try {
        gizmoProxy = new THREE.Object3D();
        gizmoProxy.position.set(anchor[0], anchor[1], anchor[2]);
        scene.add(gizmoProxy);
        const proxy = gizmoProxy as THREE.Object3D;
        gizmo = new TransformControls(camera, renderer.domElement);
        gizmo.setMode("translate");
        gizmo.setSize(0.9);
        try { gizmo.setTranslationSnap(snapRef.current ? SNAP : null); } catch { /* older three — ignore */ }
        try { gizmo.setSpace("world"); } catch { /* ignore */ }
        const helper = (gizmo as unknown as { getHelper?: () => THREE.Object3D }).getHelper?.();
        if (helper) { gizmoHelper = helper; scene.add(helper); }
        else scene.add(gizmo as unknown as THREE.Object3D);
        gizmo.attach(proxy);
        gizmo.addEventListener("dragging-changed", (ev) => {
          const v = (ev as unknown as { value: boolean }).value;
          controls.enabled = !v;
          if (v) { gizmoDragRef.current = true; gizmoStart = proxy.position.clone(); }
          else setDragDelta(null);
        });
        gizmo.addEventListener("objectChange", () => {
          if (!gizmoStart) return;
          const s = snapRef.current;
          const raw: GizmoV3 = [
            proxy.position.x - gizmoStart.x,
            proxy.position.y - gizmoStart.y,
            proxy.position.z - gizmoStart.z
          ];
          setDragDelta([snapValue(raw[0], SNAP, s), snapValue(raw[1], SNAP, s), snapValue(raw[2], SNAP, s)]);
        });
        gizmo.addEventListener("mouseUp", () => {
          if (!gizmoStart) return;
          const s = snapRef.current;
          const delta: GizmoV3 = [
            snapValue(proxy.position.x - gizmoStart.x, SNAP, s),
            snapValue(proxy.position.y - gizmoStart.y, SNAP, s),
            snapValue(proxy.position.z - gizmoStart.z, SNAP, s)
          ];
          // Re-seat the proxy on the snapped point so chained drags stay gridded.
          proxy.position.set(gizmoStart.x + delta[0], gizmoStart.y + delta[1], gizmoStart.z + delta[2]);
          gizmoStart = proxy.position.clone();
          setDragDelta(null);
          if (delta[0] || delta[1] || delta[2]) useProject.getState().moveSelected(delta);
        });
      } catch {
        gizmo = null; gizmoProxy = null; gizmoHelper = null;
      }
    }

    const resize = () => {
      const w = el.clientWidth || 640, h = el.clientHeight || 480;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    window.addEventListener("resize", resize);
    // The drawer opens/closes above this canvas without any window resize —
    // without this, the buffer keeps its mount-time size and overlaps the UI.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => resize()) : null;
    if (ro) ro.observe(el);
    // Arrow-key pan (edit mode only): held keys slide camera + orbit target
    // together, camera-relative on the ground plane. Never types, never plays.
    const panKeys = new Set<string>();
    let panFast = false;
    const isTypingTarget = (t: EventTarget | null) => {
      const tag = (t as HTMLElement | null)?.tagName;
      return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
    };
    const onPanDown = (ev: KeyboardEvent) => {
      if (ev.key === "Shift") { panFast = true; return; }
      if (!ev.key.startsWith("Arrow")) return;
      if (isTypingTarget(ev.target) || (playingRef.current && !pausedRef.current)) return;
      ev.preventDefault();
      panKeys.add(ev.key);
      panFast = ev.shiftKey;
    };
    const onPanUp = (ev: KeyboardEvent) => {
      if (ev.key.startsWith("Arrow")) panKeys.delete(ev.key);
      if (ev.key === "Shift") panFast = false;
    };
    const onPanBlur = () => { panKeys.clear(); panFast = false; };
    window.addEventListener("keydown", onPanDown);
    window.addEventListener("keyup", onPanUp);
    window.addEventListener("blur", onPanBlur);
    // Yaw handle: hold R (+ wheel) while placing/copying to rotate the drop
    // in 30° stops. Captures on the mount so OrbitControls never sees the zoom.
    const onRotDown = (ev: KeyboardEvent) => {
      if (ev.key.length !== 1 || ev.key.toLowerCase() !== getRotateKey()) return;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (isTypingTarget(ev.target) || (playingRef.current && !pausedRef.current)) return;
      rotateHeldRef.current = true;
    };
    const onRotUp = (ev: KeyboardEvent) => {
      if (ev.key.length === 1 && ev.key.toLowerCase() === getRotateKey()) rotateHeldRef.current = false;
    };
    const onRotBlur = () => { rotateHeldRef.current = false; };
    window.addEventListener("keydown", onRotDown);
    window.addEventListener("keyup", onRotUp);
    window.addEventListener("blur", onRotBlur);
    const onWheelRotate = (ev: WheelEvent) => {
      if (rotateHeldRef.current) {
        const st = useProject.getState();
        const placing = toolRef.current === "place" && st.placeArmed;
        const copying = toolRef.current === "copy" && st.copyGhost;
        if (!placing && !copying) return;
        ev.preventDefault();
        ev.stopPropagation();
        const step = ev.deltaY > 0 ? 30 : -30;
        setDropYaw((y) => (((y + step) % 360) + 360) % 360);
        return;
      }
      // Box build: wheel while dragging a rect grows/shrinks the extrusion live.
      if (toolRef.current === "box" && boxModeRef.current === "build" && draftRef.current) {
        ev.preventDefault();
        ev.stopPropagation();
        const step = ev.deltaY > 0 ? -8 : 8;
        setBoxH((h) => Math.max(8, h + step));
      }
    };
    el.addEventListener("wheel", onWheelRotate, { capture: true, passive: false });
    let raf = 0;
    let lastT = performance.now();
    let statTick = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastT) / 1000);
      lastT = now;
      if (panKeys.size && !(playingRef.current && !pausedRef.current)) {
        const fwd: GizmoV3 = [controls.target.x - camera.position.x, controls.target.y - camera.position.y, controls.target.z - camera.position.z];
        const mv = panOffset(fwd, panKeys, camera.position.distanceTo(controls.target), dt, panFast);
        if (mv[0] || mv[1]) {
          controls.target.x += mv[0];
          controls.target.y += mv[1];
          camera.position.x += mv[0];
          camera.position.y += mv[1];
        }
      }
      controls.update();
      renderer.render(scene, camera);
      // 2D plan inset: same scene through the top-down ortho camera, scissored
      // into the bottom-right corner (matches the PLAN overlay div). Follows
      // the orbit target so panning the main view pans the plan.
      if (planInsetRef.current) {
        const sz = new THREE.Vector2();
        renderer.getSize(sz);
        const half = planHalfRef.current;
        topCam.left = -half;
        topCam.right = half;
        topCam.top = half;
        topCam.bottom = -half;
        topCam.updateProjectionMatrix();
        const t = controls.target;
        topCam.position.set(t.x, t.y, t.z + 2000);
        topCam.up.set(0, 1, 0);
        topCam.lookAt(t.x, t.y, t.z);
        const r = planInsetRect(sz.x, sz.y, PLAN_PX);
        renderer.setScissorTest(true);
        renderer.setScissor(r.x, r.y, r.w, r.h);
        renderer.setViewport(r.x, r.y, r.w, r.h);
        renderer.render(scene, topCam);
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, sz.x, sz.y);
      }
      // C2 bookmark feed: publish the live orbit pose (~6Hz) so bookmark
      // saves capture where the mapper actually is, not the last jump.
      if (statTick % 10 === 0) {
        reportCameraPose(
          [camera.position.x, camera.position.y, camera.position.z],
          [controls.target.x, controls.target.y, controls.target.z]
        );
      }
      // GL object census (~1 Hz, only on change): turns "feels slow" / driver resets into a number.
      if (++statTick % 60 === 0) {
        try {
          const info = renderer.info;
          const cur = useProject.getState().glStats;
          const next = { programs: info.programs?.length ?? 0, geometries: info.memory.geometries, textures: info.memory.textures };
          if (!cur || cur.programs !== next.programs || cur.geometries !== next.geometries || cur.textures !== next.textures) {
            useProject.getState().setGlStats(next);
          }
        } catch { /* diagnostic only */ }
      }
    };
    loop();
    return () => {
      alive = false;
      // Stash the live view for the next setup: it cannot read camRef back
      // (nulled below) yet must resume exactly where the mapper left it.
      lastViewRef.current = {
        pos: camera.position.toArray() as [number, number, number],
        tgt: controls.target.toArray() as [number, number, number]
      };
      camRef.current = null;
      sceneRef.current = null;
      hlRef.current = [];
      cancelAnimationFrame(raf);
      if (gizmo) {
        try { gizmo.detach(); } catch { /* ignore */ }
        try { (gizmo as unknown as { dispose?: () => void }).dispose?.(); } catch { /* ignore */ }
      }
      if (gizmoHelper) scene.remove(gizmoHelper);
      else if (gizmo) scene.remove(gizmo as unknown as THREE.Object3D);
      if (gizmoProxy) scene.remove(gizmoProxy);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onPanDown);
      window.removeEventListener("keyup", onPanUp);
      window.removeEventListener("blur", onPanBlur);
      window.removeEventListener("keydown", onRotDown);
      window.removeEventListener("keyup", onRotUp);
      window.removeEventListener("blur", onRotBlur);
      el.removeEventListener("wheel", onWheelRotate, { capture: true });
      if (ro) ro.disconnect();
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("click", onClick);
      dom.removeEventListener("contextmenu", onContextMenu);
      dom.removeEventListener("dblclick", onDoubleClick);
      try { controls.dispose(); } catch { /* OrbitControls listeners must not pile up */ }
      // Deep-dispose the discarded scene (geometries, materials, own-flagged
      // maps). Shared/index-cached textures survive — their caches own them.
      disposeObject(scene);
    };
    // Rebuild on doc/texture/layer/snap/mode changes, or explicit re-fit.
    // Selection + view tint deliberately excluded: the highlight effect below
    // recolors the registry in place, so clicks and tint picks never pay for
    // a full geometry rebuild. Draft + hover are excluded the same way.
    // selectedIdsKey (sorted join) keeps the dep stable across array identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapDoc, showTextures, layers, assetVersion, viewSeq, snap, camMode, showEnv, modelTick, xray, tintInTextured, sketch, rooms]);

  // Selection + view-tint highlight: recolor the registry in place (fill +
  // wire + NPC emissive). Same rules as the scene build (blue selection,
  // tinted edges only when tint-in-textured is ON, black otherwise), applied
  // without touching geometry — this is what makes click-select and tint picks cheap.
  useEffect(() => {
    const st = useProject.getState();
    const selW = new Set(st.selectedWorld);
    const selP = new Set(st.selectedPatches);
    const selE = new Set(st.selectedIds);
    const tINT = st.tintInTextured;
    const sketchOn = st.sketch;
    const tintForWorld = (i: number): number =>
      worldBaseColor({ showTextures, tintInTextured: tINT, tint: st.brushTint[i] as string | null | undefined, sketch: sketchOn });
    const edgeForWorld = (i: number, selected: boolean): number =>
      worldEdgeColor({ showTextures, tintInTextured: tINT, tint: st.brushTint[i] as string | null | undefined, selected, sketch: sketchOn });
    const tintForEntity = (id: string): number => {
      const e = st.mapDoc.entities.find((x) => x.id === id);
      if (!e) return 0xffffff;
      if (e.brushes?.some((b) => b.planes.some((p) => p.texture === "system/trigger"))) return 0x22c55e;
      const [r, g, b] = entityColor(e.classname, e.fields["side"]);
      return new THREE.Color(r, g, b).getHex();
    };
    for (const r of hlRef.current) {
      const fm = r.fill.material as THREE.MeshLambertMaterial;
      if (r.patchRef) {
        const selected = r.patchRef.kind === "worldPatch" ? selP.has(r.patchRef.index) : r.entityId != null && selE.has(r.entityId);
        const tint = r.patchRef.kind === "worldPatch" ? 0x8f8574 : r.entityId != null ? tintForEntity(r.entityId) : 0xffffff;
        fm.color.setHex(selected ? SELECTION_BLUE : tint);
        if (r.ctrl) r.ctrl.visible = selected || r.ctrl.userData.always === true;
        continue;
      }
      if (r.npcId) {
        fm.emissive.setHex(selE.has(r.npcId) ? 0x1e40af : 0x000000);
        continue;
      }
      const selected = r.brushRef?.kind === "world" ? selW.has(r.brushRef.index) : r.entityId != null && selE.has(r.entityId);
      const tint = r.brushRef?.kind === "world" ? tintForWorld(r.brushRef.index) : r.entityId != null ? tintForEntity(r.entityId) : 0xffffff;
      fm.color.setHex(selected ? SELECTION_BLUE : tint);
      if (r.wire) {
        const edge = r.brushRef?.kind === "world" && !selected
          ? edgeForWorld(r.brushRef.index, false)
          : selected ? SELECTION_BLUE : r.edged && showTextures ? tint : 0x000000;
        // Sketch keeps ink wires here too (world edge already resolved to
        // ink; entity volumes keep their fills with ink wires, blue selected).
        (r.wire.material as THREE.MeshBasicMaterial).color.setHex(
          sketchOn
            ? selected ? SELECTION_BLUE : r.brushRef?.kind === "world" ? edge : SKETCH_INK
            : r.edged && showTextures ? edge : 0x000000);
      }
    }
  }, [selectedIdsKey, selectedWorldKey, selectedPatchesKey, brushTintKey, showTextures, tintInTextured, sketch]);

  // B3 active-room outline: bbox rectangle at floor+2, no scene rebuild —
  // this effect alone adds/removes one LineSegments on room pick.
  useEffect(() => {
    const scene = sceneRef.current;
    if (outlineRef.current) {
      try {
        scene?.remove(outlineRef.current);
        outlineRef.current.geometry.dispose();
        (outlineRef.current.material as THREE.Material).dispose();
      } catch { /* already gone with a rebuilt scene */ }
      outlineRef.current = null;
    }
    if (!scene || !sketch) return;
    const active = rooms.find((r) => r.id === activeRoomId);
    if (!active) return;
    const b = active.bbox, z = active.floorZ + 2;
    const og = new THREE.BufferGeometry();
    og.setAttribute("position", new THREE.Float32BufferAttribute([
      b.minX, b.minY, z, b.maxX, b.minY, z,
      b.maxX, b.minY, z, b.maxX, b.maxY, z,
      b.maxX, b.maxY, z, b.minX, b.maxY, z,
      b.minX, b.maxY, z, b.minX, b.minY, z,
    ], 3));
    const lines = new THREE.LineSegments(og, new THREE.LineBasicMaterial({ color: SELECTION_BLUE }));
    outlineRef.current = lines;
    scene.add(lines);
    return () => {
      try {
        sceneRef.current?.remove(lines);
        og.dispose();
        (lines.material as THREE.Material).dispose();
      } catch { /* scene already rebuilt */ }
      if (outlineRef.current === lines) outlineRef.current = null;
    };
  }, [activeRoomId, rooms, sketch]);

  // F2 BSP reference ghost: face soup from the loaded .bsp, depth-tested
  // wireframe that never enters pickables (not clickable, invisible to the
  // click-eater audit). Entity markers deferred (see plan).
  useEffect(() => {
    const scene = sceneRef.current;
    if (bspGhostRef.current) {
      try {
        scene?.remove(bspGhostRef.current);
        bspGhostRef.current.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry.dispose();
            (m.material as THREE.Material).dispose();
          }
        });
      } catch { /* already gone with a rebuilt scene */ }
      bspGhostRef.current = null;
    }
    if (!scene || !bspRef || !(layers.bspref?.visible ?? false)) return;
    const parsed = parseBsp(bspRef.data);
    if (!parsed.ok) {
      useProject.getState().showToast(`BSP "${bspRef.name}" unreadable: ${parsed.error.message}`);
      return;
    }
    if (!parsed.mesh.triangles) return;
    const group = new THREE.Group();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(parsed.mesh.positions, 3));
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ color: BSP_GHOST_COLOR, wireframe: true, transparent: true, opacity: 0.45 })
    );
    group.add(mesh);
    scene.add(group);
    bspGhostRef.current = group;
    return () => {
      try {
        sceneRef.current?.remove(group);
        geo.dispose();
        (mesh.material as THREE.Material).dispose();
      } catch { /* scene already rebuilt */ }
      if (bspGhostRef.current === group) bspGhostRef.current = null;
    };
  }, [bspRef, layers, mapDoc]);

  // D2 waypoint highlight: recolor node meshes in place on selection change
  // (same no-rebuild rule as the entity highlight pass above).
  useEffect(() => {
    const st = useProject.getState();
    const sel = new Set(st.selectedWaypoints);
    const orphans = waypointOrphans(st.mapDoc.waypoints.nodes);
    for (const [id, mesh] of wpMeshes.current) {
      (mesh.material as THREE.MeshBasicMaterial).color.setHex(
        sel.has(id) ? SELECTION_BLUE : orphans.has(id) ? WP_ORPHAN_COLOR : WP_COLOR
      );
    }
  }, [wpSelKey, mapDoc]);

  // Build ghost: translucent draft box, follows the drag on any plane.
  // Cut mode: flat rect outline on the picked face plane (green = In keep,
  // orange = Out remove).
  useEffect(() => {
    const scene = sceneRef.current;
    if (ghostRef.current) {
      scene?.remove(ghostRef.current);
      ghostRef.current.geometry.dispose();
      (ghostRef.current.material as THREE.Material).dispose();
      ghostRef.current = null;
    }
    if (draft && scene) {
      if (boxMode === "cut") {
        let w = 0, h = 0;
        let center: V3 | null = null;
        let rot: [number, number, number] = [0, 0, 0];
        if (draft.plane === "xy") {
          w = Math.abs(draft.current[0] - draft.start[0]);
          h = Math.abs(draft.current[1] - draft.start[1]);
          if (w > 0 && h > 0) center = [(draft.start[0] + draft.current[0]) / 2, (draft.start[1] + draft.current[1]) / 2, draft.fixed + 0.5];
        } else if (draft.plane === "xz") {
          w = Math.abs(draft.current[0] - draft.start[0]);
          h = Math.abs(draft.current[2] - draft.start[2]);
          if (w > 0 && h > 0) {
            center = [(draft.start[0] + draft.current[0]) / 2, draft.fixed + 0.5, (draft.start[2] + draft.current[2]) / 2];
            rot = [Math.PI / 2, 0, 0];
          }
        } else {
          w = Math.abs(draft.current[1] - draft.start[1]);
          h = Math.abs(draft.current[2] - draft.start[2]);
          if (w > 0 && h > 0) {
            center = [draft.fixed + 0.5, (draft.start[1] + draft.current[1]) / 2, (draft.start[2] + draft.current[2]) / 2];
            rot = [0, Math.PI / 2, 0];
          }
        }
        if (center && w > 0 && h > 0) {
          const valid = w >= 8 && h >= 8;
          const mesh = new THREE.Mesh(
            new THREE.PlaneGeometry(w, h),
            new THREE.MeshBasicMaterial({
              color: !valid ? 0xef4444 : cutMode === "in" ? 0x4ade80 : 0xfb923c,
              wireframe: true, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthTest: false
            })
          );
          mesh.position.set(center[0], center[1], center[2]);
          mesh.rotation.set(rot[0], rot[1], rot[2]);
          mesh.renderOrder = 999;
          scene.add(mesh);
          ghostRef.current = mesh;
        }
      } else {
        const thick = boxH;
        let size: V3 | null = null;
        let center: V3 | null = null;
      if (draft.plane === "xy") {
        const w = Math.abs(draft.current[0] - draft.start[0]);
        const d = Math.abs(draft.current[1] - draft.start[1]);
        if (w > 0 && d > 0) {
          size = [w, d, thick];
          center = [(draft.start[0] + draft.current[0]) / 2, (draft.start[1] + draft.current[1]) / 2, draft.fixed + thick / 2];
        }
      } else if (draft.plane === "xz") {
        const w = Math.abs(draft.current[0] - draft.start[0]);
        const h = Math.abs(draft.current[2] - draft.start[2]);
        if (w > 0 && h > 0) {
          size = [w, thick, h];
          center = [(draft.start[0] + draft.current[0]) / 2, draft.fixed + thick / 2, (draft.start[2] + draft.current[2]) / 2];
        }
      } else {
        const d = Math.abs(draft.current[1] - draft.start[1]);
        const h = Math.abs(draft.current[2] - draft.start[2]);
        if (d > 0 && h > 0) {
          size = [thick, d, h];
          center = [draft.fixed + thick / 2, (draft.start[1] + draft.current[1]) / 2, (draft.start[2] + draft.current[2]) / 2];
        }
      }
      if (size && center) {
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(size[0], size[1], size[2]),
          new THREE.MeshBasicMaterial({ color: 0x4ade80, wireframe: true, transparent: true, opacity: 0.9 })
        );
        mesh.position.set(center[0], center[1], center[2]);
        scene.add(mesh);
        ghostRef.current = mesh;
      }
      }
    }
    return () => {
      if (ghostRef.current && sceneRef.current) {
        sceneRef.current.remove(ghostRef.current);
        ghostRef.current.geometry.dispose();
        (ghostRef.current.material as THREE.Material).dispose();
        ghostRef.current = null;
      }
    };
  }, [draft, boxH, boxMode, cutMode]);

  // Face highlight: exact hovered polygon in accent blue.
  useEffect(() => {
    const scene = sceneRef.current;
    if (hiRef.current) {
      scene?.remove(hiRef.current);
      hiRef.current.geometry.dispose();
      (hiRef.current.material as THREE.Material).dispose();
      hiRef.current = null;
    }
    if (hoverFace && scene) {
      const brush = getBrush(mapDoc, hoverFace.ref);
      const poly = brush ? facePolygon(brush, hoverFace.plane) : null;
      if (poly && poly.length >= 3) {
        const tris: number[] = [];
        for (let i = 1; i < poly.length - 1; i++) tris.push(...poly[0], ...poly[i], ...poly[i + 1]);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(tris, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
        scene.add(mesh);
        hiRef.current = mesh;
      }
    }
    return () => {
      if (hiRef.current && sceneRef.current) {
        sceneRef.current.remove(hiRef.current);
        hiRef.current.geometry.dispose();
        (hiRef.current.material as THREE.Material).dispose();
        hiRef.current = null;
      }
    };
  }, [hoverFace, mapDoc]);

  // Patrol-chain overlay: dashed route + node handles for the selection.
  // Read-only preview — edits go through corner selection (gizmo), dbl-click
  // insert, and the context menu, so no format change is needed anywhere.
  useEffect(() => {
    const scene = sceneRef.current;
    if (pathGroupRef.current) {
      const old = pathGroupRef.current;
      scene?.remove(old);
      old.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mt = m.material as THREE.Material | undefined;
        if (mt) mt.dispose();
      });
      pathGroupRef.current = null;
    }
    const show = (tool === "select" || tool === "move") && (!playing || paused) && scene;
    if (!show || !scene) return;
    const st = useProject.getState();
    const seen = new Set<string>();
    const chains: EntityInstance[][] = [];
    for (const sid of selectedIds) {
      const e = st.mapDoc.entities.find((x) => x.id === sid);
      if (!e) continue;
      let ch: EntityInstance[] = [];
      if (e.classname === "path_corner") ch = traceChain(st.mapDoc.entities, e.id);
      else if (isNpcEntity(e) && (e.fields["sim_behavior"] || "guard") === "patrol" && e.fields["sim_path"]) {
        ch = chainFrom(st.mapDoc.entities, e.fields["sim_path"]);
      }
      const key = ch.map((x) => x.id).join(",");
      if (ch.length && !seen.has(key)) { seen.add(key); chains.push(ch); }
    }
    if (!chains.length) return;
    const grp = new THREE.Group();
    for (const ch of chains) {
      const pts = chainPoints(ch).filter((q): q is V3 => !!q);
      if (pts.length >= 2) {
        const geo = new THREE.BufferGeometry().setFromPoints(pts.map((q) => new THREE.Vector3(q[0], q[1], q[2])));
        const line = new THREE.Line(geo, new THREE.LineDashedMaterial({ color: 0x22d3ee, dashSize: 12, gapSize: 8, transparent: true, opacity: 0.9 }));
        line.computeLineDistances();
        grp.add(line);
      }
      pts.forEach((q, i) => {
        const dot = new THREE.Mesh(
          new THREE.SphereGeometry(10, 12, 12),
          new THREE.MeshBasicMaterial({ color: i === 0 ? 0x4ade80 : 0x22d3ee, depthTest: false, transparent: true, opacity: 0.9 }));
        dot.position.set(q[0], q[1], q[2]);
        dot.renderOrder = 998;
        grp.add(dot);
      });
    }
    scene.add(grp);
    pathGroupRef.current = grp;
    return () => {
      if (pathGroupRef.current && sceneRef.current) {
        sceneRef.current.remove(pathGroupRef.current);
        pathGroupRef.current = null;
      }
    };
  }, [selectedIds, mapDoc, tool, playing, paused]);

  // sim_radius ring overlay: one flat ring per selected NPC (draggable to resize).
  useEffect(() => {
    const scene = sceneRef.current;
    if (ringGroupRef.current) {
      const old = ringGroupRef.current;
      scene?.remove(old);
      old.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
        const mt = m.material as THREE.Material | undefined;
        if (mt) mt.dispose();
      });
      ringGroupRef.current = null;
    }
    ringMeshes.current.clear();
    const show = (tool === "select" || tool === "move") && (!playing || paused) && scene;
    if (!show || !scene) return;
    const st = useProject.getState();
    const grp = new THREE.Group();
    for (const sid of selectedIds) {
      const e = st.mapDoc.entities.find((x) => x.id === sid);
      if (!e || !isNpcEntity(e) || !e.origin) continue;
      const r = ringDrag && ringDrag.id === sid ? ringDrag.radius
        : Math.max(32, Math.round((parseFloat(e.fields["sim_radius"] ?? "") || 256) / 8) * 8);
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(Math.max(4, r - 3), r + 3, 64),
        new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(e.origin[0], e.origin[1], e.origin[2] + 2);
      mesh.renderOrder = 997;
      mesh.userData.npcId = sid;
      ringMeshes.current.set(sid, mesh);
      grp.add(mesh);
    }
    if (grp.children.length) {
      scene.add(grp);
      ringGroupRef.current = grp;
    }
    return () => {
      if (ringGroupRef.current && sceneRef.current) {
        sceneRef.current.remove(ringGroupRef.current);
        ringGroupRef.current = null;
      }
      ringMeshes.current.clear();
    };
  }, [selectedIds, mapDoc, tool, playing, paused, ringDrag]);

  // Corner + face resize handles (Move tool): orange corner spheres resize
  // against that corner's faces (axis-locked unless Shift is held); diamonds
  // on the bbox faces move ONE face along its normal. Dragging either shows a
  // ghost outline of the result.
  useEffect(() => {
    const scene = sceneRef.current;
    if (cornerGroupRef.current) {
      const old = cornerGroupRef.current;
      scene?.remove(old);
      old.traverse((o) => {
        const m = o as THREE.Mesh | THREE.LineSegments;
        if ((m as THREE.Mesh).geometry) (m as THREE.Mesh).geometry.dispose();
        const mt = (m as THREE.Mesh).material as THREE.Material | undefined;
        if (mt) mt.dispose();
      });
      cornerGroupRef.current = null;
    }
    cornerMeshes.current.clear();
    faceMeshes.current.clear();
    const show = tool === "move" && (!playing || paused) && scene;
    if (!show || !scene) return;
    const st = useProject.getState();
    const brushes: Brush[] = [
      ...st.selectedWorld.map((i) => st.mapDoc.worldBrushes[i]).filter(Boolean),
      ...st.mapDoc.entities.filter((e) => st.selectedIds.includes(e.id)).flatMap((e) => e.brushes ?? [])
    ];
    const bb = unionBBox(brushes);
    if (!bb) return;
    const grp = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(10, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false, transparent: true, opacity: 0.9 }));
      dot.position.set(
        i & 1 ? bb.max[0] : bb.min[0],
        i & 2 ? bb.max[1] : bb.min[1],
        i & 4 ? bb.max[2] : bb.min[2]);
      dot.renderOrder = 998;
      dot.userData.cornerIndex = i;
      cornerMeshes.current.set(i, dot);
      grp.add(dot);
    }
    for (let i = 0; i < 6; i++) {
      const axis = (i >> 1) as 0 | 1 | 2;
      const onMax = (i & 1) !== 0;
      const c: V3 = [(bb.min[0] + bb.max[0]) / 2, (bb.min[1] + bb.max[1]) / 2, (bb.min[2] + bb.max[2]) / 2];
      c[axis] = onMax ? bb.max[axis] : bb.min[axis];
      const dia = new THREE.Mesh(
        new THREE.OctahedronGeometry(9),
        new THREE.MeshBasicMaterial({ color: 0x60a5fa, depthTest: false, transparent: true, opacity: 0.9 }));
      dia.position.set(c[0], c[1], c[2]);
      dia.renderOrder = 998;
      dia.userData.faceIndex = i;
      faceMeshes.current.set(i, dia);
      grp.add(dia);
    }
    // Ghost: bbox with the dragged corner's faces shifted by the live totals.
    if (cornerDrag) {
      const mn: V3 = [...bb.min] as V3, mx: V3 = [...bb.max] as V3;
      for (let a = 0 as 0 | 1 | 2; a < 3; a = (a + 1) as 0 | 1 | 2) {
        if (cornerDrag.totals[a] === 0) continue;
        if ((cornerDrag.corner & (1 << a)) !== 0) mx[a] += cornerDrag.totals[a];
        else mn[a] += cornerDrag.totals[a];
      }
      const size = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
      if (size.every((v) => v > 0)) {
        const eg = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0], size[1], size[2])),
          new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9, depthTest: false }));
        eg.position.set((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2);
        eg.renderOrder = 997;
        grp.add(eg);
      }
    }
    // Ghost: bbox with the dragged face shifted by its live total.
    if (faceDrag) {
      const mn: V3 = [...bb.min] as V3, mx: V3 = [...bb.max] as V3;
      const a = (faceDrag.face >> 1) as 0 | 1 | 2;
      if (faceDrag.totals[a] !== 0) {
        if (faceDrag.face & 1) mx[a] += faceDrag.totals[a];
        else mn[a] += faceDrag.totals[a];
      }
      const size = [mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2]];
      if (size.every((v) => v > 0)) {
        const eg = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0], size[1], size[2])),
          new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.9, depthTest: false }));
        eg.position.set((mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2);
        eg.renderOrder = 997;
        grp.add(eg);
      }
    }
    scene.add(grp);
    cornerGroupRef.current = grp;
    return () => {
      if (cornerGroupRef.current && sceneRef.current) {
        sceneRef.current.remove(cornerGroupRef.current);
        cornerGroupRef.current = null;
      }
      cornerMeshes.current.clear();
      faceMeshes.current.clear();
    };
  }, [selectedIds, selectedWorldKey, selectedPatchesKey, mapDoc, tool, playing, paused, cornerDrag, faceDrag]);

  // Toolbox placement ghost: marker box + name tag at the drop point while armed.
  // Rebuilt on mapDoc too — the main scene effect discards the scene on doc change.
  useEffect(() => {
    const scene = sceneRef.current;
    if (dropGhostRef.current) {
      const old = dropGhostRef.current;
      scene?.remove(old);
      old.traverse((o) => {
        const m = o as THREE.Mesh;
        // Session-cached model geometry is shared — the model cache owns it.
        if (m.geometry && !(m.geometry as THREE.BufferGeometry).userData.shared) m.geometry.dispose();
        const mat = m.material as (THREE.Material & { map?: THREE.Texture & { userData: { own?: boolean } } }) | undefined;
        if (mat) {
          if (mat.map && mat.map.userData.own) mat.map.dispose();
          mat.dispose();
        }
      });
      dropGhostRef.current = null;
    }
    // Shared with the drop path (store.placeBrick/stampCopy): obstacles are every
    // existing world solid; the same snapShift decides the preview offset.
    const ghostObstacles: ContactBox[] = [];
    if (!allowOverlap) {
      for (const b of mapDoc.worldBrushes) {
        const bb = brushContactBox(b);
        if (bb) ghostObstacles.push(bb);
      }
    }
    const snapVLocal = (v: number) => (snap ? Math.round(v / SNAP) * SNAP : v);
    const dockedPreview = (raw: V3): V3 => {
      if (!faceSnap || !dropHit?.fromFace || !dropHit?.normal) return raw;
      // Mirror of dropArmedAt docking, but probe-only (never commits).
      const bref = placeArmed ? brickIdFromRef(placeArmed) : null;
      const gref = placeArmed ? glassIdFromRef(placeArmed) : null;
      const iref2 = placeArmed ? iceIdFromRef(placeArmed) : null;
      const sref = placeArmed ? stampIdFromRef(placeArmed) : null;
      const stampSize = sref ? useProject.getState().stamps[sref]?.size : undefined;
      if (bref || gref || iref2 || stampSize || (copyGhost && tool === "copy")) {
        let probe: ContactBox | null = null;
        if (bref) {
          try {
            const built = buildBrickBrushes(raw, brickDef(bref), "ghost/probe", dropYaw)
              .map((b) => brushContactBox(b)).filter((b): b is ContactBox => !!b);
            probe = unionContact(built);
          } catch { probe = null; }
        } else if (gref) {
          try {
            const built = buildGlassBrush(raw, glassDef(gref), "ghost/probe", dropYaw);
            probe = brushContactBox(built);
          } catch { probe = null; }
        } else if (iref2) {
          try {
            const built = buildIceBrush(raw, iceDef(iref2), "ghost/probe", dropYaw);
            probe = brushContactBox(built);
          } catch { probe = null; }
        } else if (stampSize) {
          probe = { min: [raw[0] - stampSize[0] / 2, raw[1] - stampSize[1] / 2, raw[2] - stampSize[2] / 2] as V3, max: [raw[0] + stampSize[0] / 2, raw[1] + stampSize[1] / 2, raw[2] + stampSize[2] / 2] as V3 };
        } else if (copyGhost) {
          const sz = copyGhost.size;
          probe = { min: [raw[0] - sz[0] / 2, raw[1] - sz[1] / 2, raw[2]] as V3, max: [raw[0] + sz[0] / 2, raw[1] + sz[1] / 2, raw[2] + sz[2]] as V3 };
        }
        if (probe && dropHit.normal) {
          const s = dockToFace(probe, raw, dropHit.normal);
          return [snapVLocal(raw[0] + s[0]), snapVLocal(raw[1] + s[1]), snapVLocal(raw[2] + s[2])] as V3;
        }
      }
      return raw;
    };
    const previewShift = (boxes: ContactBox[]): V3 => {
      const union = unionContact(boxes);
      if (!union || allowOverlap) return [0, 0, 0];
      const s = snapShift(union, ghostObstacles);
      return [s[0], s[1], s[2]];
    };
    // Hard-block preview: same overlap rule as the commit path. Red ghost =
    // click/drag does nothing (no new overlapping brush), green = it lands.
    const previewBlocked = (boxes: ContactBox[]): boolean => {
      if (allowOverlap) return false;
      const st = useProject.getState();
      return boxes.some((bb) => {
        // Rebuild a probe brush from the bbox for the exact SAT test.
        try {
          const probe = createBoxBrush(bb.min, bb.max, "ghost/probe");
          return st.wouldOverlap(probe);
        } catch { return true; }
      });
    };
    if (dropPoint && placeArmed && tool === "place" && !playing && scene) {
      const kitId = kitIdFromRef(placeArmed);
      const brickId = brickIdFromRef(placeArmed);
      const brick = brickId ? brickDef(brickId) : null;
      const glassId = glassIdFromRef(placeArmed);
      const glass = glassId ? glassDef(glassId) : null;
      const iceId = iceIdFromRef(placeArmed);
      const ice = iceId ? iceDef(iceId) : null;
      const modelKey = modelKeyFromRef(placeArmed);
      const modelGeo = modelKey ? peekModelGeometry(modelKey) : undefined;
      const modelBounds = modelGeo?.boundingBox ?? null;
      const stampId = stampIdFromRef(placeArmed);
      const stamp = stampId ? useProject.getState().stamps[stampId] : undefined;
      const def = kitId || brick || glass || ice || modelGeo || stamp ? undefined : getEntityDef(placeArmed);
      const size: V3 = kitId ? kitDef(kitId).footprint
        : brick ? brick.size
        : glass ? glass.size
        : ice ? ice.size
        : stamp ? [...stamp.size] as V3
        : modelBounds
          ? [Math.max(modelBounds.max.x - modelBounds.min.x, 8), Math.max(modelBounds.max.y - modelBounds.min.y, 8), Math.max(modelBounds.max.z - modelBounds.min.z, 8)]
        : def?.bbox
          ? [def.bbox[1][0] - def.bbox[0][0], def.bbox[1][1] - def.bbox[0][1], def.bbox[1][2] - def.bbox[0][2]]
          : [16, 16, 16];
      const docked = dockedPreview(dropPoint);
      const [r, g, b] = kitId ? [0.65, 0.55, 1] as const : brick ? [0.42, 0.66, 0.42] as const : glass ? (glass.breakable ? [0.97, 0.44, 0.44] as const : [0.49, 0.83, 0.98] as const) : entityColor(placeArmed);
      const css = `#${new THREE.Color(r, g, b).getHexString()}`;
      const grp = new THREE.Group();
      // Yawed drops preview rotated (hold R + wheel, 12 stops of 30°).
      const yawRad = (dropYaw * Math.PI) / 180;
      const yawC = Math.cos(yawRad), yawS = Math.sin(yawRad);
      const rotAt = (x: number, y: number, z: number): V3 => {
        const dx = x - docked[0], dy = y - docked[1];
        return [docked[0] + dx * yawC - dy * yawS, docked[1] + dx * yawS + dy * yawC, z];
      };
      // Union of the *built* brushes, so yawed previews snap exactly like the drop.
      let probeBoxes: ContactBox[] = [];
      try {
        probeBoxes = brick
          ? buildBrickBrushes(docked, brick, "ghost/preview", dropYaw)
              .map((b) => brushBBox(b))
              .filter((bb): bb is NonNullable<typeof bb> => !!bb)
              .map((bb) => ({ min: bb.min, max: bb.max }))
          : glass
            ? (() => {
                const bb = brushBBox(buildGlassBrush(docked, glass, "ghost/preview", dropYaw));
                return bb ? [{ min: bb.min, max: bb.max }] : [];
              })()
          : [{
              min: [docked[0] - size[0] / 2, docked[1] - size[1] / 2, docked[2]] as V3,
              max: [docked[0] + size[0] / 2, docked[1] + size[1] / 2, docked[2] + size[2]] as V3
            }];
      } catch { probeBoxes = []; }
      const contactShift = previewShift(probeBoxes);
      const shifted: ContactBox[] = probeBoxes.map((bb) => ({
        min: [bb.min[0] + contactShift[0], bb.min[1] + contactShift[1], bb.min[2] + contactShift[2]] as V3,
        max: [bb.max[0] + contactShift[0], bb.max[1] + contactShift[1], bb.max[2] + contactShift[2]] as V3
      }));
      const blocked = (brick || glass) && probeBoxes.length ? previewBlocked(shifted) : false;
      const ghostColor = blocked ? new THREE.Color(0xef4444) : new THREE.Color(r, g, b);
      const ghostCss = blocked ? "#ef4444" : css;
      const solid = brick ?? glass;
      const ghostBoxes: { size: V3; at: V3 }[] = brick
        ? (brick.parts ?? [{ size: brick.size, offset: [0, 0, 0] as V3 }]).map((p) => ({
            size: p.size,
            at: rotAt(docked[0] + p.offset[0], docked[1] + p.offset[1], docked[2] + p.offset[2] + p.size[2] / 2)
          }))
        : solid
          ? [{ size: solid.size, at: rotAt(docked[0], docked[1], docked[2] + solid.size[2] / 2) }]
          : modelGeo
            // Model origin sits at the drop point (feet on the ground), not centered.
            ? [{ size, at: rotAt(docked[0], docked[1], docked[2]) }]
            : stamp
              // Stamp anchor is the fragment center — center the preview on the drop point.
              ? [{ size, at: rotAt(docked[0], docked[1], docked[2]) }]
              : [{ size, at: rotAt(docked[0], docked[1], docked[2] + 8) }];
      for (const gb of ghostBoxes) {
        const mesh = modelGeo
          ? new THREE.Mesh(
              modelGeo,
              new THREE.MeshBasicMaterial({ color: ghostColor, transparent: true, opacity: 0.55, depthTest: false })
            )
          : new THREE.Mesh(
              new THREE.BoxGeometry(Math.max(gb.size[0], 8), Math.max(gb.size[1], 8), Math.max(gb.size[2], 8)),
              new THREE.MeshBasicMaterial({ color: ghostColor, transparent: true, opacity: brick ? 0.35 : glass ? 0.45 : 0.55, depthTest: false, ...(brick ? { wireframe: true } : {}) })
            );
        mesh.renderOrder = 999;
        mesh.position.set(gb.at[0] + contactShift[0], gb.at[1] + contactShift[1], gb.at[2] + contactShift[2]);
        if (yawRad) mesh.rotation.z = yawRad;
        grp.add(mesh);
      }
      const tagSub = brick
        ? blocked ? `${brick.size.join("×")} · blocked — overlaps solid (O allows)` : `${brick.size.join("×")}${brick.parts ? ` · ${brick.parts.length} brushes` : " solid"}${faceSnap && dropHit?.fromFace ? " · face-docked" : ""} · ${dropYaw}° — ${rotKey}+wheel rotates, click or drag to drop`
        : glass
          ? blocked ? `${glass.size.join("×")} · blocked — overlaps solid (O allows)` : `${glass.size.join("×")} · ${glass.classname}${glass.breakable ? ` health ${glass.health}` : ""} · ${dropYaw}° — click or drag to drop`
          : modelGeo
            ? `${Math.round((modelGeo.index ? modelGeo.index.count / 3 : modelGeo.attributes.position.count / 3))} tris · misc_model — click or drag to drop`
            : stamp
              ? `${stamp.worldBrushes.length} brushes · ${stamp.entities.length} entities — click or drag to stamp`
              : `${dropYaw}° — ${rotKey}+wheel rotates, click or drag to drop`;
      const tag = makeTag(brick ? brick.label : glass ? glass.label : kitId ? kitDef(kitId).label : modelKey ? modelBasename(modelKey) : stamp ? `stamp ${stamp.name}` : placeArmed.replace(/^NPC_/, ""), tagSub, ghostCss);
      tag.position.set(0, 0, 44);
      grp.add(tag);
      scene.add(grp);
      dropGhostRef.current = grp;
    }
    // Copy ghost: the picked-up footprint, centered on the drop, click to stamp.
    if (dropPoint && copyGhost && tool === "copy" && !playing && scene) {
      const docked = dockedPreview(dropPoint);
      const grp = new THREE.Group();
      const n = copyGhost.entities.length + copyGhost.worldBrushes.length;
      const yawRad = (dropYaw * Math.PI) / 180;
      const half: V3 = [copyGhost.size[0] / 2, copyGhost.size[1] / 2, copyGhost.size[2] / 2];
      const probe: ContactBox = {
        min: [docked[0] - half[0], docked[1] - half[1], docked[2]] as V3,
        max: [docked[0] + half[0], docked[1] + half[1], docked[2] + copyGhost.size[2]] as V3
      };
      const copyShift = previewShift([probe]);
      const shifted: ContactBox = {
        min: [probe.min[0] + copyShift[0], probe.min[1] + copyShift[1], probe.min[2] + copyShift[2]] as V3,
        max: [probe.max[0] + copyShift[0], probe.max[1] + copyShift[1], probe.max[2] + copyShift[2]] as V3
      };
      const blocked = previewBlocked([shifted]);
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(copyGhost.size[0], 8), Math.max(copyGhost.size[1], 8), Math.max(copyGhost.size[2], 8)),
        new THREE.MeshBasicMaterial({ color: blocked ? 0xef4444 : 0xa78bfa, wireframe: true, transparent: true, opacity: 0.6, depthTest: false })
      );
      mesh.renderOrder = 999;
      mesh.position.set(docked[0] + copyShift[0], docked[1] + copyShift[1], docked[2] + copyGhost.size[2] / 2 + copyShift[2]);
      if (yawRad) mesh.rotation.z = yawRad;
      grp.add(mesh);
      const tag = makeTag("Copy", blocked ? `${n} picked up · blocked — overlaps solid` : `${n} picked up · ${dropYaw}° — ${rotKey}+wheel rotates, click or drag to stamp`, blocked ? "#ef4444" : "#a78bfa");
      tag.position.set(0, 0, 44);
      grp.add(tag);
      scene.add(grp);
      dropGhostRef.current = grp;
    }
    return () => {
      const old = dropGhostRef.current;
      if (old && sceneRef.current) {
        sceneRef.current.remove(old);
        dropGhostRef.current = null;
      }
    };
  }, [dropPoint, dropHit, faceSnap, allowOverlap, snap, placeArmed, copyGhost, tool, playing, mapDoc, dropYaw, modelTick]);

  // Fly-to from the event graph (double-click a node).
  useEffect(() => {
    if (!cameraJump || !camRef.current) return;
    camRef.current.camera.position.set(...cameraJump.pos);
    camRef.current.controls.target.set(...cameraJump.target);
    camRef.current.controls.update();
  }, [cameraJump]);

  // ===== EmBeeSim play loop: avatar + NPCs + triggers + timers =====
  useEffect(() => {
    if (!playing) { simRef.current = null; return; }
    const scene = sceneRef.current;
    const cam = camRef.current;
    if (!scene || !cam) return;
    const st0 = useProject.getState();
    const doc = st0.mapDoc;
    const side = st0.sim.side as SimSide;
    const layerVisible = (classname: string) => {
      try { return st0.layers[layerOf(classname)].visible; } catch { return true; }
    };

    const resolveObjective = (s: SimSide, index: number) => {
      const sg = useProject.getState().siege;
      const bn = s === 1 ? sg.teams.team1 : sg.teams.team2;
      const o = sg.blocks[bn]?.Objectives.find((x) => x.index === index);
      return o ? { goalname: o.goalname, message_team1: o.message_team1, message_team2: o.message_team2 } : undefined;
    };
    const resolveRoundOver = (winner: SimSide) => {
      const sg = useProject.getState().siege;
      const bn = winner === 1 ? sg.teams.team1 : sg.teams.team2;
      return sg.blocks[bn]?.wonround || `Team ${winner} takes the round`;
    };
    const engine = new SimEngine(
      (e) => {
        const s = useProject.getState();
        switch (e.kind) {
          case "objective": s.simObjective(e.side, e.index, e.done); break;
          case "message": s.simMessage(e.text); break;
          case "roundOver": s.simRoundOver(e.text); break;
          case "timeAdd":
            if (simRef.current) simRef.current.added += e.seconds;
            s.simMessage(`+${e.seconds}s added`);
            break;
          case "log": s.simMessage(`· ${e.text}`); break;
        }
      },
      resolveObjective,
      resolveRoundOver
    );
    engine.prime(doc);

    // NPC stand-ins from visible NPC entities.
    const npcs = new Map<string, NpcSim>();
    for (const e of doc.entities) {
      if (!isNpcEntity(e) || !e.origin || !layerVisible(e.classname)) continue;
      const raw = (e.fields["sim_behavior"] || "guard").toLowerCase();
      const mode = (raw === "patrol" || raw === "wander" ? raw : "guard") as NpcSim["mode"];
      let path: [number, number, number][] = [];
      if (mode === "patrol" && e.fields["sim_path"]) path = resolvePath(doc, e.fields["sim_path"]) as [number, number, number][];
      npcs.set(e.id, {
        id: e.id, home: [e.origin[0], e.origin[1], e.origin[2]], pos: [e.origin[0], e.origin[1], e.origin[2]],
        mode: path.length || mode !== "patrol" ? mode : "guard",
        speed: parseFloat(e.fields["sim_speed"] ?? "") || 120,
        radius: Math.max(32, parseFloat(e.fields["sim_radius"] ?? "") || 256),
        path, wp: 0, waitUntil: 0, tx: e.origin[0], ty: e.origin[1], tz: e.origin[2], dead: false
      });
    }

    // Avatar mesh.
    const avColor = side === 1 ? "#ff6666" : "#6699ff";
    const avMesh = new THREE.Mesh(
      new THREE.BoxGeometry(20, 20, 36),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee })
    );
    const avTag = makeTag("YOU", `Team ${side}`, avColor);
    avTag.position.set(0, 0, 34);
    avMesh.add(avTag);
    scene.add(avMesh);

    // Camera chase start.
    const startPos: [number, number, number] = [...(st0.sim.avatar ?? [0, 0, 120])] as [number, number, number];
    const avatar: [number, number, number] = [...startPos];
    cam.camera.position.set(avatar[0] + 260, avatar[1] - 300, avatar[2] + 220);
    cam.controls.target.set(avatar[0], avatar[1], avatar[2]);
    cam.controls.update();

    // Timed round.
    const timedEntry = ([1, 2] as SimSide[])
      .map((sd) => ({ sd, t: useProject.getState().siege.blocks[useProject.getState().siege.teams[sd === 1 ? "team1" : "team2"]]?.Timed }))
      .find((x) => typeof x.t === "number");
    const total = typeof timedEntry?.t === "number" ? timedEntry.t : null;
    const timedSide = timedEntry?.sd as SimSide | undefined;

    const firedOnce = new Set<string>();
    const timerNext = new Map<string, number>();
    for (const e of doc.entities) {
      if (e.classname === "func_timer" && e.fields["target"]) {
        const wait = parseFloat(e.fields["wait"] ?? "1") || 1;
        if (wait > 0) timerNext.set(e.id, wait * 1000);
      }
    }

    simRef.current = {
      engine, avatar, keys: new Set(), npcs,
      inside: new Set(), holdT: new Map(), holdFired: new Set(), timerNext,
      added: 0, lastSec: -1, over: false, avatarMesh: avMesh, downAt: null
    };
    // Ensure world-space NPC meshes match sim start positions.
    for (const [id, n] of npcs) {
      const mesh = npcMeshes.current.get(id);
      if (mesh) { mesh.visible = true; mesh.position.set(n.pos[0], n.pos[1], n.pos[2] + 8); }
    }
    avMesh.position.set(avatar[0], avatar[1], avatar[2]);

    const isTyping = () => {
      const t = document.activeElement as HTMLElement | null;
      return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT");
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (isTyping()) return;
      simRef.current?.keys.add(ev.code);
      if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "Space"].includes(ev.code)) ev.preventDefault();
    };
    const onKeyUp = (ev: KeyboardEvent) => { simRef.current?.keys.delete(ev.code); };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);

    const moveToward = (pos: [number, number, number], t: [number, number, number], speed: number, dtMs: number): boolean => {
      const dx = t[0] - pos[0], dy = t[1] - pos[1], dz = t[2] - pos[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 24) return true;
      const k = Math.min(1, (speed * dtMs) / 1000 / d);
      pos[0] += dx * k; pos[1] += dy * k; pos[2] += dz * k;
      return false;
    };

    let raf = 0;
    let last = performance.now();
    const startDoc = doc; // identity at play start - any new mapDoc marks the sim dirty
    let dirtySent = false;
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const s = simRef.current;
      const c = camRef.current;
      if (!s || !c) return;
      const dt = Math.min(100, now - last);
      last = now;
      const st = useProject.getState();
      s.engine.paused = st.sim.paused;
      // Phase-4 pause: freeze avatar, NPCs, triggers, timers - RAF stays alive.
      if (st.sim.paused) return;
      if (st.mapDoc !== startDoc && !dirtySent) { dirtySent = true; st.simMarkDirty(); }
      // Fresh doc every tick: trigger/volume edits apply without a reset.
      // (NPC home/path chains stay captured at play start - Reset re-syncs those.)
      const liveDoc = st.mapDoc;
      const solids: Brush[] = [
        ...liveDoc.worldBrushes,
        ...liveDoc.entities.filter((e) => layerVisible(e.classname) && e.brushes && (e.classname.startsWith("func_") || e.classname === "misc_bsp")).flatMap((e) => e.brushes!)
      ];
      s.engine.update(dt);
      const over = !!st.sim.roundOver;

      if (!over) {
        // --- avatar ---
        const k = s.keys;
        let ix = 0, iy = 0, iz = 0;
        if (k.has("KeyW")) iy += 1;
        if (k.has("KeyS")) iy -= 1;
        if (k.has("KeyA")) ix -= 1;
        if (k.has("KeyD")) ix += 1;
        if (k.has("KeyE") || k.has("Space")) iz += 1;
        if (k.has("KeyQ") || k.has("KeyC")) iz -= 1;
        const sp = k.has("ShiftLeft") || k.has("ShiftRight") ? AVATAR_SPRINT : AVATAR_SPEED;
        if (ix || iy || iz) {
          const fwd = new THREE.Vector3();
          c.camera.getWorldDirection(fwd);
          fwd.z = 0;
          if (fwd.lengthSq() < 1e-8) fwd.set(0, 1, 0); else fwd.normalize();
          const rx = fwd.y, ry = -fwd.x;
          const l = Math.hypot(ix, iy) || 1;
          s.avatar[0] += ((fwd.x * iy + rx * ix) / l) * sp * dt / 1000;
          s.avatar[1] += ((fwd.y * iy + ry * ix) / l) * sp * dt / 1000;
          s.avatar[2] += iz * sp * dt / 1000;
          const pushed = pushOut(s.avatar, solids, PLAYER_RADIUS);
          s.avatar[0] = pushed[0]; s.avatar[1] = pushed[1]; s.avatar[2] = pushed[2];
        }
        if (s.avatarMesh) s.avatarMesh.position.set(s.avatar[0], s.avatar[1], s.avatar[2]);
        c.controls.target.set(s.avatar[0], s.avatar[1], s.avatar[2]);
        // E4 playtest recording: avatar path + periodic screenshots (throttled
        // in the recorder; PNG bytes go straight to the run folder on Tauri).
        {
          const canvas = typeof document !== "undefined"
            ? (document.querySelector('[data-testid="viewport"] canvas') as HTMLCanvasElement | null)
            : null;
          const desktop = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
          const m = recordPlaytestSample(s.avatar, true);
          let shotTaken = false; // E4: set when a screenshot records
          if (playtestShotDue()) {
            const frame = capturePlaytestFrame(canvas);
            const camPos: [number, number, number] = [c.camera.position.x, c.camera.position.y, c.camera.position.z];
            const camTgt: [number, number, number] = [c.controls.target.x, c.controls.target.y, c.controls.target.z];
            if (frame && desktop) {
              shotTaken = recordPlaytestShot(frame, camPos, camTgt, (name, bytes) => {
                const dir = st.projectDir.replace(/[\\/]+$/, "");
                const stamp = getPlaytestRunStamp();
                void (async () => {
                  try {
                    const { mkdir, writeFile } = await import("@tauri-apps/plugin-fs");
                    await mkdir(`${dir}\\${PLAYTEST_DIR}\\${stamp}`, { recursive: true });
                    await writeFile(`${dir}\\${PLAYTEST_DIR}\\${stamp}\\${name}`, bytes);
                  } catch { /* shot kept in memory; disk copy skipped */ }
                })();
              });
            } else {
              shotTaken = recordPlaytestShot(frame, camPos, camTgt, null);
            }
          }
          if (m.path || shotTaken) st.notePlaytestSample();
        }

        // --- NPCs ---
        for (const [, n] of s.npcs) {
          if (n.dead) continue;
          const mesh = npcMeshes.current.get(n.id);
          if (!mesh) continue;
          if (n.mode === "patrol" && n.path.length) {
            const t = n.path[n.wp % n.path.length];
            mesh.lookAt(t[0], t[1], mesh.position.z);
            if (moveToward(n.pos, t, n.speed, dt)) n.wp++;
            mesh.position.set(n.pos[0], n.pos[1], n.pos[2] + 8);
          } else if (n.mode === "wander") {
            const dx = n.tx - n.pos[0], dy = n.ty - n.pos[1], dz = n.tz - n.pos[2];
            if (Math.hypot(dx, dy, dz) < 24) {
              if (now >= n.waitUntil) {
                const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * n.radius;
                n.tx = n.home[0] + Math.cos(a) * r;
                n.ty = n.home[1] + Math.sin(a) * r;
                n.tz = n.home[2] + (Math.random() - 0.5) * 64;
                n.waitUntil = now + 1500 + Math.random() * 2500;
              }
            } else {
              mesh.lookAt(n.tx, n.ty, mesh.position.z);
              moveToward(n.pos, [n.tx, n.ty, n.tz], n.speed, dt);
              mesh.position.set(n.pos[0], n.pos[1], n.pos[2] + 8);
            }
          } else {
            mesh.lookAt(s.avatar[0], s.avatar[1], mesh.position.z);
          }
        }

        // --- triggers ---
        for (const e of liveDoc.entities) {
          if (!e.classname.startsWith("trigger_") || !layerVisible(e.classname) || !e.fields["target"]) continue;
          if (e.classname === "trigger_always") continue; // fired at prime
          const teamuser = parseInt(e.fields["teamuser"] ?? "0", 10) || 0;
          if (teamuser !== 0 && teamuser !== side) {
            s.inside.delete(e.id); s.holdT.delete(e.id); s.holdFired.delete(e.id);
            continue; // wrong team — trigger ignores us
          }
          const inside = (e.brushes ?? []).some((b) => pointInBrush(s.avatar, b, 8));
          const was = s.inside.has(e.id);
          const usetime = parseFloat(e.fields["usetime"] ?? "0") || 0;
          if (inside && !was) {
            s.inside.add(e.id);
            s.holdT.set(e.id, 0);
            s.holdFired.delete(e.id);
            if (usetime <= 0) {
              if (e.classname === "trigger_once") {
                if (!firedOnce.has(e.id)) { firedOnce.add(e.id); s.engine.fireTargetname(liveDoc, e.fields["target"], side); }
              } else {
                s.engine.fireTargetname(liveDoc, e.fields["target"], side);
              }
            }
          } else if (!inside && was) {
            s.inside.delete(e.id);
            s.holdT.delete(e.id);
            s.holdFired.delete(e.id);
          }
        }
        // NOTE: hold-to-hack timing handled below (kept separate for clarity)
        for (const e of liveDoc.entities) {
          if (!e.classname.startsWith("trigger_") || !layerVisible(e.classname) || !e.fields["target"]) continue;
          const usetime = parseFloat(e.fields["usetime"] ?? "0") || 0;
          if (usetime <= 0 || !s.inside.has(e.id)) continue;
          if (!s.keys.has("KeyE") || s.holdFired.has(e.id)) continue;
          const teamuser = parseInt(e.fields["teamuser"] ?? "0", 10) || 0;
          if (teamuser !== 0 && teamuser !== side) continue;
          const t = (s.holdT.get(e.id) ?? 0) + dt;
          s.holdT.set(e.id, t);
          if (t >= usetime) {
            s.holdFired.add(e.id);
            if (e.classname === "trigger_once") {
              if (!firedOnce.has(e.id)) { firedOnce.add(e.id); s.engine.fireTargetname(liveDoc, e.fields["target"], side); }
            } else {
              s.engine.fireTargetname(liveDoc, e.fields["target"], side);
            }
          }
        }

        // --- func_timers ---
        for (const [id, next] of s.timerNext) {
          if (s.engine.time >= next) {
            const e = liveDoc.entities.find((x) => x.id === id);
            const wait = e ? parseFloat(e.fields["wait"] ?? "1") || 1 : 1;
            s.timerNext.set(id, next + wait * 1000);
            if (e?.fields["target"] && s.engine.isActive(e.fields["targetname"])) s.engine.fireTargetname(liveDoc, e.fields["target"], side);
          }
        }

        // --- round timer ---
        if (total != null) {
          const remain = Math.max(0, total + s.added - s.engine.time / 1000);
          const sec = Math.ceil(remain);
          if (sec !== s.lastSec) { s.lastSec = sec; st.simTick(sec); }
          if (remain <= 0 && !st.sim.roundOver) {
            const winner = (timedSide === 1 ? 2 : 1) as SimSide;
            const sg = useProject.getState().siege;
            const bn = winner === 1 ? sg.teams.team1 : sg.teams.team2;
            st.simRoundOver(sg.blocks[bn]?.wonround || `Time! Team ${winner} holds the objective`);
          }
        }
      }
    };
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      if (sceneRef.current && simRef.current?.avatarMesh) {
        sceneRef.current.remove(simRef.current.avatarMesh);
      }
      simRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, simRunId]);

  // Editor shortcuts via the single useHotkeys registry (Phase 6): same behavior as
  // the old scattered handler — in-window focus scope + typing guard live in the hook.
  // Held movement keys (WASD…) stay in the play loop below (polled, not dispatched).
  useHotkeys({
    "tool:select": () => { if (!useProject.getState().sim.playing) setTool("select"); },
    "tool:move": () => { if (!useProject.getState().sim.playing) setTool("move"); },
    "tool:box": () => { if (!useProject.getState().sim.playing) setTool("box"); },
    "tool:face": () => { if (!useProject.getState().sim.playing) setTool("face"); },
    "tool:terraform": () => { if (!useProject.getState().sim.playing) setTool("terraform"); },
    "tool:copy": () => {
      const st = useProject.getState();
      if (st.sim.playing) return;
      if (!st.armCopy()) st.showToast("Select something first — click, Ctrl+click");
    },
    "place:allowOverlap": () => {
      const st = useProject.getState();
      if (st.sim.playing) return;
      const next = !st.allowOverlap;
      st.setAllowOverlap(next);
      st.showToast(next ? "Allow overlaps: on — drops may interpenetrate" : "Allow overlaps: off — drops snap flush, overlaps block");
    },
    "place:faceSnap": () => {
      const st = useProject.getState();
      if (st.sim.playing) return;
      const next = !st.faceSnap;
      st.setFaceSnap(next);
      st.showToast(next ? "Face snap: on — drops dock flush to faces" : "Face snap: off — drops center on hit");
    },
    "box:toggleMode": () => {
      const st = useProject.getState();
      if (st.sim.playing) return;
      const next = st.boxMode === "build" ? "cut" : "build";
      st.setBoxMode(next);
      if (next === "cut") st.setTool("box");
      st.showToast(next === "cut" ? "Cut mode: drag a rect on ONE face (T flips In/Out)" : "Build mode: drag to extrude blocks");
    },
    "cut:toggleSide": () => {
      const st = useProject.getState();
      if (st.sim.playing) return;
      const next = st.cutMode === "in" ? "out" : "in";
      st.setCutMode(next);
      st.showToast(next === "in" ? "Cut In: keep only the rect" : "Cut Out: remove the rect (punch hole)");
    },
    "selection:mirrorY": () => {
      const st = useProject.getState();
      if (!st.sim.playing) st.mirrorSelection("y");
    },
    "selection:mirrorX": () => {
      const st = useProject.getState();
      if (!st.sim.playing) st.mirrorSelection("x");
    },
    "place:repeatLast": () => {
      const st = useProject.getState();
      if (!st.sim.playing) st.repeatLastDrop();
    },
    "view:xray": () => {
      const st = useProject.getState();
      if (!st.sim.playing) st.setXray(!st.xray);
    },
    "edit:moveBy": () => {
      const st = useProject.getState();
      if (!st.sim.playing && (st.selectedIds.length > 0 || st.selectedWorld.length > 0)) st.setMoveDialogOpen(true);
      else if (!st.sim.playing) st.showToast("Select something first — click, Ctrl+click");
    },
    "palette:open": (ev) => {
      ev.preventDefault(); // keep Ctrl+K from reaching the browser chrome
      const st = useProject.getState();
      if (!st.sim.playing) st.setPaletteOpen(true);
    },
    // Shift+J first: non-strict J matches it too, and the first handler wins
    // (same ordering rule as mirrorY-before-mirrorX). Music plays over both
    // edit and sim modes — it is ambience, never a map edit.
    "music:next": () => window.dispatchEvent(new Event(MUSIC_NEXT_EVENT)),
    "music:toggle": () => window.dispatchEvent(new Event(MUSIC_TOGGLE_EVENT)),
    // Shift+B first for the same reason: cycling bookmarks is view-only,
    // saving is edit-mode only (both skip play mode, which owns the camera).
    "bookmark:gotoNext": () => { if (!useProject.getState().sim.playing) useProject.getState().cycleCameraBookmark(); },
    "bookmark:save": () => { if (!useProject.getState().sim.playing) useProject.getState().saveCameraBookmark(); },
    "tool:waypoint": () => { if (!useProject.getState().sim.playing) useProject.getState().setTool("waypoint"); },
    "selection:delete": (ev) => {
      ev.preventDefault(); // Backspace must not navigate back when the canvas has focus
      const st = useProject.getState();
      if (st.sim.playing) return;
      if (st.selectedIds.length) {
        for (const id of [...st.selectedIds]) st.deleteEntity(id);
      }
      if (st.selectedWorld.length) {
        for (const i of [...st.selectedWorld].sort((a, b) => b - a)) st.deleteWorldBrush(i);
      }
      // D2: waypoint tool with nothing else selected deletes its nodes.
      if (!st.selectedIds.length && !st.selectedWorld.length && st.selectedWaypoints.length) {
        st.deleteSelectedWaypoints();
      }
    },
    "selection:group": (ev) => {
      ev.preventDefault();
      const st = useProject.getState();
      if (!st.sim.playing && st.selectedIds.length >= 2) {
        const id = st.createGroup();
        if (id) st.selectGroup(id); // keep the new group selected as one unit
      }
    },
    "sim:pauseToggle": () => {
      const st = useProject.getState();
      if (!st.sim.playing) return;
      st.sim.paused ? st.simResume() : st.simPause();
    },
    "edit:undo": () => useProject.getState().undo(),
    "edit:redo": () => useProject.getState().redo(),
    escape: () => {
      const st = useProject.getState();
      if (st.sim.playing) {
        if (ctxMenuRef.current) { closeMenu(); return; }
        if (ringDragRef.current) {
          ringDragRef.current = null;
          setRingDrag(null);
          if (camRef.current) camRef.current.controls.enabled = true;
          return;
        }
        if (ctrlDragRef.current) { ctrlDragRef.current = null; return; }
        if (cornerDragRef.current) {
          cornerDragRef.current = null;
          setCornerDrag(null);
          if (camRef.current) camRef.current.controls.enabled = true;
          return;
        }
        if (faceDragRef.current) {
          faceDragRef.current = null;
          setFaceDrag(null);
          if (camRef.current) camRef.current.controls.enabled = true;
          return;
        }
        st.simStop();
        return;
      }
      if (ctxMenuRef.current) { closeMenu(); return; }
      if (ringDragRef.current) {
        ringDragRef.current = null;
        setRingDrag(null);
        if (camRef.current) camRef.current.controls.enabled = true;
        return;
      }
      if (st.placeArmed || st.copyGhost) {
        st.cancelPlacement();
        st.cancelCopy();
        dropPointRef.current = null;
        dropHitRef.current = null;
        setDropPoint(null);
        setDropHit(null);
        st.setTool("select");
        return;
      }
      draftRef.current = null;
      setDraft(null);
      hoverRef.current = null;
      setHoverFace(null);
      setDragDelta(null);
      terraLastRef.current = null;
      terraTargetRef.current = null;
      dropPointRef.current = null;
      dropHitRef.current = null;
      setDropPoint(null);
      setDropHit(null);
      st.clearSelection();
    }
  });

  const closeMenu = () => { ctxMenuRef.current = null; setCtxMenu(null); };
  const openMenu = (m: CtxMenu) => { ctxMenuRef.current = m; setCtxMenu(m); };

  const sel = mapDoc.entities.find((e) => e.id === selectedId);
  const armedKitId = placeArmed ? kitIdFromRef(placeArmed) : null;
  const armedBrickId = placeArmed ? brickIdFromRef(placeArmed) : null;
  const armedGlassId = placeArmed ? glassIdFromRef(placeArmed) : null;
  const armedIceId = placeArmed ? iceIdFromRef(placeArmed) : null;
  const iceBreakableHint = useProject((s) => s.iceBreakable);
  const iceHealthHint = useProject((s) => s.iceHealth);
  const rotKey = getRotateKey().toUpperCase();
  const placingHint = placeArmed && tool === "place" && !playing
    ? (armedBrickId
      ? `placing ${brickDef(armedBrickId).label} · ${dropYaw}° — ${rotKey}+wheel rotates, click/drag to drop${faceSnap ? " · face-docked" : ""}${allowOverlap ? "" : " · red = blocked"} · stays armed · Esc done`
      : armedGlassId
        ? `placing ${glassDef(armedGlassId).label} (${glassDef(armedGlassId).breakable ? `breakable h${glassDef(armedGlassId).health}` : "unbreakable"}) · ${dropYaw}° — click/drag to drop glass · stays armed · Esc done`
        : armedIceId
        ? `placing ${iceDef(armedIceId).label} (${iceBreakableHint ? `breakable h${iceHealthHint}` : "solid"}) · ${dropYaw}° — click/drag to drop ice · stays armed · Esc done`
        : `placing ${armedKitId ? kitDef(armedKitId).label + " kit" : placeArmed}${!armedKitId && isNpcClassname(placeArmed) ? ` (${npcDraft.side === 0 ? "no side" : `Team ${npcDraft.side}`} · ${npcDraft.behavior})` : ""} — click to drop · stays armed · Esc done`)
    : null;
  const copyCount = copyGhost ? copyGhost.entities.length + copyGhost.worldBrushes.length : 0;
  const copyHint = copyGhost && tool === "copy" && !playing
    ? `copy: ${copyCount} picked up · ${dropYaw}° — ${rotKey}+wheel rotates, click to stamp · Esc puts it down`
    : null;
  const hoverBrush = hoverFace ? getBrush(mapDoc, hoverFace.ref) : null;
  const hoverTex = hoverBrush?.planes[hoverFace?.plane ?? -1]?.texture;
  const fmtDelta = (d: GizmoV3) => `${d[0] >= 0 ? "+" : ""}${Math.round(d[0])} ${d[1] >= 0 ? "+" : ""}${Math.round(d[1])} ${d[2] >= 0 ? "+" : ""}${Math.round(d[2])}`;
  const fmtExpand = (t: GizmoV3) => (["X", "Y", "Z"] as const).map((a, i) => t[i] ? `${a} ${t[i] > 0 ? "+" : ""}${Math.round(t[i])}` : "").filter(Boolean).join(", ") || "—";
  const selBrush = selectedWorld.length === 1 ? mapDoc.worldBrushes[selectedWorld[0]] : undefined;
  const selSrc = selectedWorld.length === 1 ? brushSrc[selectedWorld[0]] ?? null : null;
  const selLabel = selectedIds.length > 1
    ? `${selectedIds.length} selected`
    : sel ? `${sel.classname} · ${sel.fields["targetname"] || sel.id}`
    : selectedWorld.length > 1 ? `${selectedWorld.length} solid brushes`
    : selBrush ? `${describeBrush(selBrush, selSrc?.brick)}${selSrc && selSrc.yaw ? ` · ${selSrc.yaw}°` : ""} · solid #${selectedWorld[0]}`
      : "nothing selected";
  const firstPlayCoach = !playing && !ringDrag && selectedWorld.length > 0 && simRunId === 0;
  // A tool with nothing loaded behaves as select (fresh boot before arming,
  // project opened mid-copy, ...). Clicks already degrade the same way.
  const effectiveTool = tool === "copy" && !copyGhost ? "select" : tool === "place" && !placeArmed ? "select" : tool;
  const statusHint = playing
    ? (paused ? "PAUSED — drag the gizmo to tweak · P resumes · Esc exits" : "SIM: WASD + QE fly · Shift fast · hold E to hack · P pauses · click NPC to kill · Esc exits")
    : firstPlayCoach ? "nice — press the green ▶ to walk on it · Esc deselects"
    : ringDrag ? `radius ${ringDrag.radius} - release to set` : placingHint ?? copyHint ?? (effectiveTool === "box"
    ? (boxMode === "cut"
      ? (draft
        ? (() => {
            const a = draft.plane === "xy" ? [0, 1] as const : draft.plane === "xz" ? [0, 2] as const : [1, 2] as const;
            const w = Math.round(Math.abs(draft.current[a[0]] - draft.start[a[0]]));
            const d = Math.round(Math.abs(draft.current[a[1]] - draft.start[a[1]]));
            return `cut ${cutMode === "in" ? "In (keep)" : "Out (remove)"} ${w}×${d} on 1 brush — release to carve, X toggles mode, T flips In/Out, Esc cancels`;
          })()
        : `cut ${cutMode === "in" ? "In" : "Out"}: drag a rect on ONE brush face (X toggles Build/Cut, T flips In/Out) · right-drag orbits`)
      : (draft
        ? (() => {
            const a = draft.plane === "xy" ? [0, 1] as const : draft.plane === "xz" ? [0, 2] as const : [1, 2] as const;
            const w = Math.round(Math.abs(draft.current[a[0]] - draft.start[a[0]]));
            const d = Math.round(Math.abs(draft.current[a[1]] - draft.start[a[1]]));
            const label = draft.plane === "xy" ? "floor" : draft.plane === "xz" ? "wall-y" : "wall-x";
            return `build ${label} ${w}×${d}×${boxH} — release to commit, wheel sets height, X for Cut, Esc cancels`;
          })()
        : `drag on grid (z=${gridZ}) or a wall face to build a ${boxH}-thick block · X for Cut · right-drag orbits`))
    : effectiveTool === "face"
      ? (hoverFace
        ? `face: ${hoverTex ?? "?"} — ${paintTexture ? `click paints ${paintTexture} · drag sweeps · Shift+click whole brush` : "pick a texture in Textures first"}`
        : "hover a face to preview it · click paints one face · drag paints many · Shift+click paints whole brush")
      : effectiveTool === "move"        ? (cornerDrag
          ? `expand ${fmtExpand(cornerDrag.totals)}${cornerDrag.locked != null ? ` · ${"XYZ"[cornerDrag.locked]} locked (Shift frees)` : ""} — release to apply · Esc cancels`
          : faceDrag
          ? `face ${["-X", "+X", "-Y", "+Y", "-Z", "+Z"][faceDrag.face]} ${fmtExpand(faceDrag.totals)} — release to apply · Esc cancels`
          : dragDelta
          ? `moving ${selectedIds.length} · ${fmtDelta(dragDelta)}${snap ? " (snap 8)" : ""} — release to drop`
          : "move: drag the gizmo · corners resize (axis-locked, Shift = free) · diamonds move one face · right-drag orbit · wheel zoom")
        : effectiveTool === "terraform"
          ? `terraform ${terraMode}: drag to sculpt ground slabs · strength ${terraStrength} · radius ${terraRadius} · left-click stamps once · right-drag orbits · Esc cancels`
        : effectiveTool === "waypoint"
          ? (wpMode === "link"
            ? `waypoint link: click a node, then another to toggle a link${wpForceJump ? " (force-jump on)" : ""} · click empty ground to drop+link · Esc done`
            : "waypoint drop: click to drop nodes at feet (auto-links ≤400u) · drag nodes to move · link mode connects pairs · right-drag orbits · Esc cancels")
        : "select only — clicks never place · Ctrl+click adds · Alt+click spawn = Play Here · Ctrl+G groups · right-click menu · dbl-click path inserts · right-drag orbit · wheel zoom");

  return (
    <div data-testid="viewport" style={{ position: "relative", width: "100%", height: "100%", minHeight: 300 }}>
      <div ref={mount} style={{ position: "absolute", inset: 0 }} />
      {playing && <SimHud />}
      {ctxMenu && (
        <div data-testid="ctx-menu" style={{ position: "fixed", left: Math.min(ctxMenu.x, window.innerWidth - 280), top: Math.max(4, Math.min(ctxMenu.y, window.innerHeight - ctxMenu.items.length * 30 - 60)), width: 264, background: "#14181f", border: "1px solid #3b82f6", borderRadius: 8, padding: 6, zIndex: 60, boxShadow: "0 8px 24px rgba(0,0,0,.5)" }} onClick={(e) => e.stopPropagation()}>
          <div style={{ fontSize: 11, color: "#9aa", padding: "2px 6px 6px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ctxMenu.title}</div>
          {ctxMenu.items.map((it, i) => (
            <button key={i} className="secondary" disabled={it.disabled} style={{ display: "block", width: "100%", textAlign: "left", fontSize: 12, marginBottom: 2, ...(it.danger ? { color: "#f87171" } : {}) }} onClick={() => { const a = it.action; closeMenu(); a?.(); }}>{it.label}</button>
          ))}
        </div>
      )}
      <div style={{ position: "absolute", left: 8, top: 8, display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
        <button className="secondary" style={{ fontSize: 12 }} onClick={() => setViewSeq((n) => n + 1)} title="Fit camera to map">Reset view</button>
        <button className="secondary" style={{ fontSize: 12 }} onClick={() => { setCamMode(camMode === "rts" ? "interior" : "rts"); setViewSeq((n) => n + 1); }} title={camMode === "rts" ? "RTS top-down view — click for the interior three-quarter view" : "Interior three-quarter view — click for the RTS top-down view"}>view: {camMode === "rts" ? "RTS" : "interior"}</button>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, fontSize: 12, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>
          <input type="checkbox" checked={layers.grid.visible} onChange={(e) => setLayer("grid", { visible: e.target.checked })} /> grid
        </label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, fontSize: 12, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>
          <input type="checkbox" checked={showTextures} onChange={(e) => setShowTextures(e.target.checked)} /> textures
        </label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, fontSize: 12, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="OFF (default): textured faces sit on clay-brown so true paint reads. ON: legacy look with the green view tint under textures too. Flat mode always shows the tint.">
          <input type="checkbox" checked={tintInTextured} onChange={(e) => setTintInTextured(e.target.checked)} /> tint
        </label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, fontSize: 12, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="B1 sketch view: texture-less architect diagram — paper fills, ink edges, paper backdrop, no env. Entity markers stay as symbols.">
          <input type="checkbox" checked={sketch} onChange={(e) => setSketch(e.target.checked)} /> sketch
        </label>
        {paintTexture && (
          <span style={{ fontSize: 12, background: "rgba(59,130,246,.25)", border: "1px solid #3b82f6", padding: "4px 8px", borderRadius: 6 }}>
            paint: <code>{paintTexture}</code> <button onClick={() => setPaintTexture(null)}>stop</button>
          </span>
        )}
      </div>
      {tool === "box" && !playing && (
        <div style={{ position: "absolute", left: 8, top: 44, display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <span style={{ display: "flex", background: "rgba(0,0,0,.55)", padding: 4, borderRadius: 6, gap: 4 }}>
            <button className={boxMode === "build" ? "" : "secondary"} style={{ fontSize: 12 }} title="Build blocks (X toggles)" onClick={() => setBoxMode("build")}>Build</button>
            <button className={boxMode === "cut" ? "" : "secondary"} style={{ fontSize: 12 }} title="Rectangle cut one brush — through-cut (X toggles)" onClick={() => setBoxMode("cut")}>Cut</button>
          </span>
          {boxMode === "cut" ? (
            <span style={{ display: "flex", background: "rgba(0,0,0,.55)", padding: 4, borderRadius: 6, gap: 4 }}>
              <button className={cutMode === "in" ? "" : "secondary"} style={{ fontSize: 12 }} title="Keep only the rect (T flips)" onClick={() => setCutMode("in")}>In</button>
              <button className={cutMode === "out" ? "" : "secondary"} style={{ fontSize: 12 }} title="Remove the rect — punch hole (T flips)" onClick={() => setCutMode("out")}>Out</button>
            </span>
          ) : (
            <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>thick
              <input type="number" min={8} step={8} value={boxH} onChange={(e) => setBoxH(Math.max(8, Number(e.target.value) || 8))} style={{ width: 64 }} />
            </label>
          )}
          <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>grid z
            <input type="number" step={8} value={gridZ} onChange={(e) => setGridZ(Number(e.target.value) || 0)} style={{ width: 64 }} />
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>
            <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> snap 8
          </label>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>{boxMode === "cut" ? "drag on ONE face: rect carves that brush only" : "drag a rect, wheel sets height, release to commit"}</span>
        </div>
      )}
      {tool === "face" && !playing && paintTexture && (
        <div style={{ position: "absolute", left: 8, top: 44, display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>drag paints many · Shift+click = whole brush</span>
        </div>
      )}
      {tool === "terraform" && !playing && (
        <div style={{ position: "absolute", left: 8, top: 44, display: "flex", gap: 6, alignItems: "center", fontSize: 12, flexWrap: "wrap", maxWidth: "70%" }}>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center" }}>
            {(["raise", "lower", "smooth", "flatten", "slope"] as const).map((m) => (
              <button key={m} className={terraMode === m ? "" : "secondary"} style={{ fontSize: 12 }} title={m === "raise" ? "Grow tiles upward" : m === "lower" ? "Carve tiles downward (small radius = potholes)" : m === "smooth" ? "Relax tiles toward the neighborhood mean" : m === "flatten" ? "Level every tile in radius to one height" : "Tilt tile tops toward neighbor heights for smooth ramps"} onClick={() => setTerraMode(m)}>{m}</button>
            ))}
          </span>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="Vertical delta per stamp">step
            <input type="number" min={8} step={8} value={terraStrength} onChange={(e) => setTerraStrength(Math.max(8, Math.round(Number(e.target.value) || 8) / 8) * 8)} style={{ width: 56 }} />
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="Horizontal reach of each stamp">radius
            <input type="number" min={64} step={64} value={terraRadius} onChange={(e) => setTerraRadius(Math.max(64, Math.round(Number(e.target.value) || 64)))} style={{ width: 64 }} />
          </label>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center" }}>
            {(["linear", "smooth"] as const).map((f) => (
              <button key={f} className={terraFalloff === f ? "" : "secondary"} style={{ fontSize: 12 }} title={f === "linear" ? "Cone falloff" : "Cosine falloff (softer hills)"} onClick={() => setTerraFalloff(f)}>{f}</button>
            ))}
          </span>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="Brushes taller than this are left alone (walls, houses stay put)">max slab
            <input type="number" min={8} step={8} value={terraMaxSlab} onChange={(e) => setTerraMaxSlab(Math.max(8, Math.round(Number(e.target.value) || 8) / 8) * 8)} style={{ width: 56 }} />
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="Off: brushes taller than Max slab H are skipped (walls stay put). On: the solid under the cursor sculpts anyway — radius still scopes the stamp">
            <input type="checkbox" checked={terraTall} onChange={(e) => setTerraTall(e.target.checked)} /> tall
          </label>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center" }} title="Lay a fresh patch of ground tiles at the cursor (grid Z)">
            tile <input type="number" min={16} step={8} value={terraTile} onChange={(e) => setTerraTile(Math.max(16, Math.round(Number(e.target.value) || 16) / 8) * 8)} style={{ width: 56 }} />
            <input type="number" min={1} max={32} value={terraPatchW} onChange={(e) => setTerraPatchW(Math.max(1, Math.min(32, Number(e.target.value) || 1)))} style={{ width: 44 }} title="tiles wide" />×<input type="number" min={1} max={32} value={terraPatchH} onChange={(e) => setTerraPatchH(Math.max(1, Math.min(32, Number(e.target.value) || 1)))} style={{ width: 44 }} title="tiles deep" />
            <button className="secondary" style={{ fontSize: 12 }} onClick={() => {
              const c = terraHoverRef.current;
              const st = useProject.getState();
              if (!c) { st.showToast("Hover the ground first, then build the patch"); return; }
              const r = st.terrainPatch({ cx: c[0], cy: c[1], tilesX: terraPatchW, tilesY: terraPatchH, tile: terraTile, baseZ: gridZ, texture: paintTexture ?? DEFAULT_PAINT_TEXTURE });
              st.showToast(r.placed ? `Patch: ${r.placed} tiles laid${r.skipped ? ` (${r.skipped} blocked)` : ""}` : "Patch blocked — every tile overlaps solid (O allows)");
            }}>build patch</button>
          </span>
        </div>
      )}
      {tool === "waypoint" && !playing && (
        <div style={{ position: "absolute", left: 8, top: 44, display: "flex", gap: 6, alignItems: "center", fontSize: 12, flexWrap: "wrap", maxWidth: "70%" }}>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center" }}>
            {(["drop", "link"] as const).map((m) => (
              <button key={m} className={wpMode === m ? "" : "secondary"} style={{ fontSize: 12 }} title={m === "drop" ? "Click empty space to drop a node (auto-links ≤400u)" : "Click two nodes to toggle their link"} onClick={() => setWpMode(m)}>{m}</button>
            ))}
          </span>
          {wpMode === "link" && (
            <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="New links from A→B force a jump (the -999 .wnt suffix)">
              <input type="checkbox" checked={wpForceJump} onChange={(e) => setWpForceJump(e.target.checked)} /> jump
            </label>
          )}
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="cyan = routed, orange = orphan (no links yet)">
            {wpCount} node{wpCount === 1 ? "" : "s"}{wpOrphans > 0 ? ` · ${wpOrphans} orphan${wpOrphans === 1 ? "" : "s"}` : ""}
          </span>
          {wpSel && (
            <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
              <b>{wpSel.id}</b>
              {WAYPOINT_FLAGS.map((f) => (
                <label key={f.bit} style={{ flexDirection: "row", alignItems: "center", gap: 2, margin: 0, fontSize: 11 }} title={`${f.hint} (0x${f.bit.toString(16)})`}>
                  <input
                    type="checkbox"
                    checked={(wpSel.flags & f.bit) !== 0}
                    onChange={(e) => setWaypointFlags(wpSel.id, e.target.checked ? wpSel.flags | f.bit : wpSel.flags & ~f.bit)}
                  /> {f.label}
                </label>
              ))}
              <label style={{ flexDirection: "row", alignItems: "center", gap: 2, margin: 0, fontSize: 11 }} title="Goal weight (WPFLAG_GOALPOINT relevance)">wt
                <input type="number" min={0} value={wpSel.weight} onChange={(e) => setWaypointWeight(wpSel.id, Math.max(0, Number(e.target.value) || 0))} style={{ width: 52 }} />
              </label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 2, margin: 0, fontSize: 11 }} title="Node height (feet Z)">z
                <input type="number" step={8} value={Math.round(wpSel.pos[2])} onChange={(e) => { const z = Number(e.target.value); if (Number.isFinite(z)) moveWaypoint(wpSel.id, [wpSel.pos[0], wpSel.pos[1], Math.round(z / 8) * 8]); }} style={{ width: 64 }} />
              </label>
              <button className="secondary" style={{ fontSize: 11 }} title="Delete this node (links to it prune automatically, one undo step)" onClick={() => deleteWaypoint(wpSel.id)}>del</button>
            </span>
          )}
          {!wpSel && wpSelCount > 1 && (
            <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>{wpSelCount} selected — click one to edit flags</span>
          )}
        </div>
      )}
      {tool === "waypoint" && !playing && (
        <div style={{ position: "absolute", left: 8, top: 44, display: "flex", gap: 6, alignItems: "center", fontSize: 12, flexWrap: "wrap", maxWidth: "70%" }}>
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center" }}>
            {(["drop", "link"] as const).map((m) => (
              <button key={m} className={wpMode === m ? "" : "secondary"} style={{ fontSize: 12 }} title={m === "drop" ? "Click empty space to drop a node (auto-links ≤400u)" : "Click two nodes to toggle their link"} onClick={() => setWpMode(m)}>{m}</button>
            ))}
          </span>
          {wpMode === "link" && (
            <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0, background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="New links from A→B force a jump (the -999 .wnt suffix)">
              <input type="checkbox" checked={wpForceJump} onChange={(e) => setWpForceJump(e.target.checked)} /> jump
            </label>
          )}
          <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }} title="cyan = routed, orange = orphan (no links yet)">
            {wpCount} node{wpCount === 1 ? "" : "s"}{wpOrphans > 0 ? ` · ${wpOrphans} orphan${wpOrphans === 1 ? "" : "s"}` : ""}
          </span>
          {wpSel && (
            <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6, display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" }}>
              <b>{wpSel.id}</b>
              {WAYPOINT_FLAGS.map((f) => (
                <label key={f.bit} style={{ flexDirection: "row", alignItems: "center", gap: 2, margin: 0, fontSize: 11 }} title={`${f.hint} (0x${f.bit.toString(16)})`}>
                  <input
                    type="checkbox"
                    checked={(wpSel.flags & f.bit) !== 0}
                    onChange={(e) => setWaypointFlags(wpSel.id, e.target.checked ? wpSel.flags | f.bit : wpSel.flags & ~f.bit)}
                  /> {f.label}
                </label>
              ))}
              <label style={{ flexDirection: "row", alignItems: "center", gap: 2, margin: 0, fontSize: 11 }} title="Goal weight (WPFLAG_GOALPOINT relevance)">wt
                <input type="number" min={0} value={wpSel.weight} onChange={(e) => setWaypointWeight(wpSel.id, Math.max(0, Number(e.target.value) || 0))} style={{ width: 52 }} />
              </label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 2, margin: 0, fontSize: 11 }} title="Node height (feet Z)">z
                <input type="number" step={8} value={Math.round(wpSel.pos[2])} onChange={(e) => { const z = Number(e.target.value); if (Number.isFinite(z)) moveWaypoint(wpSel.id, [wpSel.pos[0], wpSel.pos[1], Math.round(z / 8) * 8]); }} style={{ width: 64 }} />
              </label>
              <button className="secondary" style={{ fontSize: 11 }} title="Delete this node (links to it prune automatically, one undo step)" onClick={() => deleteWaypoint(wpSel.id)}>del</button>
            </span>
          )}
          {!wpSel && wpSelCount > 1 && (
            <span style={{ background: "rgba(0,0,0,.55)", padding: "4px 8px", borderRadius: 6 }}>{wpSelCount} selected — click one to edit flags</span>
          )}
        </div>
      )}
      {planInset && (
        <>
          <div style={{ position: "absolute", right: PLAN_MARGIN, bottom: PLAN_BOTTOM, width: PLAN_PX, height: PLAN_PX, border: "1px solid #3b82f6", borderRadius: 8, pointerEvents: "none" }} />
          <div style={{ position: "absolute", right: PLAN_MARGIN + 6, bottom: PLAN_BOTTOM + PLAN_PX - 26, display: "flex", gap: 4, alignItems: "center" }}>
            <span style={{ fontSize: 10, color: "#9aa", background: "rgba(0,0,0,.55)", padding: "1px 6px", borderRadius: 4 }}>PLAN · top-down · ±{planHalf}u</span>
            <button className="secondary" style={{ fontSize: 11, padding: "1px 6px" }} title="Zoom plan in" onClick={() => setPlanHalf(planHalf / 1.25)}>+</button>
            <button className="secondary" style={{ fontSize: 11, padding: "1px 6px" }} title="Zoom plan out" onClick={() => setPlanHalf(planHalf * 1.25)}>−</button>
            <button className="secondary" style={{ fontSize: 11, padding: "1px 6px" }} title="Hide plan inset (Layers tab re-opens it)" onClick={() => setPlanInset(false)}>×</button>
          </div>
        </>
      )}
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, display: "flex", gap: 12, alignItems: "center", fontSize: 12, background: "rgba(0,0,0,.65)", padding: "4px 10px", color: "#b9c0c9", pointerEvents: "none" }}>
        <span style={{ color: "#fff" }}>{selLabel}</span>
        <span>{assetRoots.length > 0 ? `${assetRoots.length} asset root${assetRoots.length === 1 ? "" : "s"}` : "no asset root"}</span>
        <span style={{ flex: 1 }} />
        <span>{statusHint}</span>
      </div>
    </div>
  );
}
