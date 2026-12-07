// Toolbox palette (Roblox Toolbox equivalent): searchable point entities + NPC roster.
// Click to arm → a ghost follows the cursor in the viewport, click drops the entity,
// Esc (or clicking the armed row) disarms. NPC side/behavior pickers stamp every NPC
// drop at drop time — no post-hoc Inspector edits. Stays armed for rapid multi-drops.
import { useMemo, useEffect, useRef, useState } from "react";
import { useProject } from "../store";
import { buildPalette, filterPalette, isNpcClassname } from "../lib/palette";
import { BRICK_DEFS, brickDef, brickIdFromRef, brickRef, isBrickRef } from "../lib/bricks";
import { GLASS_DEFS, glassDef, glassIdFromRef, glassRef, isGlassRef } from "../lib/glass";
import { KIT_DEFS, isKitRef, kitDef, kitIdFromRef, kitRef } from "../lib/kits";
import { entityColor } from "../lib/registry";
import { addWebPk3s, assetIndex, findModelRefs, isTauri, scanTauriAssetDir, searchModels } from "../lib/assets";
import { modelBasename, modelKeyFromRef, modelRef } from "../lib/modelPlace";
import { modelCategoryOf, type ModelCategory } from "../lib/models/index";

// Static: registry + roster don't change at runtime.
const PALETTE = buildPalette();

function dot(classname: string): string {
  const [r, g, b] = entityColor(classname);
  return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
}

