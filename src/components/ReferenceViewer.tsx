// C1 floating reference viewer (+ C2 viewport overlay): the active reference
// image floats over the app at panel opacity. Drag the header to move
// (position persists); always-on-top pins it above dialogs, otherwise it sits
// below them. C2 overlay mode pins the image to the viewport canvas with
// scale + offset nudge — clicks pass straight through to the 3D view.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useProject } from "../store";
import { getReferenceUrl } from "../lib/reference";

const DEFAULT_RIGHT = 412; // clear of the 400px aside rail
const DEFAULT_TOP = 108; // clear of the header action strip

export default function ReferenceViewer({ projectDir }: { projectDir: string }) {
  const active = useProject((s) => s.activeReference);
  const opacity = useProject((s) => s.referenceOpacity);
  const onTop = useProject((s) => s.referenceOnTop);
  const layout = useProject((s) => s.referenceLayout);
  const overlay = useProject((s) => s.referenceOverlay);
  const setLayout = useProject((s) => s.setReferenceLayout);
  const xy = useProject((s) => s.referenceViewerXY);
  const setXY = useProject((s) => s.setReferenceViewerXY);
  const setActive = useProject((s) => s.setActiveReference);
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewportHost, setViewportHost] = useState<Element | null>(null);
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

  // C2 overlay host: the viewport root (position: relative).
  useEffect(() => {
    if (layout !== "overlay") return;
    setViewportHost(document.querySelector('[data-testid="viewport"]'));
  }, [layout]);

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
  // C4: the side pane owns the image; C2 overlay pins it to the canvas;
  // otherwise the C1 floating viewer.
  if (layout === "side") return null;
  // C2 overlay mode: pin to the viewport canvas (clicks pass through).
  if (layout === "overlay") {
    const ov = overlay ?? { scale: 100, dx: 0, dy: 0 };
    if (!viewportHost || (!url && !failed)) return null;
    return createPortal(
      <div
        data-testid="reference-overlay"
        style={{
          position: "absolute", inset: 0, overflow: "hidden",
          display: "flex", alignItems: "center", justifyContent: "center",
          pointerEvents: "none", zIndex: 5,
        }}
      >
        {failed ? (
          <div style={{ fontSize: 12, color: "#c98", background: "#1e2228", padding: 8, borderRadius: 6, pointerEvents: "auto" }}>
            couldn't load "{active}"
          </div>
        ) : url ? (
          <img
            src={url} alt="" draggable={false}
            style={{
              maxWidth: "100%", maxHeight: "100%", opacity,
              transform: `translate(${ov.dx}px, ${ov.dy}px) scale(${ov.scale / 100})`,
            }}
          />
        ) : null}
        <button
          className="secondary"
          style={{ position: "absolute", top: 8, left: 8, fontSize: 11, pointerEvents: "auto" }}
          title="unpin from the viewport (back to floating)"
          onClick={() => setLayout("float")}
        >
          unpin
        </button>
      </div>,
      viewportHost
    );
  }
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
