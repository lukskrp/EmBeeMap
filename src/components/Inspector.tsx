// Registry-driven inspector: renders only valid keys for the selected classname.
// Types: side -> Team1/Team2 select, boolInt -> checkbox, int/float -> number, else text.
// Plus per-face texture editing for brush entities (pairs with the Textures tab picker).
// Phase 1: multi-selection view (member list, shared NPC side, group/delete-all),
// plus named groups (select together, move together via the viewport gizmo).
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useProject, type PatchRef } from "../store";
import type { MapDoc, Patch } from "../types/entities";
import { getEntityDef, registry } from "../lib/registry";
import { searchModels } from "../lib/assets";
import { describeBrush } from "../lib/bricks";import { DEFAULT_WORLD_TINT, TINT_PRESETS } from "../lib/viewTint";

function isNpcClass(classname: string): boolean {
  return classname === "NPC_spawner" || classname.startsWith("NPC_");
}

/** Numeric editor for the focused patch control vertex (xyz only; uv untouched). */
function PatchControlEditor(props: {
  hit: { patchRef: PatchRef; vert: number } | null;
  onClose: () => void;
  onMove: (ref: PatchRef, vert: number, delta: [number, number, number], joint?: boolean) => void;
  mapDoc: MapDoc;
}) {
  const { hit, onClose, onMove, mapDoc } = props;
  if (!hit) return null;
  const patch: Patch | undefined = hit.patchRef.kind === "worldPatch"
    ? (mapDoc.worldPatches ?? [])[hit.patchRef.index]
    : mapDoc.entities.find((e) => e.id === hit.patchRef.entityId)?.patches?.[hit.patchRef.index];
  const v = patch?.verts[hit.vert];
  if (!patch || !v) return null;
  const setAxis = (a: 0 | 1 | 2, raw: string) => {
    const n = Number(raw);
    if (!Number.isFinite(n)) return;
    const delta: [number, number, number] = [0, 0, 0];
    delta[a] = n - v.xyz[a];
    if (delta[a] !== 0) onMove(hit.patchRef, hit.vert, delta);
  };
  return (
    <div style={{ margin: "8px 0", padding: 8, border: "1px solid #38bdf8", borderRadius: 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <h4 style={{ margin: "0 0 4px" }}>Patch control #{hit.vert} ({patch.shader} {patch.width}×{patch.height})</h4>
        <button className="secondary" style={{ fontSize: 11 }} onClick={onClose}>close</button>
      </div>
      <div style={{ fontSize: 12, color: "#9aa" }}>Drag the blue handles in the Move tool (Ctrl = joint neighbours).</div>
      <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
        {(["x", "y", "z"] as const).map((name, a) => (
          <label key={name} style={{ flex: 1, fontSize: 12 }}>
            {name}
            <DebouncedInput type="number" value={String(v.xyz[a])} onCommit={(nv) => setAxis(a as 0 | 1 | 2, nv)} />
          </label>
        ))}
      </div>
    </div>
  );
}

/**
 * Text/number field with local draft state: commits on blur, Enter, or 400ms
 * idle — never per keystroke. The canvas scene rebuilds on every mapDoc swap,
 * so fully-controlled inputs jank the viewport while typing (and spam history
 * coalescing). Escape reverts to the last committed value.
 */
function DebouncedInput(props: {
  value: string;
  onCommit: (v: string) => void;
  type?: string;
  style?: CSSProperties;
  title?: string;
  placeholder?: string;
  disabled?: boolean;
  list?: string;
}) {
  const [draft, setDraft] = useState(props.value);
  const committedRef = useRef(props.value);
  const timer = useRef<number | null>(null);
  const clearTimer = () => {
    if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; }
  };
  useEffect(() => {
    committedRef.current = props.value;
    setDraft(props.value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.value]);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const commit = (v: string) => {
    clearTimer();
    if (v !== committedRef.current) {
      committedRef.current = v;
      props.onCommit(v);
    } else {
      setDraft(v);
    }
  };
  return (
    <input
      type={props.type ?? "text"}
      value={draft}
      style={props.style}
      title={props.title}
      placeholder={props.placeholder}
      disabled={props.disabled}
      list={props.list}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        clearTimer();
        timer.current = window.setTimeout(() => commit(v), 400);
      }}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") commit((e.target as HTMLInputElement).value);
        else if (e.key === "Escape") { clearTimer(); setDraft(committedRef.current); (e.target as HTMLInputElement).blur(); }
      }}
    />
  );
}

