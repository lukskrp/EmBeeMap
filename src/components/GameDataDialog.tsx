import { useEffect, useMemo, useRef, useState } from "react";
import GameDataForm, { sectionForField } from "./GameDataForm";
import GameDataDiagnostics from "./GameDataDiagnostics";
import GameFilePreview from "./GameFilePreview";
import { useProject } from "../store";
import { encodeFaText } from "../lib/fa/encoding";
import { faLimitStatus } from "../lib/fa/limits";
import { GameFile } from "../lib/gameData/gameFile";
import { BUILTIN_TEMPLATE_REGISTRY } from "../lib/gameData/registry";
import { extensionOf, baseNameWithoutExtension } from "../lib/gameData/profile";
import type { GameProfileScan } from "../lib/gameData/profile";
import {
  readGameTextEntry, readGameTextFile, scanGameProfile, scanGameTextFolder,
  scanGameTextPk3, writeGameTextFile,
} from "../lib/gameData/native";
import { listEntries } from "../lib/gameData/format";
import {
  authoredToBytes, authoredToGameFile, gameFileToAuthored,
} from "../lib/gameData/persistence";
import { mergeIntoNewPk3 } from "../lib/gameData/save";
import { comparePakPriority } from "../lib/gameData/pk3Order";
import {
  fileByteLimit, validateGameFile,
} from "../lib/gameData/validation";
import {
  summarizeGameEntry, type GameEntrySummary,
} from "../lib/gameData/entrySummary";
import {
  GameAssetIndex,
} from "../lib/gameData/gameAssetIndex";
import type { GameDataDiagnostic } from "../lib/gameData/diagnostics";
import type { AuthoredGameFile } from "../types/gameData";

interface WorkspaceSource {
  id: string;
  virtualPath: string;
  kind: "project" | "pk3" | "loose";
  root?: string;
  container?: string;
  entry?: string;
  bytes?: number;
  order: number;
  loadedFile?: GameFile;
  loadError?: string;
  sourceLabel: string;
}

interface WorkspaceRow {
  key: string;
  virtualPath: string;
  sources: WorkspaceSource[];
  winner: WorkspaceSource;
}

interface RowMetrics {
  summary: GameEntrySummary | null;
  diagnostics: GameDataDiagnostic[];
  changed: boolean;
}

function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return i > 0 ? path.slice(0, i) : "";
}

function baseName(path: string): string {
  const i = Math.max(path.lastIndexOf("\\"), path.lastIndexOf("/"));
  return path.slice(i + 1);
}

function toForward(path: string): string {
  return path.replace(/\\/g, "/");
}

function compareSources(a: WorkspaceSource, b: WorkspaceSource): number {
  const rank = { project: 0, pk3: 1, loose: 2 } as const;
  if (a.kind !== b.kind) return rank[a.kind] - rank[b.kind];
  if (a.kind === "pk3") return -comparePakPriority(a.container ?? "", b.container ?? "");
  return (b.order ?? 0) - (a.order ?? 0);
}

function inTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const formatColor = "#60a5fa";

