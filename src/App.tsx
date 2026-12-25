import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
const Viewport = lazy(() => import("./components/Viewport"));
import EventGraph from "./components/EventGraph";
import Inspector from "./components/Inspector";
import LayersTab from "./components/LayersTab";
import PlacePanel from "./components/PlacePanel";
import TexturePanel from "./components/TexturePanel";
import PackPanel from "./components/PackPanel";
import CompileLog from "./components/CompileLog";
import WorkflowChecklist from "./components/WorkflowChecklist";
import ToolRail from "./components/ToolRail";
import MapSetupDialog from "./components/MapSetupDialog";
import GameDataDialog from "./components/GameDataDialog";
import ShortcutsDialog from "./components/ShortcutsDialog";
import CommandPalette from "./components/CommandPalette";
import MoveByDialog from "./components/MoveByDialog";
import MusicBar from "./components/MusicBar";
import SnapshotsPanel from "./components/SnapshotsPanel";
import snapshotsIcon from "./assets/categories/snapshots.png";
import { useProject, type AsideTab, type DrawerTab } from "./store";
import layersIcon from "./assets/categories/layers.png";
import placeTabIcon from "./assets/categories/place.png";
import inspectorIcon from "./assets/categories/inspector.png";
import texturesIcon from "./assets/categories/textures.png";
import packIcon from "./assets/categories/pack.png";
import scenarioIcon from "./assets/categories/scenario.png";
import referenceIcon from "./assets/categories/reference.png";
import ScenarioPanel from "./components/ScenarioPanel";
import ReferencePanel from "./components/ReferencePanel";
import ReferenceViewer from "./components/ReferenceViewer";
import ReferenceSidePane from "./components/ReferenceSidePane";
import graphIcon from "./assets/categories/graph.png";
import consoleIcon from "./assets/categories/console.png";
import checklistIcon from "./assets/categories/checklist.png";
import { validateProject } from "./lib/validation";
import { saveProject, compileCurrentMap, convertBsp } from "./lib/tauriActions";
import { parseMap, serializeMapForCompiler } from "./lib/mapParser";
import { canonicalizeImportedDoc } from "./lib/mapCanonical";
import { normalizeDecodedOrigins } from "./lib/importNormalize";
import { BSP_IMPORT_EVENT, parseBsp } from "./lib/bsp";
import { restoreImportedUvs } from "./lib/uvRestore";
import { brushBBox, entityAnchor } from "./lib/gizmo";
import { buildCordonDoc } from "./lib/cordon";
import { serializeProject, parseProjectFile } from "./lib/projectFile";
import { readAutosave, writeAutosaveText } from "./lib/autosave";
import { isTauri, resolveTextureSize, scanTauriAssetDir } from "./lib/assets";
import { listProjectFiles } from "./lib/projects";
import { brickRef } from "./lib/bricks";
import Toast from "./components/Toast";
import { kashyyykPresets, embeemapPresets } from "./types/presets";
import { createEmptyMap, NEW_MAP_PRESETS, type NewMapPreset } from "./lib/newmap";
import { createEmptySiege } from "./types/siege";
import { createDefaultTeamConfig } from "./lib/mbtc";
import { tutorialScaleScript } from "./types/icarus";
import { isSoftwareRenderer } from "./lib/glInfo";

const TAB_ICONS: Record<AsideTab, string> = {
  layers: layersIcon, place: placeTabIcon, inspector: inspectorIcon, textures: texturesIcon, pack: packIcon, scenario: scenarioIcon, reference: referenceIcon
};
/** Display labels for tabs whose id is not user-facing. */
const TAB_LABELS: Partial<Record<AsideTab, string>> = { scenario: "scen. config" };
const DRAWER_ICONS: Record<DrawerTab, string> = {
  graph: graphIcon, console: consoleIcon, checklist: checklistIcon, snapshots: snapshotsIcon
};
/** Decorative tab glyphs — empty alt keeps button accessible names (and tests) on the text. */
const tabGlyph = { width: 15, height: 15, verticalAlign: -2 } as const;

/** Default folder for project files (Windows-only v1; change with the Folder button). */
const DEFAULT_PROJECT_DIR = "D:\\EmBeeMap\\Test_Make_Maps";
const PROJECT_DIR_KEY = "emmeemap.projectDir";
const projectDirName = (p: string): string => p.replace(/[\\/][^\\/]*$/, "");