export default function Inspector() {
  const mapDoc = useProject((s) => s.mapDoc);
  const selectedId = useProject((s) => s.selectedId);
  const selectedIds = useProject((s) => s.selectedIds);
  const setSelected = useProject((s) => s.setSelected);
  const toggleSelected = useProject((s) => s.toggleSelected);
  const clearSelection = useProject((s) => s.clearSelection);
  const updateEntityField = useProject((s) => s.updateEntityField);
  const updateEntityOrigin = useProject((s) => s.updateEntityOrigin);
  const updatePlaneTexture = useProject((s) => s.updatePlaneTexture);
  const updateWorldPlaneTexture = useProject((s) => s.updateWorldPlaneTexture);
  const applyTextureToBrush = useProject((s) => s.applyTextureToBrush);
  const paintTexture = useProject((s) => s.paintTexture);
  const icarusScripts = useProject((s) => s.icarusScripts);
  const setPendingFacePick = useProject((s) => s.setPendingFacePick);
  const pendingFacePick = useProject((s) => s.pendingFacePick);
  const deleteEntity = useProject((s) => s.deleteEntity);
  const selectedWorld = useProject((s) => s.selectedWorld);
  const focusedPatchControl = useProject((s) => s.focusedPatchControl);
  const selectedPatches = useProject((s) => s.selectedPatches);
  const setFocusedPatchControl = useProject((s) => s.setFocusedPatchControl);
  const movePatchControl = useProject((s) => s.movePatchControl);
  const toggleWorldBrush = useProject((s) => s.toggleWorldBrush);
  const duplicateWorldBrush = useProject((s) => s.duplicateWorldBrush);
  const deleteWorldBrush = useProject((s) => s.deleteWorldBrush);
  const placeEntity = useProject((s) => s.placeEntity);
  const assetVersion = useProject((s) => s.assetVersion);
  const modelOptions = useMemo(() => {
    void assetVersion;
    return searchModels("", 200).map((h) => h.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assetVersion]);
  const brushTint = useProject((s) => s.brushTint);
  const setBrushTint = useProject((s) => s.setBrushTint);
  const groups = useProject((s) => s.groups);
  const createGroup = useProject((s) => s.createGroup);
  const renameGroup = useProject((s) => s.renameGroup);
  const deleteGroup = useProject((s) => s.deleteGroup);
  const selectGroup = useProject((s) => s.selectGroup);
  const [groupDraft, setGroupDraft] = useState("");
  const [renameDraft, setRenameDraft] = useState<Record<string, string>>({});

  const sel = mapDoc.entities.find((e) => e.id === selectedId);
  const multi = selectedIds
    .map((id) => mapDoc.entities.find((e) => e.id === id))
    .filter((e) => e !== undefined);
  const def = sel && selectedIds.length <= 1 ? getEntityDef(sel.classname) : undefined;

  const groupsSection = (
    <div style={{ marginTop: 12 }}>
      <h4 style={{ margin: "8px 0 4px" }}>Groups ({groups.length})</h4>
      {groups.length === 0 && (
        <div style={{ fontSize: 12, color: "#9aa" }}>
          Select 2+ entities, then Group (or Ctrl+G) — members select and move together.
        </div>
      )}
      {selectedIds.length >= 2 && (
        <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
          <input
            value={groupDraft}
            placeholder={`Group ${groups.length + 1}`}
            onChange={(e) => setGroupDraft(e.target.value)}
            style={{ flex: 1 }}
          />
          <button onClick={() => { const id = createGroup(groupDraft); if (id) { selectGroup(id); setGroupDraft(""); } }}>
            Group {selectedIds.length}
          </button>
        </div>
      )}
      {groups.map((gr) => (
        <div key={gr.id} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
          <input
            value={renameDraft[gr.id] ?? gr.name}
            onChange={(e) => setRenameDraft((p) => ({ ...p, [gr.id]: e.target.value }))}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== gr.name) renameGroup(gr.id, v);
              setRenameDraft((p) => { const n = { ...p }; delete n[gr.id]; return n; });
            }}
            style={{ flex: 1 }}
            title="rename (applies on blur)"
          />
          <span style={{ fontSize: 11, color: "#9aa" }}>{gr.memberIds.length}</span>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => selectGroup(gr.id)}>select</button>
          <button className="secondary" style={{ fontSize: 12 }} onClick={() => deleteGroup(gr.id)}>ungroup</button>
        </div>
      ))}
    </div>
  );

  if (selectedIds.length === 0 || multi.length === 0) {
    const worldSel = selectedWorld
      .map((i) => ({ index: i, brush: mapDoc.worldBrushes[i] }))
      .filter((w) => w.brush);
    if (worldSel.length > 0) {
      const firstTint = brushTint[worldSel[0].index] ?? DEFAULT_WORLD_TINT;
      const singleName = worldSel.length === 1 ? describeBrush(worldSel[0].brush) : null;
      return (
        <div>
          <h3 style={{ margin: "4px 0" }}>{singleName ? `${singleName} · solid` : `${worldSel.length} solid brushes`}</h3>
          <div style={{ fontSize: 12, color: "#9aa" }}>The player stands on it. Switch to the Move tool (V): drag the gizmo to move, orange corners to resize.</div>
          <fieldset style={{ marginTop: 8 }}>
            <legend>View tint (editor-only — never exported)</legend>
            <div style={{ fontSize: 11, color: "#9aa", marginBottom: 4 }}>Shows in flat mode; in textured mode only when “Tint in textured mode” is on (Layers tab).</div>
            <div style={{ display: "flex", gap: 4, flexWrap: "wrap", alignItems: "center" }}>
              {TINT_PRESETS.map((hex) => (
                <button
                  key={hex}
                  title={hex}
                  onClick={() => { for (const w of worldSel) setBrushTint(w.index, hex); }}
                  style={{
                    width: 24, height: 24, borderRadius: 4, padding: 0, cursor: "pointer",
                    background: hex, border: (firstTint.toUpperCase() === hex.toUpperCase()) ? "2px solid #fff" : "1px solid #555"
                  }}
                />
              ))}
              <input
                type="color"
                title="custom tint — applies to all selected brushes"
                value={firstTint}
                onChange={(e) => { for (const w of worldSel) setBrushTint(w.index, e.target.value); }}
                style={{ width: 28, height: 24, padding: 0, border: "1px solid #555", borderRadius: 4, background: "none", cursor: "pointer" }}
              />
              <button className="secondary" style={{ fontSize: 12 }} title="back to default green" onClick={() => { for (const w of worldSel) setBrushTint(w.index, null); }}>default</button>
            </div>
          </fieldset>
          <div style={{ maxHeight: 320, overflowY: "auto", margin: "6px 0" }}>
            {worldSel.map((w) => (
              <div key={w.index} style={{ marginBottom: 8, borderBottom: "1px solid #2a2f37", paddingBottom: 6 }}>
                <div style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 4 }}>
                  <span
                    title={brushTint[w.index] ?? DEFAULT_WORLD_TINT}
                    style={{ width: 12, height: 12, borderRadius: 3, background: brushTint[w.index] ?? DEFAULT_WORLD_TINT, border: "1px solid #555", flexShrink: 0 }}
                  />
                  <span style={{ fontSize: 12, flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`${w.brush.planes.length} faces — per-face JKA shaders, exported to .map`}>
                    brush #{w.index} · {w.brush.planes.length} faces
                  </span>
                  <button className="secondary" style={{ fontSize: 12 }} title="paint every face with the armed texture" disabled={!paintTexture} onClick={() => paintTexture && applyTextureToBrush({ kind: "world", index: w.index }, paintTexture)}>paint all{paintTexture ? "" : "…"}</button>
                  <button className="secondary" style={{ fontSize: 12 }} title="duplicate this brush" onClick={() => duplicateWorldBrush(w.index)}>dup</button>
                  <button className="secondary" style={{ fontSize: 12 }} title="remove from selection" onClick={() => toggleWorldBrush(w.index, true)}>×</button>
                </div>
                {w.brush.planes.map((p, pi) => (
                  <label key={pi} style={{ fontSize: 11 }}>face {w.index}.{pi} — .map shader
                    <span style={{ display: "flex", gap: 4 }}>
                      <DebouncedInput value={p.texture} onCommit={(nv) => updateWorldPlaneTexture(w.index, pi, nv)} style={{ flex: 1 }} />
                      <button className="secondary" style={{ fontSize: 11 }} title={paintTexture ? `paint with ${paintTexture}` : "arm a texture in Textures first"} disabled={!paintTexture} onClick={() => paintTexture && updateWorldPlaneTexture(w.index, pi, paintTexture)}>paint</button>
                    </span>
                  </label>
                ))}
                {!paintTexture && <div style={{ fontSize: 11, color: "#9aa" }}>Arm a texture in Textures to paint faces here or in the viewport (3).</div>}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <button className="secondary" onClick={() => { for (const w of [...worldSel].sort((a, b) => b.index - a.index)) deleteWorldBrush(w.index); }} title="Delete (Del)">Delete</button>
            <button className="secondary" onClick={clearSelection} title="Deselect (Esc)">Deselect</button>
          </div>
          {groupsSection}
        </div>
      );
    }
    // Quick-adds for a fresh map: every dead end contains its own exit.
    const missingT1 = !mapDoc.entities.some((e) => e.classname === "info_player_siegeteam1");
    const missingT2 = !mapDoc.entities.some((e) => e.classname === "info_player_siegeteam2");
    const missingLight = !mapDoc.entities.some((e) => e.classname === "light");
    return (
      <div>
        <h3>Nothing selected</h3>
        <p style={{ fontSize: 12, color: "#9aa" }}>
          Click anything in the viewport to edit it — or add what's missing:
        </p>
        <PatchControlEditor hit={focusedPatchControl} onClose={() => setFocusedPatchControl(null)} onMove={movePatchControl} mapDoc={mapDoc} />
        {(missingT1 || missingT2 || missingLight) && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
            {missingT1 && <button onClick={() => placeEntity("info_player_siegeteam1", [0, -256, 8])} title="drop a Team 1 spawn">Add Team 1 spawn</button>}
            {missingT2 && <button onClick={() => placeEntity("info_player_siegeteam2", [0, 256, 8])} title="drop a Team 2 spawn">Add Team 2 spawn</button>}
            {missingLight && <button onClick={() => placeEntity("light", [0, 0, 220])} title="drop a light">Add light</button>}
          </div>
        )}
        <p style={{ fontSize: 12, color: "#9aa" }}>
          Open the <b>place</b> tab for bricks, entities and NPCs — click an entry, then click in the viewport to drop it.
        </p>
        {groupsSection}
      </div>
    );
  }

  if (multi.length > 1 || selectedIds.length > 1) {
    const live = multi;
    const allNpc = live.length > 0 && live.every((e) => isNpcClass(e.classname));
    const sides = new Set(live.map((e) => e.fields["sim_side"] || e.fields["side"] || "?"));
    return (
      <div>
        <h3 style={{ margin: "4px 0" }}>{live.length} selected</h3>
        <div style={{ fontSize: 12, color: "#9aa" }}>Ctrl+click adds · Move tool (V) drags the gizmo · Esc clears</div>
        {selectedWorld.length > 0 && (
          <div style={{ fontSize: 12, color: "#9aa" }}>{selectedWorld.length} world brush{selectedWorld.length === 1 ? "" : "es"} also selected — moves together via the gizmo.</div>
        )}
        {selectedPatches.length > 0 && (
          <div style={{ fontSize: 12, color: "#9aa" }}>{selectedPatches.length} world patch{selectedPatches.length === 1 ? "" : "es"} also selected — moves together via the gizmo. Preview tessellation matches the true curve within ~0.18u; in-game silhouette can differ ~2u at default cvars (r_subdivisions).</div>
        )}
        <div style={{ maxHeight: 220, overflowY: "auto", margin: "6px 0" }}>
          {live.map((e) => (
            <div key={e.id} style={{ display: "flex", gap: 4, alignItems: "center", marginBottom: 2 }}>
              <button
                className={e.id === selectedId ? "" : "secondary"}
                style={{ fontSize: 12, flex: 1, textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                title={`${e.id} — click to isolate`}
                onClick={() => setSelected(e.id)}
              >
                {e.classname} · {e.fields["targetname"] || e.id.slice(-4)}
              </button>
              <button className="secondary" style={{ fontSize: 12 }} title="remove from selection" onClick={() => toggleSelected(e.id, true)}>×</button>
            </div>
          ))}
        </div>
        {allNpc && (
          <div style={{ fontSize: 12, margin: "6px 0" }}>
            Side for all: {sides.size === 1 ? <b>{[...sides][0] === "1" ? "Team 1" : [...sides][0] === "2" ? "Team 2" : [...sides][0]}</b> : <b>mixed</b>}{" "}
            {[1, 2].map((s) => (
              <button key={s} className="secondary" style={{ fontSize: 12 }} onClick={() => {
                for (const e of live) updateEntityField(e.id, e.fields["sim_side"] !== undefined ? "sim_side" : "side", String(s));
              }}>Team {s}</button>
            ))}
          </div>
        )}
        <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
          <button onClick={() => { const id = createGroup(groupDraft || undefined); if (id) { selectGroup(id); setGroupDraft(""); } }}>
            Group {live.length} (Ctrl+G)
          </button>
          <button className="secondary" onClick={() => { for (const e of [...live]) deleteEntity(e.id); }} title="Delete all selected (Del)">Delete all</button>
          <button className="secondary" onClick={clearSelection} title="Deselect (Esc)">Deselect</button>
        </div>
        {groupsSection}
        <datalist id="embee-scripts">{icarusScripts.map((s) => <option key={s.name} value={s.name} />)}</datalist>
      <datalist id="embee-models">{modelOptions.map((m) => <option key={m} value={m} />)}</datalist>
      </div>
    );
  }

  if (!sel || !def) {
    return (
      <div>
        <p style={{ fontSize: 12, color: "#9aa" }}>Selected entity is missing or has no registry definition.</p>
        <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
          <button className="secondary" onClick={clearSelection}>Deselect</button>
        </div>
        {groupsSection}
      </div>
    );
  }
  const memberGroups = groups.filter((g) => g.memberIds.includes(sel.id));

  const allKeys = [...registry.commonKeys.filter((k) => ["target", "targetname", "target2", "origin", "spawnflags", "usescript", "spawnscript", "deathscript", "script_targetname"].includes(k.name)), ...def.keys];
  const seen = new Set<string>();
  const keys = allKeys.filter((k) => (seen.has(k.name) ? false : (seen.add(k.name), true)));

  return (
    <div>
      <h3 style={{ margin: "4px 0" }}>{sel.classname}</h3>
      <div style={{ fontSize: 12, color: "#9aa" }}>{def.description} {def.side ? `(fixed side: Team ${def.side})` : ""}</div>
      {memberGroups.length > 0 && (
        <div style={{ fontSize: 12, marginTop: 4 }}>
          In group{memberGroups.length === 1 ? "" : "s"}:{" "}
          {memberGroups.map((g) => (
            <button key={g.id} className="secondary" style={{ fontSize: 11 }} onClick={() => selectGroup(g.id)} title="select the whole group">
              {g.name} ({g.memberIds.length})
            </button>
          ))}
        </div>
      )}
      <div style={{ fontSize: 12, color: "#9aa" }}>Tip: switch to the Move tool (V) and drag the gizmo — no typing needed.</div>
      {selectedWorld.length > 0 && (
        <div style={{ fontSize: 12, color: "#9aa" }}>{selectedWorld.length} world brush{selectedWorld.length === 1 ? "" : "es"} also selected — moves together via the gizmo.</div>
      )}
      {selectedPatches.length > 0 && (
        <div style={{ fontSize: 12, color: "#9aa" }}>{selectedPatches.length} world patch{selectedPatches.length === 1 ? "" : "es"} also selected — moves together via the gizmo. Preview tessellation matches the true curve within ~0.18u; in-game silhouette can differ ~2u at default cvars (r_subdivisions).</div>
      )}
      <PatchControlEditor hit={focusedPatchControl} onClose={() => setFocusedPatchControl(null)} onMove={movePatchControl} mapDoc={mapDoc} />
      <label>origin (x y z)
        <DebouncedInput
          value={sel.fields["origin"] ?? ""}
          onCommit={(v) => {
            updateEntityField(sel.id, "origin", v);
            const p = v.trim().split(/\s+/).map(Number);
            if (p.length === 3 && p.every(Number.isFinite)) updateEntityOrigin(sel.id, [p[0], p[1], p[2]]);
          }}
        />
      </label>
      {keys.filter((k) => k.name !== "origin").map((k) => {
        const v = sel.fields[k.name] ?? String(k.default ?? "");
        if (k.type === "side") {
          return <label key={k.name}>{k.name} — Team (generic)<select value={v} onChange={(e) => updateEntityField(sel.id, k.name, e.target.value)}>
            <option value="1">1 — Team 1</option><option value="2">2 — Team 2</option>
          </select></label>;
        }
        if (k.type === "boolInt") {
          return <label key={k.name} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>{k.name}
            <input type="checkbox" checked={v === "1"} onChange={(e) => updateEntityField(sel.id, k.name, e.target.checked ? "1" : "0")} /></label>;
        }
        if (k.type === "int" || k.type === "float") {
          return <label key={k.name}>{k.name}{k.description ? ` — ${k.description}` : ""}
            <DebouncedInput type="number" value={v} onCommit={(nv) => updateEntityField(sel.id, k.name, nv)} /></label>;
        }
        if (k.type === "model") {
          return <label key={k.name}>{k.name} — session model (import a .pk3 in Place → Imported models)
            <DebouncedInput value={v} list="embee-models" onCommit={(nv) => updateEntityField(sel.id, k.name, nv)} /></label>;
        }
        return <label key={k.name}>{k.name}{k.description ? ` — ${k.description}` : ""}
          <DebouncedInput value={v} list={["usescript", "spawnscript", "deathscript"].includes(k.name) ? "embee-scripts" : undefined} onCommit={(nv) => updateEntityField(sel.id, k.name, nv)} /></label>;
      })}
      {def.spawnflags?.length ? (
        <fieldset><legend>spawnflags</legend>
          {def.spawnflags.map((s) => {
            const cur = Number(sel.fields["spawnflags"] ?? 0);
            const on = (cur & (1 << s.bit)) !== 0;
            return <label key={s.bit} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input type="checkbox" checked={on} onChange={(e) => {
                const nv = e.target.checked ? cur | (1 << s.bit) : cur & ~(1 << s.bit);
                updateEntityField(sel.id, "spawnflags", String(nv));
              }} /> {s.bit}: {s.name} <span style={{ color: "#9aa" }}>{s.description ?? ""}</span></label>;
          })}
        </fieldset>
      ) : null}
      {sel.brushes?.length ? (
        <fieldset><legend>Faces ({sel.brushes.reduce((a, b) => a + b.planes.length, 0)} planes)</legend>
          {sel.brushes.map((b, bi) => (
            <div key={bi} style={{ marginBottom: 6 }}>
              <div style={{ fontSize: 12, color: "#9aa" }}>brush {bi + 1}/{sel.brushes!.length}</div>
              {b.planes.map((p, pi) => {
                const picked = pendingFacePick?.entityId === sel.id && pendingFacePick.brushIndex === bi && pendingFacePick.planeIndex === pi;
                return (
                  <label key={pi}>face {bi}.{pi}
                    <span style={{ display: "flex", gap: 4 }}>
                      <DebouncedInput value={p.texture} onCommit={(nv) => updatePlaneTexture(sel.id, bi, pi, nv)} style={{ flex: 1 }} />
                      <button className={picked ? "" : "secondary"} onClick={() => setPendingFacePick(picked ? null : { entityId: sel.id, brushIndex: bi, planeIndex: pi })}>
                        {picked ? "picked…" : "pick"}
                      </button>
                    </span>
                  </label>
                );
              })}
            </div>
          ))}
          <div style={{ fontSize: 12, color: "#9aa" }}>"pick" arms a face — choose its texture in the Textures tab (or type a shader path above).</div>
        </fieldset>
      ) : null}
      <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
        <button className="secondary" onClick={() => setSelected(null)} title="Deselect (Esc)">Deselect</button>
        <button className="secondary" onClick={() => deleteEntity(sel.id)} title="Delete (Del)">Delete</button>
      </div>
      {groupsSection}
      <datalist id="embee-scripts">{icarusScripts.map((s) => <option key={s.name} value={s.name} />)}</datalist>
      <datalist id="embee-models">{modelOptions.map((m) => <option key={m} value={m} />)}</datalist>
    </div>
  );
}
