// C1 floating reference viewer: the active reference image floats over the
// viewport at panel opacity. Drag the header to move (position persists);
// always-on-top pins it above dialogs, otherwise it sits below them.
import { useEffect, useRef, useState } from "react";
import { useProject } from "../store";
import { getReferenceUrl } from "../lib/reference";

const DEFAULT_RIGHT = 412; // clear of the 400px aside rail
const DEFAULT_TOP = 108; // clear of the header action strip

export default function ReferenceViewer({ projectDir }: { projectDir: string }) {
  const active = useProject((s) => s.activeReference);
  const opacity = useProject((s) => s.referenceOpacity);
  const onTop = useProject((s) => s.referenceOnTop);
  const xy = useProject((s) => s.referenceViewerXY);
  const setXY = useProject((s) => s.setReferenceViewerXY);
  const setActive = useProject((s) => s.setActiveReference);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const dragFrom = useRef<{ x: number; y: number; lx: number; ty: number } | null>(null);

  useEffect(() => {
    if (!active) { setUrl(null); setFailed(false); return; }
    let live = true;
    setFailed(false);
    void getReferenceUrl(active, projectDir).then((u) => {
      if (!live) return;
      if (u) setUrl(u);
      else setFailed(true);
    });
    return () => { live = false; };
  }, [active, projectDir]);

  useEffect(() => {
    if (!dragFrom.current) return;
    const move = (e: PointerEvent) => {
      const d = dragFrom.current;
      if (!d) return;
      setXY([Math.max(0, Math.round(d.lx + e.clientX - d.x)), Math.max(0, Math.round(d.ty + e.clientY - d.y))]);
    };
    const up = () => { dragFrom.current = null; };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up, { once: true });
    return () => window.removeEventListener("pointermove", move);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!active) return null;
  const pos = xy
    ? { left: xy[0], top: xy[1] }
    : { right: DEFAULT_RIGHT, top: DEFAULT_TOP };
  return (
    <div
      data-testid="reference-viewer"
      style={{
        position: "fixed", ...pos, zIndex: onTop ? 70 : 20,
        background: "#1e2228", border: "1px solid #3a3f47", borderRadius: 8,
        boxShadow: "0 6px 24px rgba(0,0,0,.5)", maxWidth: 480,
      }}
    >
      <div
        style={{ display: "flex", gap: 6, alignItems: "center", padding: "4px 8px", cursor: "grab", userSelect: "none" }}
        title="drag to move"
        onPointerDown={(e) => {
          const el = (e.currentTarget.parentElement as HTMLElement | null)?.getBoundingClientRect();
          dragFrom.current = {
            x: e.clientX, y: e.clientY,
            lx: el ? Math.round(el.left) : e.clientX, ty: el ? Math.round(el.top) : e.clientY,
          };
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* noop */ }
        }}
      >
        <span style={{ flex: 1, fontSize: 11, color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={active}>{active}</span>
        <span style={{ fontSize: 11, color: "#9aa" }}>{Math.round(opacity * 100)}%</span>
        <button className="secondary" style={{ fontSize: 11, padding: "0 6px" }} title="hide the viewer (image stays in the list)" onClick={() => setActive(null)}>×</button>
      </div>
      {failed ? (
        <div style={{ padding: 12, fontSize: 12, color: "#c98" }}>
          couldn't load "{active}" — {typeof window !== "undefined" && "__TAURI_INTERNALS__" in window ? "removed from reference/?" : "session-only (re-drop it in the reference tab)."}
        </div>
      ) : url ? (
        <img src={url} alt="" draggable={false} style={{ display: "block", maxWidth: 480, maxHeight: 480, opacity, borderRadius: "0 0 8px 8px" }} />
      ) : (
        <div style={{ padding: 12, fontSize: 12, color: "#9aa" }}>loading…</div>
      )}
    </div>
  );
}