/** Red dot: shows while its group holds models newer than the last view. */
function NewDot({ groupId, active }: { groupId: string; active: boolean }) {
  const seq = useProject((s) => s.modelImportSeq);
  const seen = useProject((s) => s.seenModelGroups[groupId] ?? -1);
  const mark = useProject((s) => s.markModelGroupSeen);
  const ref = useRef<HTMLSpanElement>(null);
  const show = active && seq > 0 && seen < seq;
  useEffect(() => {
    if (!show) return;
    const el = ref.current?.parentElement;
    if (!el || typeof IntersectionObserver === "undefined") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const io = new IntersectionObserver((es) => {
      for (const e of es) {
        if (e.isIntersecting) {
          if (!timer) timer = setTimeout(() => mark(groupId), 1200);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      }
    }, { threshold: 0.4 });
    io.observe(el);
    return () => {
      io.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, [show, groupId, mark]);
  if (!show) return null;
  return (
    <span
      ref={ref}
      title="new in this update"
      style={{ display: "inline-block", width: 8, height: 8, borderRadius: 4, background: "#ef4444", flexShrink: 0 }}
    />
  );
}

const MODEL_GROUPS: { id: string; cat: ModelCategory; title: string; hint: string }[] = [
  { id: "models-static", cat: "static", title: "Static mesh · md3 / ase / obj", hint: "real mesh preview" },
  { id: "models-ghoul2", cat: "ghoul2", title: "Ghoul2 · .glm", hint: "proxy preview — the engine renders the real thing" },
  { id: "models-unsupported", cat: "unsupported", title: "Other", hint: "engine-side only" },
];

/**
 * Session-imported models: picked .pk3s are indexed while the app runs (never
 * bundled), listed here by format, armed into misc_model drops, packable on
 * demand from the Pack tab.
 */
function ImportedModels({ query }: { query: string }) {
  const assetVersion = useProject((s) => s.assetVersion);
  const setAssetRoots = useProject((s) => s.setAssetRoots);
  const noteModelImport = useProject((s) => s.noteModelImport);
  const placeArmed = useProject((s) => s.placeArmed);
  const armPlacement = useProject((s) => s.armPlacement);
  const cancelPlacement = useProject((s) => s.cancelPlacement);
  const modelPack = useProject((s) => s.modelPack);
  const setModelPack = useProject((s) => s.setModelPack);
  const [status, setStatus] = useState("No session models — pick a .pk3 (or scan) to import.");
  const armedModel = modelKeyFromRef(placeArmed);

  const hits = useMemo(() => {
    void assetVersion;
    const q = query.trim().toLowerCase();
    return searchModels(q, 500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, assetVersion]);

  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    setStatus("indexing…");
    try {
      const before = Object.keys(assetIndex.models).length;
      const msg = await addWebPk3s(files);
      const added = Object.keys(assetIndex.models).length - before;
      setAssetRoots();
      noteModelImport(added);
      setStatus(added > 0 ? `${msg} — session only` : `${msg} — no models inside`);
    } catch (e) {
      setStatus(String(e));
    }
  };

  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5 }}>
        — Imported models — ({hits.length})
      </div>
      {isTauri() ? (
        <button
          className="secondary"
          style={{ fontSize: 12, marginTop: 4 }}
          onClick={async () => {
            const { open } = await import("@tauri-apps/plugin-dialog");
            const dir = await open({ directory: true, title: "Select GameData/base (or any asset dir)" });
            if (!dir || Array.isArray(dir)) return;
            setStatus("scanning…");
            try {
              const before = Object.keys(assetIndex.models).length;
              const msg = await scanTauriAssetDir(dir);
              const added = Object.keys(assetIndex.models).length - before;
              setAssetRoots();
              noteModelImport(added);
              setStatus(added > 0 ? `${msg} — session only` : `${msg} — no models inside`);
            } catch (e) {
              setStatus(String(e));
            }
          }}
        >
          Scan asset dir for models
        </button>
      ) : (
        <label style={{ fontSize: 12 }}>
          Pick .pk3 files (session only, nothing uploaded)
          <input
            type="file"
            accept=".pk3,.zip"
            multiple
            onChange={(e) => {
              void importFiles(e.target.files ? Array.from(e.target.files) : []);
              e.target.value = "";
            }}
          />
        </label>
      )}
      <div style={{ fontSize: 11, color: "#9aa", marginTop: 2 }}>{status}</div>
      {MODEL_GROUPS.map((g) => {
        const list = hits.filter((h) => modelCategoryOf(h.key) === g.cat);
        if (!list.length) return null;
        return (
          <div key={g.id} style={{ marginTop: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5 }}>
              <NewDot groupId={g.id} active={list.length > 0} />
              <span>{g.title} ({list.length})</span>
            </div>
            <div style={{ fontSize: 10, color: "#5b6470", marginBottom: 2 }}>{g.hint}</div>
            {list.slice(0, 60).map((h) => {
              const ref = modelRef(h.key);
              const armed = placeArmed === ref;
              const root = findModelRefs(h.key)[0];
              const packOn = modelPack[h.key] !== false;
              return (
                <div key={h.key} style={{ display: "flex", gap: 6, alignItems: "center", width: "100%", fontSize: 12, marginBottom: 2 }}>
                  <button
                    className={armed ? "" : "secondary"}
                    style={{ display: "flex", gap: 6, alignItems: "center", flex: 1, minWidth: 0, textAlign: "left", fontSize: 12 }}
                    title={armed ? `placing ${h.key} — click to disarm` : `place misc_model with model "${h.key}"`}
                    onClick={() => (armed ? cancelPlacement() : armPlacement(ref))}
                  >
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: g.cat === "static" ? "#6aa86a" : g.cat === "ghoul2" ? "#a78bfa" : "#9aa", flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{modelBasename(h.key)}</span>
                    <span style={{ color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {h.format}{root ? ` · ${root.pk3}` : ""}</span>
                  </button>
                  <button
                    className="secondary"
                    style={{ fontSize: 11, flexShrink: 0 }}
                    title={packOn ? "packed into the .pk3 on demand — click to exclude" : "excluded from the .pk3 — click to include"}
                    onClick={() => setModelPack(h.key, !packOn)}
                  >
                    pack:{packOn ? "on" : "off"}
                  </button>
                </div>
              );
            })}
            {list.length > 60 && <div style={{ fontSize: 11, color: "#9aa" }}>…{list.length - 60} more — narrow the search.</div>}
          </div>
        );
      })}
      {hits.length === 0 && (
        <div style={{ fontSize: 11, color: "#5b6470", marginTop: 4 }}>
          {query ? "No imported models match." : armedModel ? `Armed: ${modelBasename(armedModel)} — click in the viewport to drop.` : "Nothing yet."}
        </div>
      )}
    </div>
  );
}

export default function PlacePanel() {
  const placeArmed = useProject((s) => s.placeArmed);
  const armPlacement = useProject((s) => s.armPlacement);
  const cancelPlacement = useProject((s) => s.cancelPlacement);
  const setTool = useProject((s) => s.setTool);
  const donePlacing = () => { cancelPlacement(); setTool("select"); };
  const allowOverlap = useProject((s) => s.allowOverlap);
  const setAllowOverlap = useProject((s) => s.setAllowOverlap);
  const faceSnap = useProject((s) => s.faceSnap);
  const setFaceSnap = useProject((s) => s.setFaceSnap);
  const dragPaint = useProject((s) => s.dragPaint);
  const setDragPaint = useProject((s) => s.setDragPaint);
  const npcDraft = useProject((s) => s.npcDraft);
  const setNpcDraft = useProject((s) => s.setNpcDraft);
  const [query, setQuery] = useState("");

  const entries = useMemo(() => filterPalette(PALETTE, query), [query]);
  const groups = useMemo(() => {
    const m = new Map<string, typeof entries>();
    for (const e of entries) {
      const g = m.get(e.category);
      if (g) g.push(e);
      else m.set(e.category, [e]);
    }
    return [...m.entries()];
  }, [entries]);

  const armedIsNpc = placeArmed ? !isKitRef(placeArmed) && !isBrickRef(placeArmed) && !isGlassRef(placeArmed) && isNpcClassname(placeArmed) : false;
  const armedKit = placeArmed ? kitIdFromRef(placeArmed) : null;
  const armedBrick = placeArmed ? brickIdFromRef(placeArmed) : null;
  const armedGlass = placeArmed ? glassIdFromRef(placeArmed) : null;
  const armedModel = placeArmed ? modelKeyFromRef(placeArmed) : null;

  const brickEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q ? BRICK_DEFS : BRICK_DEFS.filter((b) =>
      b.label.toLowerCase().includes(q) || b.description.toLowerCase().includes(q) || b.id.includes(q));
    return list;
  }, [query]);

  const glassEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q ? GLASS_DEFS : GLASS_DEFS.filter((g) =>
      g.label.toLowerCase().includes(q) || g.description.toLowerCase().includes(q) || g.id.includes(q) || g.classname.includes(q));
    return list;
  }, [query]);

  const kitEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return KIT_DEFS;
    return KIT_DEFS.filter((k) =>
      k.label.toLowerCase().includes(q) || k.description.toLowerCase().includes(q) || k.id.includes(q));
  }, [query]);

  return (
    <div>
      <label>Search toolbox
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="stormtrooper, light, spawn, objective…"
        />
      </label>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8, margin: "0 0 8px" }} title="Off (default): drops that would interpenetrate existing solids are blocked and show red. On: legacy overlapping placement.">
        <input type="checkbox" checked={allowOverlap} onChange={(e) => setAllowOverlap(e.target.checked)} />
        <span style={{ fontSize: 12 }}>Allow overlaps <span style={{ color: "#9aa" }}>— solids may interpenetrate</span></span>
      </label>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8, margin: "0 0 8px" }} title="On (default): drops starting on a face seat flush against it (side faces dock flush). Off: center the volume on the hit point.">
        <input type="checkbox" checked={faceSnap} onChange={(e) => setFaceSnap(e.target.checked)} />
        <span style={{ fontSize: 12 }}>Face snap <span style={{ color: "#9aa" }}>— side faces dock flush (F)</span></span>
      </label>
      <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8, margin: "0 0 8px" }} title="On (default): hold left-drag to keep stamping every footprint. Off: clicks only. Each drop still honors snap + no-overlap.">
        <input type="checkbox" checked={dragPaint} onChange={(e) => setDragPaint(e.target.checked)} />
        <span style={{ fontSize: 12 }}>Drag paint <span style={{ color: "#9aa" }}>— hold LMB to keep placing</span></span>
      </label>
      {placeArmed ? (
        <div style={{ fontSize: 12, background: "rgba(59,130,246,.15)", border: "1px solid #3b82f6", padding: "6px 8px", borderRadius: 6, marginBottom: 8 }}>
          {armedBrick
            ? <>placing <b>{brickDef(armedBrick).label}</b> — click or drag on the green floor to drop slabs (stays armed for multi-drops), then press ▶ to walk on it.</>
            : armedGlass
              ? <>placing <b>{glassDef(armedGlass).label}</b> ({glassDef(armedGlass).breakable ? `breakable · health ${glassDef(armedGlass).health}` : "unbreakable"}) — click or drag to drop glass (stays armed).</>
              : <>placing <b>{armedKit ? kitDef(armedKit).label : armedModel ? `${modelBasename(armedModel)} (misc_model)` : placeArmed}</b> — click or drag in the viewport to drop (stays armed
            for multi-drops)</>}
          <div style={{ marginTop: 4, display: "flex", gap: 6 }}>
            <button className="secondary" style={{ fontSize: 12 }} onClick={donePlacing}>done (Esc)</button>
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8 }}>
          Click an entry, then click or drag in the viewport to drop it. Bricks are solid and snap flush to touching geometry — the player stands on them.
        </div>
      )}
      {armedIsNpc && (
        <fieldset style={{ marginBottom: 8 }}>
          <legend>NPC drop: side + behavior</legend>
          <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
            {([1, 2, 0] as const).map((s) => (
              <button
                key={s}
                className={npcDraft.side === s ? "" : "secondary"}
                style={{ fontSize: 12 }}
                title={s === 0 ? "no side stamped" : `Team ${s}`}
                onClick={() => setNpcDraft({ side: s })}
              >
                {s === 0 ? "unset" : `Team ${s}`}
              </button>
            ))}
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            {(["guard", "patrol", "wander"] as const).map((b) => (
              <button
                key={b}
                className={npcDraft.behavior === b ? "" : "secondary"}
                style={{ fontSize: 12 }}
                onClick={() => setNpcDraft({ behavior: b })}
              >
                {b}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 4 }}>{entries.length} of {PALETTE.length}</div>
      <ImportedModels query={query} />
      <div style={{ maxHeight: 560, overflowY: "auto" }}>
        {(["structures", "props"] as const).map((g) => {
          const list = brickEntries.filter((b) => b.group === g);
          if (!list.length) return null;
          return (
            <div key={`__bricks_${g}`} style={{ marginBottom: 8 }}>
              <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5 }}>
                Bricks · {g} ({list.length})
              </div>
              {list.map((b) => {
              const ref = brickRef(b.id);
              const armed = placeArmed === ref;
              return (
                <button
                  key={b.id}
                  className={armed ? "" : "secondary"}
                  style={{ display: "flex", gap: 6, alignItems: "center", width: "100%", textAlign: "left", fontSize: 12, marginBottom: 2 }}
                  title={armed ? `placing ${b.label} — click to disarm` : `place ${ref} (${b.size.join("×")})`}
                  onClick={() => (armed ? donePlacing() : armPlacement(ref))}
                >
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#6aa86a", flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.label}</span>
                  <span style={{ color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {b.size.join("×")} {b.description}</span>
                </button>
              );
            })}
          </div>
        );
        })}
        {glassEntries.length > 0 && (
          <div key="__glass" style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5 }}>Glass & breakables ({glassEntries.length})</div>
            {glassEntries.map((g) => {
              const ref = glassRef(g.id);
              const armed = placeArmed === ref;
              return (
                <button
                  key={g.id}
                  className={armed ? "" : "secondary"}
                  style={{ display: "flex", gap: 6, alignItems: "center", width: "100%", textAlign: "left", fontSize: 12, marginBottom: 2 }}
                  title={armed ? `placing ${g.label} — click to disarm` : `place ${ref} (${g.size.join("×")}) · ${g.classname}${g.breakable ? ` health ${g.health}` : ""}`}
                  onClick={() => (armed ? donePlacing() : armPlacement(ref))}
                >
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: g.breakable ? "#f87171" : "#7dd3fc", flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{g.label}</span>
                  <span style={{ color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {g.size.join("×")} {g.description}</span>
                </button>
              );
            })}
          </div>
        )}
        {kitEntries.length > 0 && (
          <div key="__kits" style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5 }}>Objective kits ({kitEntries.length})</div>
            {kitEntries.map((k) => {
              const ref = kitRef(k.id);
              const armed = placeArmed === ref;
              return (
                <button
                  key={k.id}
                  className={armed ? "" : "secondary"}
                  style={{ display: "flex", gap: 6, alignItems: "center", width: "100%", textAlign: "left", fontSize: 12, marginBottom: 2 }}
                  title={armed ? `placing ${k.label} — click to disarm` : `place ${ref}`}
                  onClick={() => (armed ? donePlacing() : armPlacement(ref))}
                >
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: "#a78bfa", flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{k.label}</span>
                  <span style={{ color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {k.description}</span>
                </button>
              );
            })}
          </div>
        )}
        {groups.map(([cat, list]) => (
          <div key={cat} style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5 }}>{cat} ({list.length})</div>
            {list.map((e) => {
              const armed = placeArmed === e.classname;
              return (
                <button
                  key={e.classname}
                  className={armed ? "" : "secondary"}
                  style={{ display: "flex", gap: 6, alignItems: "center", width: "100%", textAlign: "left", fontSize: 12, marginBottom: 2 }}
                  title={armed ? `placing ${e.classname} — click to disarm` : `place ${e.classname}`}
                  onClick={() => (armed ? donePlacing() : armPlacement(e.classname))}
                >
                  <span style={{ width: 10, height: 10, borderRadius: 2, background: dot(e.classname), flexShrink: 0 }} />
                  <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.classname}</span>
                  {e.hint && <span style={{ color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>· {e.hint}</span>}
                </button>
              );
            })}
          </div>
        ))}
        {entries.length === 0 && <div style={{ fontSize: 12, color: "#9aa" }}>No matches — try a category like “spawn” or “npc”.</div>}
      </div>
    </div>
  );
}