export default function App() {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const setMapName = useProject((s) => s.setMapName);
  const tab = useProject((s) => s.asideTab);
  const setTab = useProject((s) => s.setAsideTab);
  const referenceLayout = useProject((s) => s.referenceLayout);
  const drawerTab = useProject((s) => s.drawerTab);
  const setDrawerTab = useProject((s) => s.setDrawerTab);
  const [log, setLog] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [drawerH, setDrawerH] = useState(420);
  // Bottom drawer: default open until first toggled (first-run onboarding), then sticky (persisted in the store).
  const drawerOpen = useProject((s) => s.drawerOpen);
  const setDrawerOpen = useProject((s) => s.setDrawerOpen);
  const [showSetup, setShowSetup] = useState(false);
  const [showGameData, setShowGameData] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const paletteOpen = useProject((s) => s.paletteOpen);
  const moveDialogOpen = useProject((s) => s.moveDialogOpen);
  const assetVersion = useProject((s) => s.assetVersion);
  const rendererInfo = useProject((s) => s.rendererInfo);
  const glStats = useProject((s) => s.glStats);
  const icarusScripts = useProject((s) => s.icarusScripts);
  const teamConfigs = useProject((s) => s.teamConfigs);
  const layers = useProject((s) => s.layers);
  const loadProject = useProject((s) => s.loadProject);
  const [showNew, setShowNew] = useState(false);
  const [newName, setNewName] = useState("mymap");
  // Projects quick-picker (Tauri only): .embeemap.json files in the project folder.
  const [showProjects, setShowProjects] = useState(false);
  const [projectFiles, setProjectFiles] = useState<string[]>([]);
  const [projectsNote, setProjectsNote] = useState("");
  const [loadingProject, setLoadingProject] = useState<string | null>(null);
  const [compiling, setCompiling] = useState(false);
  const compilingRef = useRef(false); // single-flight sidecar: no interleaved logs
  // Header action strip: narrower-than-fullscreen windows scroll it instead of
  // clipping buttons (left cluster stays pinned). Wheel-up = right, wheel-down = left.
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = actionsRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // real horizontal scroll passes through
      if (el.scrollWidth <= el.clientWidth + 1) return; // nothing clipped
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const [regionSrc, setRegionSrc] = useState("__selection");
  const selections = useProject((s) => s.selections);

  /** Cordon compile: carve the region (selection bbox or saved selection) down
   * to a clipped scratch map and compile it as <name>_region. Never touches
   * the release .bsp or the pack job. */
  const compileRegion = async () => {
    if (compilingRef.current) return;
    const st = useProject.getState();
    let box: { min: [number, number, number]; max: [number, number, number] } | null = null;
    let label = "";
    if (regionSrc === "__selection") {
      let min: [number, number, number] | null = null;
      let max: [number, number, number] | null = null;
      const eat = (p: [number, number, number]) => {
        if (!min || !max) { min = [...p]; max = [...p]; return; }
        for (let a = 0; a < 3; a++) {
          if (p[a] < (min as number[])[a]) (min as number[])[a] = p[a];
          if (p[a] > (max as number[])[a]) (max as number[])[a] = p[a];
        }
      };
      for (const id of st.selectedIds) {
        const e = st.mapDoc.entities.find((x) => x.id === id);
        if (e) { const a = entityAnchor(e); if (a) eat(a); }
      }
      for (const i of st.selectedWorld) {
        const b = st.mapDoc.worldBrushes[i];
        if (!b) continue;
        const bb = brushBBox(b);
        if (bb) { eat(bb.min); eat(bb.max); }
      }
      if (!min || !max) {
        setStatus("Select brushes/entities first (or pick a saved selection as the cordon source)");
        return;
      }
      box = { min, max };
      label = "selection";
    } else {
      const sel = st.selections[regionSrc];
      if (!sel) {
        setStatus(`Selection "${regionSrc}" is gone — pick another cordon source`);
        return;
      }
      box = { min: [...sel.min], max: [...sel.max] };
      label = regionSrc;
    }
    const carved = buildCordonDoc(st.mapDoc, box);
    if (!carved.mapDoc.worldBrushes.length) {
      setStatus(`Cordon "${label}" is empty — nothing to compile`);
      return;
    }
    compilingRef.current = true;
    setCompiling(true);
    try {
      setDrawerTab("console");
      setDrawerOpen(true);
      setLog((l) => [...l, `$ cordon compile "${label}": ${carved.worldKept} kept, ${carved.worldClipped} clipped, ${carved.worldDropped} dropped, ${carved.entities} entities`]);
      const gd = st.gameDir;
      const name = `${st.mapDoc.mapName}_region`;
      const r = await compileCurrentMap(serializeMapForCompiler(carved.mapDoc), name, "full", (line) => setLog((l) => [...l, line]), gd);
      setStatus(`region BSP → ${r} — devmap ${name} to walk it (scratch build; the release .bsp still comes from full Compile)`);
      setLog((l) => [...l, `devmap ${name} — scratch BSP, pack untouched`]);
    } catch (e) { setStatus(String(e)); }
    finally { compilingRef.current = false; setCompiling(false); }
  };
  const [preset, setPreset] = useState<NewMapPreset>("room");
  const openRef = useRef<HTMLInputElement>(null);
  const [projectDir, setProjectDir] = useState<string>(() => {
    try { return localStorage.getItem(PROJECT_DIR_KEY) || DEFAULT_PROJECT_DIR; }
    catch { return DEFAULT_PROJECT_DIR; }
  });
  const persistProjectDir = (dir: string) => {
    setProjectDir(dir);
    try { localStorage.setItem(PROJECT_DIR_KEY, dir); } catch { /* private mode — session only */ }
  };
  // The viewport play loop reads the project dir from the store for run files.
  useEffect(() => {
    useProject.getState().setProjectDir(projectDir);
  }, [projectDir]);

  const doNew = () => {
    const name = (newName.trim() || "mymap").replace(/[^A-Za-z0-9_-]/g, "") || "mymap";
    const siege0 = createEmptySiege(name, "Team1", "Team2");
    const t1 = siege0.blocks[siege0.teams.team1].UseTeam, t2 = siege0.blocks[siege0.teams.team2].UseTeam;
    loadProject({
      app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
      mapDoc: createEmptyMap(name, preset),
      siege: siege0,
      teamConfigs: {
        [t1]: createDefaultTeamConfig(t1, "Team 1", 1),
        [t2]: createDefaultTeamConfig(t2, "Team 2", 2)
      },
      icarusScripts: [tutorialScaleScript()],
      presets: [...kashyyykPresets(), ...embeemapPresets()]
    });
    useProject.getState().setTool("select");
    setShowNew(false);
    setTab("place");
  };

  const projectSnapshot = () => {
    const s = useProject.getState();
    return {
      mapDoc, siege, teamConfigs, icarusScripts, gameFiles: s.gameFiles, presets: s.presets, generatedSkies: s.generatedSkies,
      modelPack: s.modelPack, audioPack: s.audioPack, selections: s.selections, stamps: s.stamps,
      editor: { layers, groups: s.groups, brushTint: s.brushTint, brushSrc: s.brushSrc, referenceImages: s.referenceNames }
    };
  };

  const projectText = () => serializeProject(projectSnapshot());

  const downloadProject = (name: string) => {
    const text = projectText();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    setStatus(`project downloaded as ${name} (browser sandbox — use the desktop build to save to a folder)`);
  };
  /** Direct save into the project folder — no dialog friction, predictable path. */
  const doSaveProject = async () => {
    const name = `${mapDoc.mapName}.embeemap.json`;
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) { downloadProject(name); return; }
    try {
      const { mkdir, writeTextFile } = await import("@tauri-apps/plugin-fs");
      await mkdir(projectDir, { recursive: true });
      const dest = `${projectDir}\\${name}`;
      await writeTextFile(dest, projectText());
      // A copy for the agent workflow is ALSO mirrored as `current.embeemap.json`
      // so an external agent always has a stable filename to open.
      await writeTextFile(`${projectDir}\\current.embeemap.json`, projectText());
      setStatus(`project saved → ${dest} (and current.embeemap.json)`);
    } catch (e) { setStatus(`save failed: ${String(e)}`); }
    setDrawerTab("console");
    setDrawerOpen(true);
  };
  /** Pick a different folder/file via dialog; updates the working folder. */
  const doSaveAsProject = async () => {
    const name = `${mapDoc.mapName}.embeemap.json`;
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) { downloadProject(name); return; }
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      const dest = await save({
        defaultPath: `${projectDir}\\${name}`,
        filters: [{ name: "EmBeeMap project", extensions: ["json"] }],
      });
      if (!dest) return;
      await writeTextFile(dest, projectText());
      persistProjectDir(projectDirName(dest));
      setStatus(`project saved → ${dest}`);
    } catch (e) { setStatus(`save failed: ${String(e)}`); }
    setDrawerTab("console");
    setDrawerOpen(true);
  };
  const doPickFolder = async () => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) return;
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const dir = await open({ directory: true, defaultPath: projectDir, title: "Project folder" });
      if (!dir || Array.isArray(dir)) return;
      persistProjectDir(dir);
      setStatus(`project folder → ${dir}`);
    } catch (e) { setStatus(`folder pick failed: ${String(e)}`); }
  };

  const doOpenProject = async () => {
    if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const f = await open({ filters: [{ name: "EmBeeMap project", extensions: ["json"] }], defaultPath: projectDir });
      if (!f || Array.isArray(f)) return;
      persistProjectDir(projectDirName(f));
      try {
        loadProject(parseProjectFile(await readTextFile(f as string)));
        setStatus(`project opened ← ${f}`);
      } catch (e) { setStatus(String(e)); }
    } else {
      openRef.current?.click();
    }
    setDrawerTab("console");
    setDrawerOpen(true);
  };

  /** F3 one-click BSP import: pick a .bsp, decompile via the user's q3map2
   * (`-convert -format map -game ja`, same sidecar pattern as compile),
   * parse the converted text, and open it as a fresh editable project
   * (same assembly as New, so undo/journal/validation all apply). The
   * project folder is untouched — this opens a new unsaved project.
   * Reads projectDir from the store: the palette event listener below
   * captures this closure once. */
  const doImportBsp = async () => {
    if (typeof window === "undefined" || !("__TAURI_INTERNALS__" in window)) {
      setStatus("Import .bsp needs the Tauri shell (user-provided q3map2). Use a desktop build.");
      return;
    }
    try {
      const dir = useProject.getState().projectDir;
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { readFile, readTextFile } = await import("@tauri-apps/plugin-fs");
      const f = await open({ filters: [{ name: "Compiled map", extensions: ["bsp"] }], defaultPath: dir, title: "Pick a .bsp to decompile + open" });
      if (!f || Array.isArray(f)) return;
      setDrawerTab("console");
      setDrawerOpen(true);
      setLog((l) => [...l, `$ q3map2 convert: -convert -format map -game ja "${f}"`]);
      const outPath = await convertBsp(f as string, (line) => setLog((l) => [...l, line]));
      const text = await readTextFile(outPath);
      const stem = (f as string).split(/[\\/]/).pop()!.replace(/\.bsp$/i, "");
      const name = (stem.replace(/[^A-Za-z0-9_-]/g, "") || "mymap").slice(0, 48);
      const { doc, warnings } = parseMap(text, name);
      // UV restoration first (values), then canonical order: invert
      // convert's IMG/64 rescaling against the BSP's baked STs, verified
      // by forward re-bake. Wrapped so it can never block an import —
      // any failure keeps convert values (lib/uvRestore.ts).
      let uvNotes: string[] = [];
      try {
        const parsed = parseBsp(await readFile(f as string), { includeSurfaces: true });
        if (parsed.ok && parsed.surfaces.length) {
          const sizeCache = new Map<string, { w: number; h: number } | null>();
          const r = await restoreImportedUvs(doc, parsed.surfaces, (k) => resolveTextureSize(k, sizeCache));
          uvNotes = r.notes;
        } else if (!parsed.ok) {
          uvNotes = [`UV restore skipped (${parsed.error.code})`];
        }
      } catch (e) { uvNotes = [`UV restore skipped (${String(e)})`]; }
      // Origin normalization next (geometry): q3map2 -convert emits a
      // system/origin cube and shifts brush/patch geometry by +origin.
      // Must run AFTER UV restore (its shipped findShifted+refit handles
      // displaced geometry and recovers authored texdefs in the
      // absolute-coord frame) and BEFORE canonicalize (sort keys then
      // reflect restored geometry). Wrapped like the UV block so it can
      // never block an import — any failure proceeds unnormalized.
      let originNotes: string[] = [];
      try { originNotes = normalizeDecodedOrigins(doc); }
      catch (e) { originNotes = [`origin normalization skipped (${String(e)})`]; }
      // Canonical import order: convert emits lump order (arbitrary);
      // sorting here gives every import of the same .bsp the same doc
      // order. Pure reorder + volatile-key strip — no numbers rewritten,
      // no tokens touched (see lib/mapCanonical.ts).
      const canonNotes = canonicalizeImportedDoc(doc);
      const siege0 = createEmptySiege(name, "Team1", "Team2");
      const t1 = siege0.blocks[siege0.teams.team1].UseTeam, t2 = siege0.blocks[siege0.teams.team2].UseTeam;
      loadProject({
        app: "EmBeeMap", version: 1, savedAt: new Date().toISOString(),
        mapDoc: { ...doc, mapName: name },
        siege: siege0,
        teamConfigs: {
          [t1]: createDefaultTeamConfig(t1, "Team 1", 1),
          [t2]: createDefaultTeamConfig(t2, "Team 2", 2)
        },
        icarusScripts: [tutorialScaleScript()],
        presets: [...kashyyykPresets(), ...embeemapPresets()]
      });
      useProject.getState().setTool("select");
      setTab("place");
      setStatus(`imported ${doc.worldBrushes.length} brushes, ${doc.entities.length} entities from ${stem}.bsp (decompiled — check validation)${warnings.length ? ` · ${warnings.length} parse notes` : ""}${canonNotes.length ? ` · normalized: ${canonNotes.join("; ")}` : ""}${uvNotes.length ? ` · UV: ${uvNotes.join("; ")}` : ""}${originNotes.length ? ` · origin: ${originNotes.join("; ")}` : ""}`);
    } catch (e) { setStatus(`import failed: ${String(e)}`); }
  };

  // Palette `bsp:import` fans out here (App owns log/status/drawer).
  useEffect(() => {
    const onImport = () => { void doImportBsp(); };
    window.addEventListener(BSP_IMPORT_EVENT, onImport);
    return () => window.removeEventListener(BSP_IMPORT_EVENT, onImport);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Projects picker: re-scan the project folder for .embeemap.json saves. */
  const openProjects = async () => {
    setShowProjects(true);
    setProjectsNote("scanning…");
    try {
      const { readDir } = await import("@tauri-apps/plugin-fs");
      const entries = await readDir(projectDir);
      setProjectFiles(listProjectFiles(entries.filter((e) => !e.isDirectory).map((e) => e.name ?? "")));
      setProjectsNote("");
    } catch (e) {
      setProjectFiles([]);
      setProjectsNote(`couldn't list ${projectDir}: ${String(e)}`);
    }
  };

  /** Projects picker: load a save straight from the folder, no file dialog. */
  const loadProjectPath = async (name: string) => {
    setLoadingProject(name);
    try {
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const dest = `${projectDir}\\${name}`;
      loadProject(parseProjectFile(await readTextFile(dest)));
      setStatus(`project opened ← ${dest}`);
    } catch (e) { setStatus(`open failed: ${String(e)}`); }
    setLoadingProject(null);
    setShowProjects(false);
    setDrawerTab("console");
    setDrawerOpen(true);
  };

  const presets = useProject((s) => s.presets);
  const generatedSkies = useProject((s) => s.generatedSkies);
  const paintTexture = useProject((s) => s.paintTexture);
  const issues = useMemo(() => validateProject(mapDoc, siege, icarusScripts, presets, generatedSkies), [mapDoc, siege, assetVersion, icarusScripts, presets, generatedSkies]);
  const errs = issues.filter((i) => i.severity === "error").length;
  const warns = issues.filter((i) => i.severity !== "error").length;

  // Crash-proof sandbox: snapshot the doc every 30s + on unload; a snapshot from
  // a previous session restores on boot with a toast (New map starts fresh).
  // Explicit project files stay the source of truth.
  const lastAutosaved = useRef("");
  useEffect(() => {
    const snap = () => {
      const text = serializeProject(projectSnapshot());
      if (text === lastAutosaved.current) return;
      if (writeAutosaveText(text)) lastAutosaved.current = text;
    };
    const timer = setInterval(snap, 30000);
    window.addEventListener("beforeunload", snap);
    return () => { clearInterval(timer); window.removeEventListener("beforeunload", snap); };
  }, []);
  // Boot restore (once): an autosave from a previous session wins over the sample.
  useEffect(() => {
    const auto = readAutosave();
    if (!auto) return;
    try {
      useProject.getState().loadProject(auto);
      useProject.getState().armPlacement(brickRef("floor"));
      const when = (() => { try { return new Date(auto.savedAt).toLocaleTimeString(); } catch { return "last session"; } })();
      useProject.getState().showToast(`Restored autosave from ${when} — New map starts fresh`);
    } catch {
      /* corrupt snapshot — boot the sample instead */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // GameData auto-detect (once, Tauri only): no stored gameDir → probe the
  // usual install homes, link + index the first hit. Explicit choices win;
  // failures are silent (manual linking in Pack/Textures keeps working).
  useEffect(() => {
    if (!isTauri()) return;
    if (useProject.getState().gameDir) return;
    (async () => {
      try {
        const [{ exists, readDir }, { probeGameData }] = await Promise.all([
          import("@tauri-apps/plugin-fs"),
          import("./lib/gamedata")
        ]);
        const found = await probeGameData({
          exists: (p) => exists(p),
          readDir: async (p) => (await readDir(p)).map((e) => e.name)
        });
        if (!found) return;
        const s = useProject.getState();
        if (s.gameDir) return; // user picked one meanwhile
        s.setGameDir(found);
        await scanTauriAssetDir(found);
        s.setAssetRoots();
        s.showToast("Found Jedi Academy — base textures linked");
      } catch {
        /* offline, uninstalled, or locked down — manual linking still works */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <header style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "nowrap", padding: "8px 12px", borderBottom: "1px solid #2a2f37" }}>
        <b style={{ flexShrink: 0 }}>EmBeeMap</b>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: "0 0 auto", whiteSpace: "nowrap" }}>Map
          <input value={mapDoc.mapName} onChange={(e) => setMapName(e.target.value.replace(/[^A-Za-z0-9_-]/g, ""))} style={{ width: 160 }} />
        </label>
        <span style={{ fontSize: 12, whiteSpace: "nowrap", flex: "0 0 auto", color: errs ? "#f87171" : "#4ade80" }}>
          {errs === 0 && warns === 0 ? "all checks pass" : errs === 0 ? `ready to play with · ${warns} warning${warns === 1 ? "" : "s"}` : `${errs} errors · ${warns} warnings`}
        </span>
        <div ref={actionsRef} className="hscroll" title="scroll sideways for more actions (mouse wheel works here)" style={{ flex: 1, minWidth: 0, display: "flex", gap: 8, alignItems: "center", flexWrap: "nowrap", overflowX: "auto", paddingBottom: 2 }}>
        <span className="hgroup" title="project files">
          <button className="secondary" onClick={() => setShowNew(true)}>New</button>
          <button className="secondary" onClick={doOpenProject} title="Load a .embeemap.json project from disk">Load project</button>
          {isTauri() && <button className="secondary" onClick={openProjects} title={`Pick a save from the project folder (${projectDir})`}>Projects</button>}
          <button className="secondary" onClick={doSaveProject} title={`Save directly to ${projectDir}`}>Save project</button>
          <button className="secondary" onClick={doSaveAsProject} title="Choose another file/folder">Save as…</button>
          <button className="secondary" onClick={doPickFolder} title="Change the project folder (currently used by Save project and Load project)">Folder…</button>
          <button className="secondary" onClick={() => setShowSetup(true)}>Map setup</button>
          <button className="secondary" onClick={() => setShowGameData(true)} title="Edit MB2/JA game text assets (FA classes, team rosters, NPCs, sabers, shaders)">Game data</button>
          <button className="secondary" title="Keyboard shortcuts (rebindable in the list)" onClick={() => setShowShortcuts(true)}>Hotkey Shortcuts</button>
        </span>
        <span className="hdiv" />
        <span className="hgroup" title="build outputs">
        <input ref={openRef} type="file" accept=".json" style={{ display: "none" }} onChange={async (e) => {
          const f = e.target.files?.[0];
          if (!f) return;
          try {
            loadProject(parseProjectFile(await f.text()));
            setStatus(`project opened ← ${f.name}`);
          } catch (err) { setStatus(String(err)); }
          e.target.value = "";
        }} />
        <button onClick={async () => {
          try { setStatus(await saveProject(mapDoc, siege)); } catch (e) { setStatus(String(e)); }
          setDrawerTab("console");
          setDrawerOpen(true);
        }}>Save .map + .siege</button>
        <button className="secondary" disabled={compiling} onClick={async () => {
          if (compilingRef.current) return; // double-click guard: one sidecar at a time
          compilingRef.current = true;
          setCompiling(true);
          try {
            setDrawerTab("console");
            setDrawerOpen(true);
            setLog((l) => [...l, `$ q3map2 stages: -bsp -meta, then -light (meta has no .prt, so no -vis)`]);
            const gd = useProject.getState().gameDir;
            const r = await compileCurrentMap(serializeMapForCompiler(mapDoc), mapDoc.mapName, "full", (line) => setLog((l) => [...l, line]), gd);
            setStatus(r);
            // Auto-attach the compiled BSP so the Pack tab is ready without a manual pick.
            if (gd) {
              try {
                const { readFile } = await import("@tauri-apps/plugin-fs");
                const data = await readFile(r);
                useProject.getState().setPackJob({ bsp: { fileName: `${mapDoc.mapName}.bsp`, data } });
                setLog((l) => [...l, `attached ${mapDoc.mapName}.bsp to pack job`]);
              } catch (e) { setLog((l) => [...l, `bsp attach skipped: ${String(e)}`]); }
            }
          } catch (e) { setStatus(String(e)); }
          finally { compilingRef.current = false; setCompiling(false); }
        }}>{compiling ? "Compiling…" : "Compile (q3map2)"}</button>
        <button className="secondary" title="Decompile a .bsp into an editable project via the user's q3map2 (-convert -format map -game ja). Lossy by nature — validation will show what didn't survive." onClick={() => { void doImportBsp(); }}>Import .bsp</button>
        <select value={regionSrc} onChange={(e) => setRegionSrc(e.target.value)} title="Cordon source: current selection or a saved selection" style={{ fontSize: 12, maxWidth: 140 }}>
          <option value="__selection">selection</option>
          {Object.keys(selections).sort().map((n) => <option key={n} value={n}>sel: {n}</option>)}
        </select>
        <button className="secondary" disabled={compiling} onClick={compileRegion} title="Compile only this region (clipped scratch BSP named <map>_region — pack untouched)">Compile region</button>
        <button
          className="secondary"
          title="q3map2 is GPL-2.0 and not bundled — open the NetRadiant-custom releases page to download q3map2.exe, then drop it beside the app or on PATH"
          onClick={async () => {
            const url = "https://github.com/Garux/netradiant-custom/releases";
            try {
              if (typeof window !== "undefined" && "__TAURI_INTERNALS__" in window) {
                const { open } = await import("@tauri-apps/plugin-shell");
                await open(url);
                return;
              }
            } catch { /* fall through to window.open */ }
            window.open(url, "_blank", "noopener");
          }}
        >Get q3map2…</button>
        </span>
        <span className="hdiv" />
        <span className="hgroup" title="scenario music — audition the map's own tracks while you build">
        <MusicBar />
        </span>
        </div>
      </header>

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <ToolRail />
        <div style={{ flex: 2, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ flex: 1, minHeight: 300 }}>
            <Suspense fallback={<div style={{ padding: 16, fontSize: 12, color: "#9aa" }}>Loading 3D viewport…</div>}>
              <Viewport />
            </Suspense>
          </div>
          {drawerOpen ? (
            <>
              <div
                title="drag to resize"
            onMouseDown={(e) => {
              e.preventDefault();
              const startY = e.clientY, startH = drawerH;
              const move = (ev: MouseEvent) => setDrawerH(Math.min(Math.max(220, startH + startY - ev.clientY), window.innerHeight * 0.75));
              const up = () => window.removeEventListener("mousemove", move);
              window.addEventListener("mousemove", move);
              window.addEventListener("mouseup", up, { once: true });
            }}
            style={{ height: 8, cursor: "ns-resize", borderTop: "1px solid #2a2f37", background: "#1a1e24" }}
          />
          <div style={{ padding: "4px 8px", display: "flex", gap: 6, alignItems: "center" }}>
            <button className="secondary" style={{ fontSize: 12 }} onClick={() => setDrawerOpen(false)} title="Hide the bottom drawer entirely">
              ▾ drawer
            </button>
            {(["graph", "console", "checklist", "snapshots"] as DrawerTab[]).map((t) => (
              <button key={t} className={drawerTab === t ? "" : "secondary"} style={{ fontSize: 12 }} onClick={() => { setDrawerTab(t); setDrawerOpen(true); }}>
                <img src={DRAWER_ICONS[t]} alt="" style={tabGlyph} /> {t}{t === "console" && (errs + warns > 0 ? ` (${errs + warns})` : "")}
              </button>
            ))}
            <span style={{ fontSize: 12, color: "#9aa" }}>graph: double-click a node to fly the camera there</span>
          </div>
          {drawerOpen && (
            <div style={{ height: drawerH, padding: "0 8px 8px", overflow: "hidden" }}>
              {drawerTab === "graph" && <EventGraph />}
              {drawerTab === "console" && (
                <div style={{ height: "100%", overflowY: "auto" }}>
                  <div style={{ fontSize: 12 }}>{status}</div>
                  {rendererInfo !== null && rendererInfo !== "" && (
                    <div style={{ fontSize: 12, color: isSoftwareRenderer(rendererInfo) ? "#fbbf24" : "#9aa" }}>
                      GPU: {rendererInfo}{isSoftwareRenderer(rendererInfo) && " — software rendering; check GPU drivers for a smoother viewport"}
                    </div>
                  )}
                  {glStats && (
                    <div style={{ fontSize: 12, color: "#9aa" }}>
                      GL objects: {glStats.programs} programs · {glStats.geometries} geometries · {glStats.textures} textures
                    </div>
                  )}
                  <h4>Issues</h4>
                  {issues.length === 0 && <div style={{ fontSize: 12 }}>None.</div>}
                  {issues.map((i, n) => (
                    <div key={n} style={{ fontSize: 12, color: i.severity === "error" ? "#f87171" : "#fbbf24" }}>
                      {i.severity.toUpperCase()} {i.code}: {i.message}
                      {i.fix && (
                        <button
                          className="secondary"
                          style={{ fontSize: 11, marginLeft: 8 }}
                          title={i.fix.needsPaintTexture && !paintTexture ? "arm a paint texture first (Textures tab)" : i.fix.preview}
                          onClick={() => useProject.getState().applyIssueFix(i.fix!)}
                        >
                          fix: {i.fix.label}
                        </button>
                      )}
                    </div>
                  ))}
                  <h4>Compile log (click an entry to jump to its entity)</h4>
                  <CompileLog log={log} />
                </div>
              )}
              {drawerTab === "checklist" && <div style={{ height: "100%", overflowY: "auto" }}><WorkflowChecklist /></div>}
        {drawerTab === "snapshots" && <div style={{ height: "100%", overflowY: "auto" }}><SnapshotsPanel projectDir={projectDir} /></div>}
            </div>
          )}
            </>
          ) : (
            <div style={{ padding: "2px 8px" }}>
              <button className="secondary" style={{ fontSize: 12 }} onClick={() => setDrawerOpen(true)} title="Show the bottom drawer (graph / console / checklist)">
                ▸ drawer
              </button>
            </div>
          )}
        </div>
        {referenceLayout === "side" && (
          <div style={{ width: 340, flexShrink: 0, borderLeft: "1px solid #2a2f37", minHeight: 0, overflow: "hidden" }}>
            <ReferenceSidePane projectDir={projectDir} />
          </div>
        )}
        <aside style={{ width: 400, flexShrink: 0, borderLeft: "1px solid #2a2f37", padding: 12, overflowY: "auto" }}>
          <div className="tabs">
            {(["layers", "place", "inspector", "textures", "pack", "scenario", "reference"] as AsideTab[]).map((t) => (
              <button key={t} className={tab === t ? "" : "secondary"} onClick={() => setTab(t)}>
                <img src={TAB_ICONS[t]} alt="" style={tabGlyph} /> {TAB_LABELS[t] ?? t}
              </button>
            ))}
          </div>
          {tab === "layers" && <LayersTab />}
          {tab === "place" && <PlacePanel />}
          {tab === "inspector" && <Inspector />}
          {tab === "textures" && <TexturePanel />}
          {tab === "pack" && <PackPanel />}
          {tab === "scenario" && <ScenarioPanel projectDir={projectDir} />}
          {tab === "reference" && <ReferencePanel projectDir={projectDir} />}
        </aside>
      </div>
      {showSetup && <MapSetupDialog onClose={() => setShowSetup(false)} />}
      {showGameData && <GameDataDialog onClose={() => setShowGameData(false)} />}
      {showShortcuts && <ShortcutsDialog onClose={() => setShowShortcuts(false)} />}
      {paletteOpen && <CommandPalette />}
      {moveDialogOpen && <MoveByDialog />}
      <ReferenceViewer projectDir={projectDir} />
      <Toast />
      {showProjects && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60 }} onClick={() => setShowProjects(false)}>
          <div style={{ background: "#1e2228", borderRadius: 10, padding: 20, minWidth: 380, maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>Projects</h3>
            <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={projectDir}>{projectDir}</div>
            {projectsNote && <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8 }}>{projectsNote}</div>}
            {projectFiles.length === 0 && !projectsNote && (
              <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8 }}>No saves in this folder yet — Save project first.</div>
            )}
            <div style={{ maxHeight: 320, overflowY: "auto", marginBottom: 12 }}>
              {projectFiles.map((name) => (
                <button
                  key={name}
                  className="secondary"
                  style={{ display: "block", width: "100%", textAlign: "left", fontSize: 12, marginBottom: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  title={`Load ${name}`}
                  disabled={loadingProject !== null}
                  onClick={() => loadProjectPath(name)}
                >
                  {loadingProject === name ? `loading ${name}…` : name}{name === `${mapDoc.mapName}.embeemap.json` ? " · (current)" : ""}
                </button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button className="secondary" onClick={() => setShowProjects(false)}>Close</button>
            </div>
          </div>
        </div>
      )}
      {showNew && (
        <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", display: "flex", alignItems: "center", justifyContent: "center" }} onClick={() => setShowNew(false)}>
          <div style={{ background: "#1e2228", borderRadius: 10, padding: 20, minWidth: 340 }} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ marginTop: 0 }}>New map</h3>
            <label>Map name (BSP/.siege base name)
              <input value={newName} onChange={(e) => setNewName(e.target.value.replace(/[^A-Za-z0-9_-]/g, ""))} />
            </label>
            <fieldset style={{ marginTop: 8 }}>
              <legend>Start from</legend>
              {NEW_MAP_PRESETS.map((p) => (
                <label key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <input type="radio" name="newmap-preset" checked={preset === p.id} onChange={() => setPreset(p.id)} />
                  <span><b>{p.label}</b> <span style={{ color: "#9aa" }}>— {p.hint}</span></span>
                </label>
              ))}
            </fieldset>
            <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
              <button onClick={doNew}>Create (replaces current project)</button>
              <button className="secondary" onClick={() => setShowNew(false)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
