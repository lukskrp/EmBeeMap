// Layers panel: eye/lock/solo per layer, with live entity counts.
// Membership is derived (layerOf), visibility/lock live in the store and persist in the project file.
import { useMemo } from "react";
import { useProject } from "../store";
import { LAYER_DEFS, defaultLayers, layerOf, type LayerId } from "../lib/layers";
import { detectRooms } from "../lib/rooms";
import { parseBsp } from "../lib/bsp";
import { roomDiagramCanvas, roomDiagramSvg } from "../lib/roomsExport";

export default function LayersTab() {
  const mapDoc = useProject((s) => s.mapDoc);
  const layers = useProject((s) => s.layers);
  const setLayer = useProject((s) => s.setLayer);
  const soloLayer = useProject((s) => s.soloLayer);
  const xray = useProject((s) => s.xray);
  const setXray = useProject((s) => s.setXray);
  const tintInTextured = useProject((s) => s.tintInTextured);
  const setTintInTextured = useProject((s) => s.setTintInTextured);
  const planInset = useProject((s) => s.planInset);
  const setPlanInset = useProject((s) => s.setPlanInset);
  const sketch = useProject((s) => s.sketch);
  const setSketch = useProject((s) => s.setSketch);
  const clearSelection = useProject((s) => s.clearSelection);
  const toggleWorldBrush = useProject((s) => s.toggleWorldBrush);
  const bspRef = useProject((s) => s.bspRef);
  const setBspRef = useProject((s) => s.setBspRef);
  const bspParsed = useMemo(() => (bspRef ? parseBsp(bspRef.data) : null), [bspRef]);
  const setActiveRoomId = useProject((s) => s.setActiveRoomId);

  // B2 rooms: detected only while sketch mode is on (same gate as the fills).
  const scan = useMemo(
    () => (sketch ? detectRooms(mapDoc) : null),
    [mapDoc, sketch]
  );
  const rooms = scan?.rooms ?? [];
  const doors = scan?.doors ?? [];

  /** B4: download the room diagram (SVG text or PNG raster). */
  const exportDiagram = (format: "svg" | "png") => {
    if (!scan) return;
    const base = `${mapDoc.mapName || "mymap"}-diagram`;
    if (format === "svg") {
      const text = roomDiagramSvg(mapDoc, scan);
      const url = URL.createObjectURL(new Blob([text], { type: "image/svg+xml" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${base}.svg`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } else {
      const canvas = roomDiagramCanvas(mapDoc, scan);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${base}.png`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }, "image/png");
    }
  };

  const counts = useMemo(() => {
    const c = {} as Record<LayerId, number>;
    for (const d of LAYER_DEFS) c[d.id] = 0;
    c.world = mapDoc.worldBrushes.length;
    for (const e of mapDoc.entities) c[layerOf(e.classname)]++;
    c.grid = 1;
    c.bspref = bspParsed && bspParsed.ok ? bspParsed.census.faces : 0;
    return c;
  }, [mapDoc, bspParsed]);

  const anyHidden = LAYER_DEFS.some((d) => !layers[d.id]?.visible);

  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        <button className="secondary" style={{ fontSize: 12 }} onClick={() => soloLayer(null)}>show all</button>
        {anyHidden && <span style={{ fontSize: 11, color: "#9aa", alignSelf: "center" }}>hidden layers are skipped by picking — and by the sim later</span>}
      </div>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4, fontSize: 12 }} title="World brushes go translucent so entity markers read through them (H)">
        <input type="checkbox" checked={xray} onChange={(e) => setXray(e.target.checked)} /> X-ray — see through world
      </label>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4, fontSize: 12 }} title="OFF (default): textured faces sit on clay-brown so true paint reads. ON: legacy look with the view tint under textures too. Flat mode always shows the tint.">
        <input type="checkbox" checked={tintInTextured} onChange={(e) => setTintInTextured(e.target.checked)} /> Tint in textured mode
      </label>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4, fontSize: 12 }} title="Square top-down inset in the viewport corner, following the camera target">
        <input type="checkbox" checked={planInset} onChange={(e) => setPlanInset(e.target.checked)} /> Plan inset — top-down
      </label>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8, fontSize: 12 }} title="Texture-less architect diagram: paper fills, ink edges, paper backdrop. Entity markers stay as symbols. Rooms listed below (2D detection at eye level).">
        <input type="checkbox" checked={sketch} onChange={(e) => setSketch(e.target.checked)} /> Sketch view — architect diagram
      </label>
      {sketch && (
        <div style={{ marginBottom: 8, border: "1px solid #2a2f37", borderRadius: 6, padding: 6 }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }} title="2D flood-fill on a wall-height slice (eye level). ≥270° walled reads as a room; open ends read as corridors. Diamonds in the viewport mark detected doors.">
            Rooms {rooms.length > 0 && <span style={{ color: "#9aa", fontWeight: 400 }}>({rooms.length} · {doors.length} door{doors.length === 1 ? "" : "s"})</span>}
          </div>
          {rooms.length === 0 && (
            <div style={{ fontSize: 11, color: "#9aa" }}>No enclosed spaces at eye level — build walls around a floor.</div>
          )}
          {rooms.map((r) => (
            <div key={r.id} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 2, fontSize: 12 }}>
              <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${r.areaU2.toLocaleString()}u² (~${r.areaM2.toFixed(1)}m²) · ${Math.round(r.enclosure * 100)}% walled · floor z=${r.floorZ}`}>
                {r.name} <span style={{ color: "#9aa" }}>· {r.areaU2.toLocaleString()}u² (~{r.areaM2.toFixed(1)}m²)</span>
              </span>
              <button
                className="secondary"
                style={{ fontSize: 11, flexShrink: 0 }}
                title={`select the ${r.brushIndices.length} bounding walls + draw dimensions (click the fill in sketch view for the same)`}
                onClick={() => { clearSelection(); for (const bi of r.brushIndices) toggleWorldBrush(bi, true); setActiveRoomId(r.id); }}
              >
                select
              </button>
            </div>
          ))}
          {rooms.length > 0 && (
            <div style={{ display: "flex", gap: 6, marginTop: 6 }} title="Top-down diagram: white bg, black walls, pastel rooms, names, doors. For sharing/feedback.">
              <button className="secondary" style={{ fontSize: 11 }} onClick={() => exportDiagram("svg")}>SVG</button>
              <button className="secondary" style={{ fontSize: 11 }} onClick={() => exportDiagram("png")}>PNG</button>
              <span style={{ fontSize: 11, color: "#9aa", alignSelf: "center" }}>export diagram</span>
            </div>
          )}
        </div>
      )}
      <div style={{ marginBottom: 8, border: "1px solid #2a2f37", borderRadius: 6, padding: 6 }} title="Compiled-map ghost for tracing: read-only face soup, never editable, never saved. Session-only (unload drops the bytes).">
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>BSP reference</div>
        {!bspRef && (
          <label style={{ display: "block", fontSize: 12, color: "#9aa" }}>
            Load a .bsp to trace against it
            <input
              type="file" accept=".bsp,.RBSP,.BSP"
              style={{ display: "block", marginTop: 4 }}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const data = new Uint8Array(await f.arrayBuffer());
                  setBspRef({ name: f.name, data });
                } catch {
                  setBspRef(null);
                }
              }}
            />
          </label>
        )}
        {bspRef && (
          <div style={{ fontSize: 12 }}>
            <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", marginBottom: 2 }} title={bspRef.name}>{bspRef.name}</div>
            {bspParsed && bspParsed.ok ? (
              <div style={{ color: "#9aa", marginBottom: 4 }}>
                {bspParsed.census.faces} faces · {bspParsed.census.verts} verts · {bspParsed.census.entities} entities
                {bspParsed.census.skippedFaces > 0 && <span> · {bspParsed.census.skippedFaces} skipped</span>}
              </div>
            ) : (
              <div style={{ color: "#f87171", marginBottom: 4 }}>
                unreadable{(bspParsed && !bspParsed.ok) ? `: ${bspParsed.error.message}` : ""}
              </div>
            )}
            <button className="secondary" style={{ fontSize: 11 }} title="Unload the BSP ghost (frees the bytes)" onClick={() => setBspRef(null)}>unload</button>
          </div>
        )}
      </div>
      {LAYER_DEFS.map((d) => {
        const st = layers[d.id] ?? defaultLayers()[d.id];
        return (
          <div key={d.id} style={{ display: "flex", gap: 6, alignItems: "center", padding: "3px 0", opacity: st.visible ? 1 : 0.55 }} title={d.hint}>
            <button className={st.visible ? "" : "secondary"} style={{ fontSize: 12, width: 30 }} title={st.visible ? "hide" : "show"} onClick={() => setLayer(d.id, { visible: !st.visible })}>
              {st.visible ? "◉" : "○"}
            </button>
            <button className={st.locked ? "" : "secondary"} style={{ fontSize: 12, width: 30 }} title={st.locked ? "unlock (pickable)" : "lock (not pickable)"} onClick={() => setLayer(d.id, { locked: !st.locked })}>
              {st.locked ? "🔒" : "🔓"}
            </button>
            <button className="secondary" style={{ fontSize: 11 }} title="solo this layer" onClick={() => soloLayer(d.id)}>S</button>
            <span style={{ fontSize: 12, flex: 1 }}>{d.label}</span>
            <span style={{ fontSize: 11, color: "#9aa" }}>{counts[d.id]}</span>
          </div>
        );
      })}
    </div>
  );
}
