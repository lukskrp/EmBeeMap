// Texture/shader browser: asset roots (Tauri dir scan / web .pk3 picker),
// search + grid with lazy thumbnails (TGA decoded, shader editorImage aware),
// paint-mode apply, per-face pick, used/missing lists feeding the validator + packer.
import { useEffect, useMemo, useState } from "react";
import { useProject } from "../store";
import {
  addWebPk3s, assetIndex, findTextureRefs, getThumbnailUrl, isTauri,
  removeAssetRoot, scanTauriAssetDir, searchTextures
} from "../lib/assets";
import { isToolPath } from "../lib/shader";
import { ICE_TEXTURE, isIceTexture } from "../lib/ice";
import { createPreset, type PresetCategory } from "../types/presets";
import allIcon from "../assets/categories/all.png";
import starterIcon from "../assets/categories/starter.png";
import usedIcon from "../assets/categories/used.png";
import missingIcon from "../assets/categories/missing.png";
import toolIcon from "../assets/categories/tool.png";

function Thumb({ texKey }: { texKey: string }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    getThumbnailUrl(texKey).then((u) => { if (live) setUrl(u); });
    return () => { live = false; };
  }, [texKey]);
  return (
    <div style={{ width: "100%", aspectRatio: "1", background: "#0b0e13", borderRadius: 4, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center" }}>
      {url ? <img src={url} alt={texKey} style={{ width: "100%", height: "100%", objectFit: "cover" }} loading="lazy" /> : <span style={{ fontSize: 10, color: "#5b6470" }}>no preview</span>}
    </div>
  );
}

type Filter = "all" | "starter" | "used" | "missing" | "tool";

const FILTER_ICONS: Record<Filter, string> = {
  all: allIcon, starter: starterIcon, used: usedIcon, missing: missingIcon, tool: toolIcon
};
const filterGlyph = { width: 14, height: 14, verticalAlign: -2 } as const;

export default function TexturePanel() {
  const mapDoc = useProject((s) => s.mapDoc);
  const assetRoots = useProject((s) => s.assetRoots);
  const assetVersion = useProject((s) => s.assetVersion);
  const setAssetRoots = useProject((s) => s.setAssetRoots);
  const paintTexture = useProject((s) => s.paintTexture);
  const setPaintTexture = useProject((s) => s.setPaintTexture);
  const pendingFacePick = useProject((s) => s.pendingFacePick);
  const setPendingFacePick = useProject((s) => s.setPendingFacePick);
  const updatePlaneTexture = useProject((s) => s.updatePlaneTexture);
  const setSelected = useProject((s) => s.setSelected);
  const presets = useProject((s) => s.presets);
  const addPreset = useProject((s) => s.addPreset);
  const updatePreset = useProject((s) => s.updatePreset);
  const deletePreset = useProject((s) => s.deletePreset);
  const setTool = useProject((s) => s.setTool);
  const [presetName, setPresetName] = useState("");
  const [presetCat, setPresetCat] = useState<PresetCategory>("floor");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState("No asset root yet. Point at GameData/base (Tauri) or pick .pk3 files (web).");

  // Map texture usage: every plane texture in world + brush entities.
  const used = useMemo(() => {
    const s = new Set<string>();
    for (const b of mapDoc.worldBrushes) for (const p of b.planes) s.add(p.texture);
    for (const e of mapDoc.entities) for (const b of e.brushes ?? []) for (const p of b.planes) s.add(p.texture);
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapDoc, assetVersion]);

  const missing = useMemo(() => {
    void assetVersion;
    return [...used].filter((t) => {
      if (isIceTexture(t)) return false; // editor-generated: pixels + slick shader ride the pack
      const k = t.toLowerCase();
      return !assetIndex.textures[k] && !assetIndex.shaders[k];
    }).sort();
  }, [used, assetVersion]);

  const results = useMemo(() => {
    void assetVersion;
    if (filter === "missing") {
      const q = query.trim().toLowerCase();
      return missing.filter((m) => !q || m.toLowerCase().includes(q)).map((key) => ({ key, shader: assetIndex.shaders[key.toLowerCase()], refs: findTextureRefs(key) }));
    }
    let hits = searchTextures(query, 500);
    if (filter === "starter") hits = hits.filter((h) => h.key.startsWith("textures/embeemap_starter"));
    if (filter === "used") hits = hits.filter((h) => used.has(h.key) || [...used].some((u) => u.toLowerCase() === h.key));
    if (filter === "tool") hits = hits.filter((h) => h.shader?.tool || isToolPath(h.key));
    return hits;
  }, [query, filter, used, missing, assetVersion]);

  const PER_PAGE = 60;
  const pages = Math.max(1, Math.ceil(results.length / PER_PAGE));
  const pageItems = results.slice(page * PER_PAGE, (page + 1) * PER_PAGE);

  const refreshRoots = () => setAssetRoots();

  return (
    <div>
      <h3 style={{ margin: "4px 0" }}>Asset roots ({assetRoots.length})</h3>
      {isTauri() ? (
        <div style={{ display: "flex", gap: 6 }}>
          <button onClick={async () => {
            const { open } = await import("@tauri-apps/plugin-dialog");
            const dir = await open({ directory: true, title: "Select GameData/base (or any asset dir)" });
            if (!dir || Array.isArray(dir)) return;
            setStatus("scanning…");
            try { setStatus(await scanTauriAssetDir(dir)); refreshRoots(); }
            catch (e) { setStatus(String(e)); }
          }}>Scan asset dir</button>
        </div>
      ) : (
        <label>Pick .pk3 files (names indexed locally, nothing uploaded)
          <input type="file" accept=".pk3" multiple onChange={async (e) => {
            if (!e.target.files?.length) return;
            setStatus("indexing…");
            try { setStatus(await addWebPk3s(Array.from(e.target.files))); refreshRoots(); }
            catch (err) { setStatus(String(err)); }
          }} />
        </label>
      )}
      <div style={{ fontSize: 12, color: "#9aa" }}>{status}</div>
      {assetRoots.map((r) => (
        <div key={r.id} style={{ fontSize: 12 }}>{r.label} [{r.kind}]
          {" "}<button className="secondary" onClick={() => { removeAssetRoot(r.id); refreshRoots(); }}>remove</button>
        </div>
      ))}
      <div style={{ fontSize: 12, marginTop: 4 }}>
        index: {assetIndex.counts.textures} textures · {assetIndex.counts.shaders} shaders · map uses {used.size} · <span style={{ color: missing.length ? "#f87171" : "#4ade80" }}>{missing.length} missing</span>
      </div>

      <h3 style={{ margin: "12px 0 4px" }}>Surface properties — generated, auto-packed</h3>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 6 }}>Gameplay surfaces the editor generates itself: pixels + shader stage into the compile and ride the .pk3 automatically. No asset root needed.</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        <div style={{ border: `1px solid ${paintTexture === ICE_TEXTURE ? "#3b82f6" : "#2a2f37"}`, borderRadius: 8, padding: 6 }}>
          <div style={{ width: "100%", aspectRatio: "1", borderRadius: 4, background: "linear-gradient(135deg, #e8f6fc 0%, #9fd8ef 45%, #6fb9dd 100%)" }} title="ice surface swatch" />
          <div style={{ fontSize: 11, marginTop: 4 }}><b>Ice</b> <span style={{ color: "#9aa" }}>· slippery</span></div>
          <div style={{ fontSize: 10, color: "#9aa", wordBreak: "break-all" }}>
            {ICE_TEXTURE} · surfaceparm slick · generated
          </div>
          <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
            <button className="secondary" style={{ fontSize: 11 }} title="arm ice for face painting — slippery in-game" onClick={() => { setPaintTexture(ICE_TEXTURE); setTool("face"); }}>paint</button>
            <button className="secondary" style={{ fontSize: 11 }} title="arm ice for building new blocks" onClick={() => { setPaintTexture(ICE_TEXTURE); setTool("box"); }}>build</button>
          </div>
        </div>
      </div>

      <h3 style={{ margin: "12px 0 4px" }}>Presets — paint buckets that auto-pack</h3>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 6 }}>Applying a preset arms its primary texture for painting. Resolved files ride into the .pk3 automatically (Pack tab).</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {presets.map((p) => {
          const primary = p.textures[0];
          const key = (primary ?? "").toLowerCase();
          const resolved = !!primary && (findTextureRefs(primary).length > 0 || !!assetIndex.shaders[key]);
          return (
            <div key={p.id} style={{ border: `1px solid ${paintTexture === primary && primary ? "#3b82f6" : "#2a2f37"}`, borderRadius: 8, padding: 6 }}>
              {primary ? <Thumb texKey={primary} /> : <div style={{ width: "100%", aspectRatio: "1", background: "#0b0e13", borderRadius: 4, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, color: "#5b6470" }}>no texture</div>}
              <div style={{ fontSize: 11, marginTop: 4 }}><b>{p.name}</b> <span style={{ color: "#9aa" }}>· {p.category}</span></div>
              <div style={{ fontSize: 10, color: primary ? (resolved ? "#9aa" : "#f87171") : "#9aa", wordBreak: "break-all" }}>
                {primary || "—"}{primary && !resolved ? " (missing — scan assets or re-point)" : ""}
              </div>
              <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                <button className="secondary" style={{ fontSize: 11 }} title="arm texture for face painting" disabled={!primary} onClick={() => { setPaintTexture(primary); setTool("face"); }}>paint</button>
                <button className="secondary" style={{ fontSize: 11 }} title="arm texture for building new blocks" disabled={!primary} onClick={() => { setPaintTexture(primary); setTool("box"); }}>build</button>
                <button className="secondary" style={{ fontSize: 11 }} title="auto-add resolved bytes to the .pk3" onClick={() => updatePreset(p.id, { autoPack: !p.autoPack })}>pack:{p.autoPack ? "on" : "off"}</button>
                <button className="secondary" style={{ fontSize: 11 }} onClick={() => deletePreset(p.id)}>del</button>
              </div>
            </div>
          );
        })}
      </div>
      <div style={{ display: "flex", gap: 6, margin: "8px 0" }}>
        <input placeholder="New preset name…" value={presetName} onChange={(e) => setPresetName(e.target.value)} style={{ flex: 1 }} />
        <select value={presetCat} onChange={(e) => setPresetCat(e.target.value as PresetCategory)}>
          {(["floor", "wall", "trim", "terrain", "sky", "other"] as PresetCategory[]).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <button disabled={!paintTexture} title={paintTexture ? `uses ${paintTexture}` : "arm a paint texture first (click a card)"} onClick={() => {
          if (!paintTexture || !presetName.trim()) return;
          addPreset(createPreset(presetName.trim(), presetCat, paintTexture));
          setPresetName("");
        }}>save current as preset</button>
      </div>

      {paintTexture && <div style={{ fontSize: 12 }}>Painting: <code>{paintTexture}</code> <button className="secondary" onClick={() => setPaintTexture(null)}>stop</button></div>}
      {pendingFacePick && <div style={{ fontSize: 12, color: "#7dd3fc" }}>Face picked in Inspector — click "use for face" on any texture card below.</div>}

      <div style={{ display: "flex", gap: 6, margin: "8px 0" }}>
        <input placeholder="search textures/…" value={query} onChange={(e) => { setQuery(e.target.value); setPage(0); }} style={{ flex: 1 }} />
      </div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        {(["all", "starter", "used", "missing", "tool"] as Filter[]).map((f) => (
          <button key={f} className={filter === f ? "" : "secondary"} onClick={() => { setFilter(f); setPage(0); }}>
            <img src={FILTER_ICONS[f]} alt="" style={filterGlyph} /> {f}{f === "missing" ? ` (${missing.length})` : ""}
          </button>
        ))}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8 }}>
        {pageItems.map((h) => {
          const isMissing = filter === "missing";
          const usedCount = [...used].filter((u) => u.toLowerCase() === h.key).length;
          return (
            <div key={h.key} style={{ border: `1px solid ${paintTexture === h.key ? "#3b82f6" : "#2a2f37"}`, borderRadius: 8, padding: 6 }}>
              <Thumb texKey={h.key} />
              <div style={{ fontSize: 11, wordBreak: "break-all", marginTop: 4 }} title={h.key}>{h.key}</div>
              <div style={{ fontSize: 10, color: "#9aa" }}>
                {h.shader ? "shader" : `${h.refs.length} file${h.refs.length === 1 ? "" : "s"}`}
                {h.shader?.tool ? " · tool" : ""}{usedCount ? ` · used` : ""}
              </div>
              {!isMissing && (
                <div style={{ display: "flex", gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                  <button className="secondary" style={{ fontSize: 11 }} title="arm for face painting (3)" onClick={() => { setPaintTexture(h.key); setTool("face"); }}>paint</button>
                  <button className="secondary" style={{ fontSize: 11 }} title="arm for building blocks (2)" onClick={() => { setPaintTexture(h.key); setTool("box"); }}>build</button>
                  {pendingFacePick && (
                    <button style={{ fontSize: 11 }} onClick={() => {
                      updatePlaneTexture(pendingFacePick.entityId, pendingFacePick.brushIndex, pendingFacePick.planeIndex, h.key);
                      setSelected(pendingFacePick.entityId);
                      setPendingFacePick(null);
                    }}>use for face</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {filter === "missing" && missing.length > 0 && (
        <p style={{ fontSize: 12, color: "#9aa" }}>
          Missing textures render as shader-not-found in-game. Attach the files in the Pack tab with proper in-pack paths
          (e.g. <code>textures/mymap/wall01.jpg</code>), or re-texture the faces above.
        </p>
      )}
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, fontSize: 12, position: "sticky", bottom: 0, background: "#1a1e24", padding: "6px 0", borderTop: "1px solid #2a2f37" }}>
        <button className="secondary" disabled={page === 0} onClick={() => setPage(page - 1)}>‹</button>
        page {page + 1}/{pages} ({results.length})
        <button className="secondary" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>›</button>
      </div>
    </div>
  );
}
