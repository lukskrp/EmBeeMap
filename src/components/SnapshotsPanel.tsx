// Named project snapshots: full-project sidecar files in the project dir
// (`snapshots/<name>.embeemap.json`), restorable byte-exact. Tauri persists to
// disk; the web preview keeps them for the session. Restoring loads like an
// opened file (undo history resets).
import { useEffect, useState } from "react";
import { useProject } from "../store";

export default function SnapshotsPanel({ projectDir }: { projectDir: string }) {
  const snapshots = useProject((s) => s.snapshots);
  const refreshSnapshots = useProject((s) => s.refreshSnapshots);
  const saveSnapshot = useProject((s) => s.saveSnapshot);
  const restoreSnapshot = useProject((s) => s.restoreSnapshot);
  const deleteSnapshot = useProject((s) => s.deleteSnapshot);
  const savePlaytestCopy = useProject((s) => s.savePlaytestCopy);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void refreshSnapshots(projectDir);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectDir]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
      await refreshSnapshots(projectDir);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div style={{ fontSize: 12, color: "#9aa", marginBottom: 6 }}>
        Full-project checkpoints in <code>{projectDir}\snapshots</code> — restore is byte-exact (undo history resets).
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 8 }}>
        <input
          placeholder="snapshot name…"
          value={name}
          onChange={(e) => setName(e.target.value.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 48))}
          style={{ flex: 1, fontSize: 12 }}
          title="letters, digits, _ - (max 48)"
        />
        <button
          disabled={busy}
          title="Save the current project as a named snapshot"
          onClick={() => run(async () => { const n = await saveSnapshot(projectDir, name.trim() || undefined); if (n) setName(""); })}
        >
          Save
        </button>
      </div>
      {snapshots.length === 0 && <div style={{ fontSize: 12, color: "#9aa" }}>No snapshots yet — save one before a risky pass.</div>}
      <div style={{ display: "flex", gap: 4, marginTop: 8 }}>
        <button
          className="secondary" disabled={busy} style={{ fontSize: 11 }}
          title="E4 playtest copy: cordon-clip the current selection (or the whole map) into a playtest-<map> snapshot — instant play, no compile"
          onClick={() => run(() => savePlaytestCopy(projectDir))}
        >
          Playtest copy
        </button>
      </div>
      {snapshots.map((s) => (
        <div key={s.name} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, marginBottom: 4 }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }} title={`${s.name} · saved ${s.savedAt} · ${(s.bytes / 1024).toFixed(0)} KB`}>
            <b>{s.name}</b> <span style={{ color: "#9aa" }}>{new Date(s.savedAt).toLocaleString()} · {(s.bytes / 1024).toFixed(0)} KB</span>
          </span>
          <button className="secondary" style={{ fontSize: 11 }} disabled={busy} title={`Replace the current project with snapshot "${s.name}"`} onClick={() => run(() => restoreSnapshot(projectDir, s.name))}>
            restore
          </button>
          <button className="secondary" style={{ fontSize: 11 }} disabled={busy} title={`Delete snapshot "${s.name}"`} onClick={() => run(() => deleteSnapshot(projectDir, s.name))}>
            del
          </button>
        </div>
      ))}
    </div>
  );
}