export default function GameDataDialog({ onClose }: { onClose: () => void }) {
  const projectAuthored = useProject(s => s.gameFiles);
  const undoDepth = useProject(s => s.undoDepth);
  const redoDepth = useProject(s => s.redoDepth);
  const [scanSources, setScanSources] = useState<WorkspaceSource[]>([]);
  const [selectedPathKey, setSelectedPathKey] = useState<string | null>(null);
  const [selectedSourceByPath, setSelectedSourceByPath] = useState<Record<string, string>>({});
  const [profileRoot, setProfileRoot] = useState(() => useProject.getState().gameDir ?? "");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [changedOnly, setChangedOnly] = useState(false);
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [viewMode, setViewMode] = useState<"form" | "raw">("form");
  const [activeSection, setActiveSection] = useState("Identity");
  const [highlightField, setHighlightField] = useState<string | null>(null);
  const [status, setStatus] = useState("Ready. Scan a game profile or open files to begin.");
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [scanAssetIndex, setScanAssetIndex] = useState<GameAssetIndex | null>(null);
  const [scanRoot, setScanRoot] = useState("");
  const baselineRef = useRef<Map<string, string>>(new Map());
  const [baselineVersion, setBaselineVersion] = useState(0);
  const metricsCacheRef = useRef<Map<string, {
    text: string;
    summary: GameEntrySummary | null;
    diagnostics: GameDataDiagnostic[];
  }>>(new Map());

  const projectSources = useMemo<WorkspaceSource[]>(() =>
    Object.values(projectAuthored).map((record, index) => ({
      id: `project:${record.path.toLowerCase()}`,
      virtualPath: record.path,
      kind: "project",
      bytes: authoredToBytes(record).length,
      order: index,
      loadedFile: authoredToGameFile(record, BUILTIN_TEMPLATE_REGISTRY),
      sourceLabel: "project",
    })), [projectAuthored]);

  // Baseline snapshot for changed-field / changed-only indicators and revert.
  useEffect(() => {
    let changed = false;
    for (const source of projectSources) {
      const key = source.virtualPath.toLowerCase();
      if (source.loadedFile && !baselineRef.current.has(key)) {
        baselineRef.current.set(key, source.loadedFile.originalText);
        changed = true;
      }
    }
    if (changed) setBaselineVersion(v => v + 1);
  }, [projectSources]);

  const rows = useMemo<WorkspaceRow[]>(() => {
    const groups = new Map<string, WorkspaceSource[]>();
    for (const source of [...projectSources, ...scanSources]) {
      const key = source.virtualPath.toLowerCase();
      const list = groups.get(key) ?? [];
      list.push(source);
      groups.set(key, list);
    }
    return [...groups.entries()].map(([key, list]) => {
      const sources = [...list].sort(compareSources);
      return { key, virtualPath: sources[0].virtualPath, sources, winner: sources[0] };
    }).sort((a, b) => a.virtualPath.toLowerCase().localeCompare(b.virtualPath.toLowerCase()));
  }, [projectSources, scanSources]);

  useEffect(() => {
    if (rows.length === 0) {
      if (selectedPathKey !== null) setSelectedPathKey(null);
      return;
    }
    if (!selectedPathKey || !rows.some(r => r.key === selectedPathKey)) {
      setSelectedPathKey(rows[0].key);
    }
  }, [rows, selectedPathKey]);

  const selectedRow = rows.find(r => r.key === selectedPathKey) ?? null;
  const activeSource = selectedRow
    ? selectedRow.sources.find(s => s.id === selectedSourceByPath[selectedRow.key])
      ?? selectedRow.winner
    : null;
  const activeFile = activeSource?.loadedFile ?? null;
  const baselineText = selectedRow ? baselineRef.current.get(selectedRow.key) : undefined;

  const rowMetrics = useMemo(() => {
    const out = new Map<string, RowMetrics>();
    for (const row of rows) {
      const loadedSource = row.sources.find(s => s.loadedFile);
      const file = loadedSource?.loadedFile;
      let summary: GameEntrySummary | null = null;
      let diagnostics: GameDataDiagnostic[] = [];
      if (file && loadedSource) {
        const cached = metricsCacheRef.current.get(loadedSource.id);
        if (cached && cached.text === file.text) {
          summary = cached.summary;
          diagnostics = cached.diagnostics;
        } else {
          const entries = listEntries(file, BUILTIN_TEMPLATE_REGISTRY);
          if (entries[0]) summary = summarizeGameEntry(file, entries[0]);
          diagnostics = validateGameFile(file, { registry: BUILTIN_TEMPLATE_REGISTRY });
          metricsCacheRef.current.set(loadedSource.id, { text: file.text, summary, diagnostics });
        }
      }
      const baseline = baselineRef.current.get(row.key);
      const changed = !!(file && baseline !== undefined && file.text !== baseline)
        || !!file?.hasPendingEdits;
      out.set(row.key, { summary, diagnostics, changed });
    }
    return out;
  }, [rows, baselineVersion]);

  const formats = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      const m = rowMetrics.get(row.key);
      set.add(m?.summary?.format ?? (extensionOf(row.virtualPath).replace(/^\./, "") || "txt"));
    }
    return [...set].filter(Boolean).sort();
  }, [rows, rowMetrics]);

  const filteredRows = useMemo(() => rows.filter(row => {
    const metrics = rowMetrics.get(row.key);
    const summary = metrics?.summary;
    const q = search.trim().toLowerCase();
    if (typeFilter !== "all") {
      const format = summary?.format ?? extensionOf(row.virtualPath).replace(/^\./, "");
      if (format.toLowerCase() !== typeFilter.toLowerCase()) return false;
    }
    if (changedOnly && !metrics?.changed) return false;
    if (issuesOnly && (metrics?.diagnostics.length ?? 0) === 0) return false;
    if (!q) return true;
    const haystack = [
      row.virtualPath, summary?.name, summary?.className, summary?.model, summary?.skin,
      summary?.health, summary?.format,
    ].filter(Boolean).join(" ").toLowerCase();
    return haystack.includes(q);
  }), [rows, rowMetrics, search, typeFilter, changedOnly, issuesOnly]);

  async function installScanSource(source: WorkspaceSource): Promise<void> {
    setLoadingKey(source.id);
    try {
      const read = source.kind === "pk3"
        ? await readGameTextEntry(source.root ?? "", source.container ?? "", source.entry ?? source.virtualPath)
        : await readGameTextFile(source.root ?? null, source.virtualPath);
      const template = BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(source.virtualPath)) ?? null;
      const file = GameFile.fromRead({
        source: source.kind === "pk3"
          ? { kind: "pk3", root: source.root ?? "", pk3: source.container ?? "", entry: source.entry ?? source.virtualPath }
          : { kind: "loose", ...(source.root ? { root: source.root } : {}), path: source.virtualPath },
        virtualPath: source.virtualPath,
        read,
        template,
      });
      const key = source.virtualPath.toLowerCase();
      if (!baselineRef.current.has(key)) {
        baselineRef.current.set(key, file.originalText);
        setBaselineVersion(v => v + 1);
      }
      setScanSources(prev => prev.map(s => s.id === source.id
        ? { ...s, loadedFile: file, bytes: file.originalBytes.length, loadError: undefined }
        : s));
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setScanSources(prev => prev.map(s => s.id === source.id ? { ...s, loadError: message } : s));
      setStatus(`load failed: ${source.sourceLabel}: ${message}`);
    }
    finally {
      setLoadingKey(null);
    }
  }

  async function loadSource(source: WorkspaceSource): Promise<void> {
    if (source.loadedFile || source.kind === "project") return;
    await installScanSource(source);
  }

  useEffect(() => {
    if (activeSource && !activeSource.loadedFile && activeSource.kind !== "project") {
      void loadSource(activeSource);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSource?.id, activeSource?.loadedFile]);

  function addScanSources(incoming: WorkspaceSource[]) {
    if (incoming.length === 0) return;
    setScanSources(prev => {
      const byId = new Map(prev.map(s => [s.id, s]));
      for (const s of incoming) {
        const existing = byId.get(s.id);
        if (!existing) byId.set(s.id, s);
        else if (s.bytes !== undefined) byId.set(s.id, { ...existing, bytes: s.bytes });
      }
      return [...byId.values()];
    });
  }

  function sourcesFromProfileScan(scan: GameProfileScan): WorkspaceSource[] {
    const out: WorkspaceSource[] = [];
    scan.loose.forEach((entry, i) => out.push({
      id: `loose:${scan.root.toLowerCase()}|${entry.path.toLowerCase()}`,
      virtualPath: entry.path, kind: "loose", root: scan.root,
      bytes: entry.bytes, order: i, sourceLabel: "loose",
    }));
    for (const archive of scan.archives) {
      archive.entries.forEach((entry, i) => out.push({
        id: `pk3:${scan.root.toLowerCase()}|${archive.path.toLowerCase()}!${entry.path.toLowerCase()}`,
        virtualPath: entry.path, kind: "pk3", root: scan.root,
        container: archive.path, entry: entry.path, bytes: entry.bytes,
        order: i, sourceLabel: archive.path,
      }));
    }
    return out;
  }

  async function scanProfileRoot(root: string) {
    const clean = root.trim();
    if (!clean) { setStatus("Pick a game profile folder first."); return; }
    try {
      setStatus(`Scanning ${clean}…`);
      const scan = await scanGameProfile(clean);
      addScanSources(sourcesFromProfileScan(scan));
      setScanRoot(scan.root);
      setScanAssetIndex(GameAssetIndex.fromProfileScan(scan));
      setStatus(`Scanned ${clean}: ${scan.archives.length} PK3(s), ${scan.archives.reduce((n, a) => n + a.entries.length, 0) + scan.loose.length} text entries`
        + (scan.errors.length ? ` · ${scan.errors.length} scan error(s)` : ""));
    } catch (e) {
      setStatus(`scan failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function browseAndScanProfile() {
    if (!inTauri()) { setStatus("Profile scanning needs the Tauri desktop shell."); return; }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({ directory: true, title: "Select GameData folder", defaultPath: profileRoot || undefined });
      if (!picked || Array.isArray(picked)) return;
      setProfileRoot(picked);
      await scanProfileRoot(picked);
    } catch (e) { setStatus(`scan failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  async function openPk3Files() {
    if (!inTauri()) { setStatus("Opening PK3s needs the Tauri desktop shell."); return; }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({ multiple: true, filters: [{ name: "PK3 archive", extensions: ["pk3"] }], title: "Open PK3(s)" });
      if (!picked) return;
      const paths = (Array.isArray(picked) ? picked : [picked]) as string[];
      const incoming: WorkspaceSource[] = [];
      let lastAssetIndex: GameAssetIndex | null = null;
      for (const full of paths) {
        const root = dirName(full);
        const pk3 = baseName(full);
        const archive = await scanGameTextPk3(root, pk3);
        lastAssetIndex = GameAssetIndex.fromProfileScan({
          root, loose: [], looseAssets: [], archives: [archive], errors: [],
        });
        archive.entries.forEach((entry, i) => incoming.push({
          id: `pk3:${root.toLowerCase()}|${archive.path.toLowerCase()}!${entry.path.toLowerCase()}`,
          virtualPath: entry.path, kind: "pk3", root,
          container: archive.path, entry: entry.path, bytes: entry.bytes,
          order: i, sourceLabel: archive.path,
        }));
      }
      addScanSources(incoming);
      if (lastAssetIndex) {
        setScanAssetIndex(lastAssetIndex);
        const first = paths[0];
        if (first) setScanRoot(dirName(first));
      }
      setStatus(`Opened ${paths.length} PK3(s): ${incoming.length} text entries`);
    } catch (e) { setStatus(`open PK3 failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  async function openFolderFiles() {
    if (!inTauri()) { setStatus("Opening a folder needs the Tauri desktop shell."); return; }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({ directory: true, title: "Open folder (top-level text files)" });
      if (!picked || Array.isArray(picked)) return;
      const entries = await scanGameTextFolder(picked);
      const incoming: WorkspaceSource[] = entries.map((entry, i) => ({
        id: `loose:${picked.toLowerCase()}|${entry.path.toLowerCase()}`,
        virtualPath: entry.path, kind: "loose", root: picked,
        bytes: entry.bytes, order: i, sourceLabel: "loose",
      }));
      addScanSources(incoming);
      setScanRoot(picked);
      const folderIndex = new GameAssetIndex();
      for (const entry of entries) folderIndex.addPath(entry.path, "loose");
      setScanAssetIndex(folderIndex);
      setStatus(`Opened folder: ${entries.length} text file(s)`);
    } catch (e) { setStatus(`open folder failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  async function openLooseFiles() {
    if (!inTauri()) { setStatus("Opening files needs the Tauri desktop shell."); return; }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        multiple: true,
        title: "Open game text file(s)",
        filters: [{ name: "Game text", extensions: ["mbch", "mbtc", "siege", "team", "scl", "npc", "sab", "veh", "vwp", "jkb", "shader", "dat", "wpn", "itm", "efx", "ent", "cfg", "txt"] }],
      });
      if (!picked) return;
      const paths = (Array.isArray(picked) ? picked : [picked]) as string[];
      const incoming: WorkspaceSource[] = paths.map((full, i) => {
        const root = dirName(full);
        const name = baseName(full);
        return {
          id: `loose:${root.toLowerCase()}|${name.toLowerCase()}`,
          virtualPath: name, kind: "loose", root, order: i, sourceLabel: "loose",
        };
      });
      addScanSources(incoming);
      const looseRoot = paths[0] ? dirName(paths[0]) : "";
      setScanRoot(looseRoot);
      const looseIndex = new GameAssetIndex();
      for (const full of paths) looseIndex.addPath(baseName(full), "loose");
      setScanAssetIndex(looseIndex);
      setStatus(`Opened ${paths.length} loose file(s)`);
    } catch (e) { setStatus(`open files failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  async function refreshSources() {
    const loaded = scanSources.filter(s => s.loadedFile);
    if (loaded.length === 0) { setStatus("No scanned files loaded to refresh."); return; }
    for (const source of loaded) await installScanSource(source);
    setStatus(`Refreshed ${loaded.length} file(s) from disk`);
  }

  function persistEdit(file: GameFile, source: WorkspaceSource | null) {
    const lower = file.virtualPath.toLowerCase();
    const existing = Object.values(useProject.getState().gameFiles)
      .find(r => r.path.toLowerCase() === lower);
    const baseline = existing?.originalText ?? baselineRef.current.get(lower);
    const record: AuthoredGameFile = {
      ...gameFileToAuthored(file,
        existing?.origin ?? "imported",
        existing?.source ?? source?.sourceLabel ?? "authored"),
      ...(baseline !== undefined ? { originalText: baseline } : {}),
      ...(existing?.originalSha256 ? { originalSha256: existing.originalSha256 } : {}),
    };
    useProject.getState().setGameFile(record);
    setStatus(`project updated: ${record.path} · ${record.encoding}${record.bom ? " + BOM" : ""}`);
  }

  function revertFile() {
    if (!selectedRow || !activeFile || baselineText === undefined) return;
    const lower = selectedRow.key;
    const existing = Object.values(useProject.getState().gameFiles)
      .find(r => r.path.toLowerCase() === lower);
    const bytes = encodeFaText(baselineText, activeFile.encoding, activeFile.bom);
    const reverted = new GameFile({
      virtualPath: activeFile.virtualPath,
      source: activeFile.source,
      bytes,
      template: activeFile.template,
    });
    useProject.getState().setGameFile(gameFileToAuthored(reverted,
      existing?.origin ?? "imported",
      existing?.source ?? activeSource?.sourceLabel));
    if (activeSource && activeSource.kind !== "project") {
      setScanSources(prev => prev.map(s => s.id === activeSource.id ? { ...s, loadedFile: reverted } : s));
    }
    setStatus(`reverted ${activeFile.virtualPath} to loaded text`);
  }

  async function exportCopy() {
    if (!activeFile) return;
    if (!inTauri()) { setStatus("Export needs the Tauri desktop shell."); return; }
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const ext = extensionOf(activeFile.virtualPath).replace(/^\./, "") || "txt";
      const target = await save({
        defaultPath: baseName(activeFile.virtualPath),
        filters: [{ name: "Game text", extensions: [ext] }],
      });
      if (!target || Array.isArray(target)) return;
      const receipt = await writeGameTextFile(target, activeFile.toBytes(), true);
      setStatus(`wrote ${receipt.path} · ${receipt.bytes} bytes · sha256 ${receipt.sha256}`);
    } catch (e) { setStatus(`export failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  async function exportNewPk3() {
    if (!selectedRow || !activeFile) return;
    if (!inTauri()) { setStatus("PK3 export needs the Tauri desktop shell."); return; }
    const pk3Source = selectedRow.sources.find(s => s.kind === "pk3");
    if (!pk3Source || !pk3Source.root || !pk3Source.container) {
      setStatus("Select a file loaded from a PK3, or use the Pack tab to build a PK3 from the project.");
      return;
    }
    try {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const sourcePath = `${pk3Source.root.replace(/[\\/]+$/, "")}\\${pk3Source.container.replace(/\//g, "\\")}`;
      const target = await save({
        defaultPath: `${baseNameWithoutExtension(pk3Source.container)}_edited.pk3`,
        filters: [{ name: "PK3", extensions: ["pk3"] }],
      });
      if (!target || Array.isArray(target)) return;
      if (toForward(target).toLowerCase() === toForward(sourcePath).toLowerCase()) {
        setStatus("Refusing to overwrite the source PK3 — choose a new destination.");
        return;
      }
      const { readFile } = await import("@tauri-apps/plugin-fs");
      const sourceBytes = new Uint8Array(await readFile(sourcePath));
      const replacements: Record<string, Uint8Array> = {};
      for (const rec of Object.values(useProject.getState().gameFiles)) {
        replacements[rec.path] = authoredToBytes(rec);
      }
      if (!Object.keys(replacements).some(k => k.toLowerCase() === activeFile.virtualPath.toLowerCase())) {
        replacements[activeFile.virtualPath] = activeFile.toBytes();
      }
      const merged = mergeIntoNewPk3(sourceBytes, replacements);
      const receipt = await writeGameTextFile(target, merged, true);
      setStatus(`wrote ${receipt.path} · ${receipt.bytes} bytes · sha256 ${receipt.sha256}`);
    } catch (e) { setStatus(`PK3 export failed: ${e instanceof Error ? e.message : String(e)}`); }
  }

  function jumpToField(field: string) {
    if (!activeFile) return;
    const template = activeFile.template
      ?? BUILTIN_TEMPLATE_REGISTRY.getByExtension(extensionOf(activeFile.virtualPath));
    if (template) {
      const section = sectionForField(template, field);
      setActiveSection(section ?? "Other");
    }
    setHighlightField(field);
    setViewMode("form");
  }

  function openClassByName(className: string) {
    const wanted = className.trim().toLowerCase();
    if (!wanted) return;
    const row = rows.find(r => baseNameWithoutExtension(r.virtualPath).toLowerCase() === wanted);
    if (!row) {
      setStatus(`class "${className}" is not in the loaded file list — open its .mbch first.`);
      return;
    }
    setSelectedPathKey(row.key);
    setActiveSection("Identity");
    setHighlightField(null);
    setViewMode("form");
    setStatus(`opened ${row.virtualPath}`);
  }

  const graphFiles = useMemo(() => {
    const out: GameFile[] = [];
    for (const row of rows) {
      const loaded = row.sources.find(s => s.loadedFile)?.loadedFile;
      if (loaded) out.push(loaded);
    }
    return out;
  }, [rows]);

  const activeEntry = useMemo(() => {
    if (!activeFile) return null;
    const entries = listEntries(activeFile, BUILTIN_TEMPLATE_REGISTRY);
    return entries[0] ?? null;
  }, [activeFile, activeFile?.text]);

  const byteLimit = activeFile ? fileByteLimit(activeFile.format) : undefined;
  const limitStatus = activeFile && byteLimit !== undefined
    ? faLimitStatus(byteLimit, activeFile.toBytes().length) : null;

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.68)", zIndex: 55, display: "flex", alignItems: "center", justifyContent: "center" }}
      onClick={onClose}
    >
      <div
        style={{
          background: "#1a1e24", border: "1px solid #2a2f37", borderRadius: 10,
          width: "min(1480px, 97vw)", height: "min(920px, 94vh)", display: "flex",
          flexDirection: "column", overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "10px 14px", borderBottom: "1px solid #2a2f37", flexWrap: "wrap" }}>
          <b>Game data</b>
          <span style={{ fontSize: 12, color: "#9aa" }}>MB2 / JA text assets · FA classes & teams · byte-exact editing</span>
          <span style={{ flex: 1 }} />
          <button className="secondary" onClick={onClose}>Close</button>
        </div>

        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "8px 14px", borderBottom: "1px solid #2a2f37", flexWrap: "wrap" }}>
          <input
            value={profileRoot}
            placeholder="GameData folder, e.g. D:\...\JediAcademy\GameData"
            style={{ width: 360, fontSize: 12 }}
            onChange={(e) => setProfileRoot(e.target.value)}
          />
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => void scanProfileRoot(profileRoot)}>Scan root</button>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => void browseAndScanProfile()}>Browse profile…</button>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => void openPk3Files()}>Open PK3…</button>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => void openFolderFiles()}>Open folder…</button>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => void openLooseFiles()}>Open files…</button>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => void refreshSources()}>Refresh loaded</button>
          <span style={{ flex: 1 }} />
          <button
            className="secondary" style={{ fontSize: 12 }} disabled={undoDepth === 0}
            onClick={() => useProject.getState().undo()} title="Undo project edit"
          >
            Undo
          </button>
          <button
            className="secondary" style={{ fontSize: 12 }} disabled={redoDepth === 0}
            onClick={() => useProject.getState().redo()} title="Redo project edit"
          >
            Redo
          </button>
        </div>

        <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
          <div style={{ width: 340, borderRight: "1px solid #2a2f37", display: "flex", flexDirection: "column", minHeight: 0 }}>
            <div style={{ padding: 8, borderBottom: "1px solid #2a2f37", display: "flex", flexDirection: "column", gap: 5 }}>
              <input
                value={search} placeholder="Filter by name, class, model…"
                style={{ fontSize: 12 }} onChange={(e) => setSearch(e.target.value)}
              />
              <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
                <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ flex: 1, fontSize: 12 }}>
                  <option value="all">All types</option>
                  {formats.map(f => <option key={f} value={f}>{f}</option>)}
                </select>
                <label style={{ flexDirection: "row", alignItems: "center", gap: 3, margin: 0, fontSize: 11 }}>
                  <input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} /> changed
                </label>
                <label style={{ flexDirection: "row", alignItems: "center", gap: 3, margin: 0, fontSize: 11 }}>
                  <input type="checkbox" checked={issuesOnly} onChange={(e) => setIssuesOnly(e.target.checked)} /> issues
                </label>
              </div>
              <div style={{ fontSize: 11, color: "#6b7280" }}>
                {filteredRows.length}/{rows.length} file(s) · {Object.keys(projectAuthored).length} in project
              </div>
            </div>
            <div style={{ flex: 1, overflowY: "auto", padding: 6 }}>
              {filteredRows.length === 0 && (
                <div style={{ fontSize: 12, color: "#9aa", padding: 8 }}>
                  No files yet. Scan a profile or open a PK3/folder/file.
                </div>
              )}
              {filteredRows.map(row => {
                const metrics = rowMetrics.get(row.key);
                const file = row.sources.find(s => s.loadedFile)?.loadedFile;
                const summary = metrics?.summary;
                const errors = metrics?.diagnostics.filter(d => d.severity === "error").length ?? 0;
                const warnings = metrics?.diagnostics.filter(d => d.severity === "warning").length ?? 0;
                const isActive = row.key === selectedPathKey;
                return (
                  <button
                    key={row.key}
                    className={isActive ? "" : "secondary"}
                    style={{
                      display: "block", width: "100%", textAlign: "left", fontSize: 12,
                      padding: "6px 8px", marginBottom: 4, whiteSpace: "normal", lineHeight: 1.35,
                    }}
                    onClick={() => {
                      setSelectedPathKey(row.key);
                      setHighlightField(null);
                      setViewMode("form");
                    }}
                  >
                    <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
                      <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", flex: 1 }}>
                        {summary?.name ?? baseNameWithoutExtension(row.virtualPath)}
                      </span>
                      <span style={{ fontSize: 10, color: formatColor }}>{summary?.format ?? extensionOf(row.virtualPath).replace(/^\./, "")}</span>
                      {row.sources.length > 1 && <span style={{ fontSize: 10, color: "#fbbf24" }}>×{row.sources.length}</span>}
                      {metrics?.changed && <span style={{ fontSize: 10, color: "#60a5fa" }}>●</span>}
                      {errors > 0 && <span style={{ fontSize: 10, color: "#f87171" }}>{errors}!</span>}
                      {errors === 0 && warnings > 0 && <span style={{ fontSize: 10, color: "#fbbf24" }}>!</span>}
                    </div>
                    <div style={{ fontSize: 11, color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {row.virtualPath}
                    </div>
                    {summary && (
                      <div style={{ fontSize: 10, color: "#6b7280" }}>
                        {[summary.className, summary.health ? `HP ${summary.health}` : null,
                          summary.armor ? `AP ${summary.armor}` : null,
                          summary.forcePool ? `FP ${summary.forcePool}` : null,
                          summary.weaponsCount ? `${summary.weaponsCount} weapon(s)` : null,
                          summary.powerEstimate !== undefined ? `power ${summary.powerEstimate}` : null,
                        ].filter(Boolean).join(" · ")}
                      </div>
                    )}
                    <div style={{ fontSize: 10, color: "#6b7280" }}>
                      {file ? `${file.toBytes().length} bytes` : `${row.winner.bytes ?? "?"} bytes`} · {row.winner.kind} {row.winner.sourceLabel !== "loose" && row.winner.sourceLabel !== "project" ? row.winner.sourceLabel : ""}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
            {!selectedRow ? (
              <div style={{ padding: 20, fontSize: 13, color: "#9aa" }}>Select a file from the list.</div>
            ) : (
              <>
                <div style={{ padding: "8px 12px", borderBottom: "1px solid #2a2f37" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <b style={{ fontSize: 14 }}>{activeEntry?.entryName ?? selectedRow.virtualPath}</b>
                    <code style={{ fontSize: 11, color: "#9aa" }}>{selectedRow.virtualPath}</code>
                    {activeSource && (
                      <span style={{ fontSize: 11, color: "#9aa" }}>
                        source: {activeSource.kind} · {activeSource.sourceLabel}
                      </span>
                    )}
                    <span style={{ flex: 1 }} />
                    <button
                      className="secondary" style={{ fontSize: 11 }}
                      disabled={!activeFile}
                      onClick={() => { if (activeFile) persistEdit(activeFile, activeSource); }}
                      title="Store the current file in the EmBeeMap project (edits also store automatically)"
                    >
                      Save to project
                    </button>
                    <button
                      className="secondary" style={{ fontSize: 11 }} disabled={!activeFile || baselineText === undefined || activeFile.text === baselineText}
                      onClick={revertFile} title="Revert this file to its loaded text"
                    >
                      Revert file
                    </button>
                    <button className="secondary" style={{ fontSize: 11 }} disabled={!activeFile} onClick={() => void exportCopy()}>
                      Export copy…
                    </button>
                    <button className="secondary" style={{ fontSize: 11 }} disabled={!activeFile} onClick={() => void exportNewPk3()}>
                      Save new PK3…
                    </button>
                  </div>
                  {selectedRow.sources.length > 1 && (
                    <div style={{ display: "flex", gap: 4, marginTop: 5, flexWrap: "wrap", alignItems: "center" }}>
                      <span style={{ fontSize: 11, color: "#9aa" }}>sources:</span>
                      {selectedRow.sources.map((source) => (
                        <button
                          key={source.id}
                          className={activeSource?.id === source.id ? "" : "secondary"}
                          style={{ fontSize: 10, padding: "2px 6px" }}
                          onClick={() => setSelectedSourceByPath(prev => ({ ...prev, [selectedRow.key]: source.id }))}
                        >
                          {source.kind}:{source.sourceLabel}
                        </button>
                      ))}
                    </div>
                  )}
                  {activeFile && (
                    <div style={{ display: "flex", gap: 10, alignItems: "center", marginTop: 6, flexWrap: "wrap", fontSize: 11 }}>
                      <div className="tabs" style={{ marginBottom: 0 }}>
                        <button className={viewMode === "form" ? "" : "secondary"} style={{ fontSize: 12 }} onClick={() => setViewMode("form")}>Form</button>
                        <button className={viewMode === "raw" ? "" : "secondary"} style={{ fontSize: 12 }} onClick={() => setViewMode("raw")}>Raw</button>
                      </div>
                      <span style={{ color: limitStatus?.exceeded ? "#f87171" : limitStatus?.nearLimit ? "#fbbf24" : "#9aa" }}>
                        {activeFile.toBytes().length} bytes
                        {byteLimit !== undefined ? ` / ${byteLimit} byte limit` : ""}
                        {activeFile.encoding !== "utf-8" ? ` · ${activeFile.encoding}` : ""}
                        {activeFile.bom ? " · BOM" : ""}
                      </span>
                      {limitStatus?.exceeded && <span style={{ color: "#f87171" }}>over engine limit</span>}
                    </div>
                  )}
                </div>

                <div style={{ flex: 1, overflow: "auto", padding: "8px 12px", minHeight: 0 }}>
                  {activeSource?.loadError && (
                    <div style={{ color: "#f87171", fontSize: 12, marginBottom: 6 }}>
                      Load failed: {activeSource.loadError}{" "}
                      <button className="secondary" style={{ fontSize: 11 }}
                        onClick={() => { if (activeSource) void installScanSource(activeSource); }}>
                        Retry
                      </button>
                    </div>
                  )}
                  {!activeFile && activeSource && (
                    <div style={{ fontSize: 13, color: "#9aa" }}>
                      {loadingKey === activeSource.id ? "Loading…" : "Select Retry or choose another file."}
                    </div>
                  )}
                  {activeFile && activeEntry && viewMode === "form" && (
                    <GameDataForm
                      key={`${activeFile.virtualPath}:${activeSource?.id ?? "source"}`}
                      file={activeFile}
                      entry={activeEntry}
                      registry={BUILTIN_TEMPLATE_REGISTRY}
                      baselineText={baselineText}
                      activeSection={activeSection}
                      onSectionChange={setActiveSection}
                      onEdit={() => persistEdit(activeFile, activeSource)}
                      onOpenClass={openClassByName}
                      onStatus={setStatus}
                      highlightField={highlightField}
                    />
                  )}
                  {activeFile && viewMode === "raw" && (
                    <textarea
                      aria-label="Raw game text editor"
                      value={activeFile.text}
                      spellCheck={false}
                      style={{
                        width: "100%", height: "100%", minHeight: 420, fontSize: 12,
                        fontFamily: "Consolas, monospace", resize: "vertical",
                      }}
                      onChange={(e) => {
                        activeFile.replaceText(e.target.value);
                        persistEdit(activeFile, activeSource);
                      }}
                    />
                  )}
                </div>
              </>
            )}
          </div>

          <div style={{ width: 370, borderLeft: "1px solid #2a2f37", padding: 10, overflowY: "auto", minHeight: 0 }}>
            {activeFile ? (
              <>
                {activeEntry && (
                  <div style={{ borderBottom: "1px solid #2a2f37", paddingBottom: 8, marginBottom: 10 }}>
                    <GameFilePreview
                      key={`${activeFile.virtualPath}:${activeSource?.id ?? "source"}`}
                      file={activeFile}
                      entry={activeEntry}
                      assetIndex={scanAssetIndex}
                      assetRoot={scanRoot || profileRoot}
                    />
                  </div>
                )}
                <GameDataDiagnostics
                  file={activeFile}
                  registry={BUILTIN_TEMPLATE_REGISTRY}
                  allFiles={graphFiles}
                  assetIndex={scanAssetIndex}
                  onJumpField={jumpToField}
                />
              </>
            ) : (
              <div style={{ fontSize: 12, color: "#9aa" }}>Select and load a file to view previews, diagnostics and links.</div>
            )}
          </div>
        </div>

        <div style={{ padding: "6px 14px", borderTop: "1px solid #2a2f37", fontSize: 12, color: "#9aa", display: "flex", gap: 10 }}>
          <span style={{ flex: 1 }}>{status}</span>
          <span>Edits sync into the project (undo/redo available). Use Save project to write the .embeemap.json.</span>
        </div>
      </div>
    </div>
  );
}
