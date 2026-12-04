// ICARUS-lite script library: task-list blueprints wired to usescript/spawnscript/deathscript.
// v1 does NOT compile .ibi (needs Raven's IBIze) — it packs a blueprint (.eib) + a BehavEd
// recreation guide (.txt) per script, and validates that every script reference resolves.
import { useState } from "react";
import { useProject } from "../store";
import { ICARUS_COMMAND_PRESETS, createAction } from "../types/icarus";
import { exportBlueprint, exportGuide } from "../lib/icarus";

export default function ScriptPanel() {
  const mapDoc = useProject((s) => s.mapDoc);
  const scripts = useProject((s) => s.icarusScripts);
  const addScript = useProject((s) => s.addScript);
  const updateScript = useProject((s) => s.updateScript);
  const deleteScript = useProject((s) => s.deleteScript);
  const [active, setActive] = useState<string | null>(scripts[0]?.name ?? null);
  const [newName, setNewName] = useState("");

  const targetnames = [...new Set(mapDoc.entities.map((e) => e.fields["targetname"]).filter(Boolean))].sort();
  const sel = scripts.find((s) => s.name === active);

  return (
    <div>
      <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginBottom: 8 }}>
        {scripts.map((s) => (
          <button key={s.name} className={s.name === active ? "" : "secondary"} onClick={() => setActive(s.name)}>{s.name}</button>
        ))}
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 12 }}>
        <input placeholder="New script name (usescript value)" value={newName} onChange={(e) => setNewName(e.target.value.replace(/[^A-Za-z0-9_/.-]/g, ""))} style={{ flex: 1 }} />
        <button onClick={() => { if (newName) { addScript(newName); setActive(newName); setNewName(""); } }}>Add</button>
      </div>
      {!sel ? (
        <div style={{ fontSize: 12, color: "#9aa" }}>No scripts yet. Name one the way mappers will reference it, e.g. <code>tutorial/FirstScript</code>.</div>
      ) : (
        <div>
          <label>Description <input value={sel.description} onChange={(e) => updateScript(sel.name, { description: e.target.value })} /></label>
          <h4>Actions ({sel.actions.length})</h4>
          {sel.actions.map((a, i) => (
            <div key={a.id} style={{ border: "1px solid #333", borderRadius: 6, padding: 8, marginBottom: 6 }}>
              <div style={{ fontSize: 12, color: "#9aa" }}>#{i + 1}</div>
              <label>command
                <span style={{ display: "flex", gap: 4 }}>
                  <select value={ICARUS_COMMAND_PRESETS.some((p) => p.command === a.command) ? a.command : "__custom"} onChange={(e) => {
                    const v = e.target.value;
                    updateScript(sel.name, { actions: sel.actions.map((x) => x.id === a.id ? { ...x, command: v === "__custom" ? "" : v } : x) });
                  }}>
                    {ICARUS_COMMAND_PRESETS.map((p) => <option key={p.command} value={p.command}>{p.command} — {p.hint}</option>)}
                    <option value="__custom">custom…</option>
                  </select>
                  <input value={a.command} placeholder="command" onChange={(e) => updateScript(sel.name, { actions: sel.actions.map((x) => x.id === a.id ? { ...x, command: e.target.value } : x) })} />
                </span>
              </label>
              <label>target (script_targetname / targetname)
                <span style={{ display: "flex", gap: 4 }}>
                  <input value={a.target} list="embee-targets" placeholder="(self)" onChange={(e) => updateScript(sel.name, { actions: sel.actions.map((x) => x.id === a.id ? { ...x, target: e.target.value } : x) })} />
                </span>
              </label>
              <label>value <input value={a.value} placeholder='e.g. SET_PLAYER_USABLE false' onChange={(e) => updateScript(sel.name, { actions: sel.actions.map((x) => x.id === a.id ? { ...x, value: e.target.value } : x) })} /></label>
              <button className="secondary" onClick={() => updateScript(sel.name, { actions: sel.actions.filter((x) => x.id !== a.id) })}>remove</button>
            </div>
          ))}
          <datalist id="embee-targets">{targetnames.map((t) => <option key={t} value={t} />)}</datalist>
          <button onClick={() => updateScript(sel.name, { actions: [...sel.actions, createAction()] })}>Add action</button>{" "}
          <button className="secondary" onClick={() => { deleteScript(sel.name); setActive(null); }}>Delete script</button>
          <h4>Packed outputs</h4>
          <div style={{ fontSize: 12, color: "#9aa" }}>Packed as <code>scripts/{sel.name}.eib</code> (blueprint) + <code>scripts/{sel.name}.txt</code> (BehavEd guide). Compile the .txt in BehavEd/IBIze and attach the resulting <code>.ibi</code> as a Pack extra.</div>
          <details><summary style={{ fontSize: 12 }}>blueprint preview</summary><pre style={{ background: "#0b0e13", padding: 8, maxHeight: 200, overflow: "auto" }}>{exportBlueprint(sel)}</pre></details>
          <details><summary style={{ fontSize: 12 }}>BehavEd guide preview</summary><pre style={{ background: "#0b0e13", padding: 8, maxHeight: 200, overflow: "auto" }}>{exportGuide(sel)}</pre></details>
        </div>
      )}
    </div>
  );
}
