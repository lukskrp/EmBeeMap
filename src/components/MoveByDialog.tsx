// Move-selection-by-numbers dialog (hotkey N, command palette): exact dx/dy/dz
// offsets for the current selection (entities + world brushes), committed in
// one undoable step via the same moveSelected path as the gizmo.
import { useEffect, useState } from "react";
import { useProject } from "../store";

export default function MoveByDialog() {
  const moveDialogOpen = useProject((s) => s.moveDialogOpen);
  const setMoveDialogOpen = useProject((s) => s.setMoveDialogOpen);
  const [dx, setDx] = useState("0");
  const [dy, setDy] = useState("0");
  const [dz, setDz] = useState("0");
  const [snap, setSnap] = useState(true);
  const close = () => setMoveDialogOpen(false);

  useEffect(() => {
    if (moveDialogOpen) {
      setDx("0");
      setDy("0");
      setDz("0");
    }
  }, [moveDialogOpen]);

  if (!moveDialogOpen) return null;

  const apply = () => {
    const nx = Number(dx), ny = Number(dy), nz = Number(dz);
    if (![nx, ny, nz].every(Number.isFinite)) return;
    const q = (v: number) => (snap ? Math.round(v / 8) * 8 : v);
    if (!q(nx) && !q(ny) && !q(nz)) { close(); return; }
    const st = useProject.getState();
    st.moveSelected([q(nx), q(ny), q(nz)]);
    st.showToast(`moved selection by [${q(nx)}, ${q(ny)}, ${q(nz)}]${snap ? " (snapped)" : ""}`);
    close();
  };

  return (
    <div
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60 }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}
    >
      <div style={{ width: 320, background: "#1e2228", border: "1px solid #3b82f6", borderRadius: 10, padding: 14 }}>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>Move selection by</div>
        <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
          {(["dx", "dy", "dz"] as const).map((k) => (
            <label key={k} style={{ flex: 1, fontSize: 12 }}>{k}
              <input
                autoFocus={k === "dx"}
                value={k === "dx" ? dx : k === "dy" ? dy : dz}
                onChange={(e) => (k === "dx" ? setDx : k === "dy" ? setDy : setDz)(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") apply();
                  else if (e.key === "Escape") { e.stopPropagation(); close(); }
                }}
                inputMode="decimal"
                style={{ width: "100%" }}
              />
            </label>
          ))}
        </div>
        <label style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 6, fontSize: 12, marginBottom: 10 }}>
          <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> snap to grid (8u)
        </label>
        <div style={{ display: "flex", gap: 6, justifyContent: "flex-end" }}>
          <button className="secondary" style={{ fontSize: 12 }} onClick={close}>Cancel (Esc)</button>
          <button style={{ fontSize: 12 }} onClick={apply}>Move (Enter)</button>
        </div>
      </div>
    </div>
  );
}
