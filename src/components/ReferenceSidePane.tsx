// C4 side-by-side pane: the active reference next to the 3D view, plus a
// difference heatmap and the C3 score against a live viewport capture.
// Capture is on demand (Refresh, and whenever the image or heat toggle
// changes) — edits never trigger a capture by themselves.
import { useEffect, useRef, useState } from "react";
import { useProject } from "../store";
import { getReferenceUrl } from "../lib/reference";
import { diffHeatmap, scoreOverlay, SCORE_GRID, type OverlayScore } from "../lib/overlayScore";
import { scorePlaytestRun, type PlaytestRunScore } from "../lib/playtest";

const GRID = SCORE_GRID;

function grayOf(data: Uint8ClampedArray): Uint8Array {
  const out = new Uint8Array(data.length / 4);
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.round(0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!);
  }
  return out;
}

function gridPixels(source: CanvasImageSource, w: number, h: number): Uint8Array | null {
  try {
    const c = document.createElement("canvas");
    c.width = GRID;
    c.height = GRID;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, w, h, 0, 0, GRID, GRID);
    return grayOf(ctx.getImageData(0, 0, GRID, GRID).data);
  } catch {
    return null;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode"));
    img.src = url;
  });
}

export default function ReferenceSidePane({ projectDir }: { projectDir: string }) {
  const active = useProject((s) => s.activeReference);
  const opacity = useProject((s) => s.referenceOpacity);
  const setLayout = useProject((s) => s.setReferenceLayout);
  const playtestShots = useProject((s) => s.playtestShots);
  const jumpCamera = useProject((s) => s.jumpCamera);
  const [heat, setHeat] = useState(true);
  const [score, setScore] = useState<OverlayScore | null>(null);
  const [runScore, setRunScore] = useState<PlaytestRunScore | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [refreshSeq, setRefreshSeq] = useState(0);
  const [url, setUrl] = useState<string | null>(null);
  const heatRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) { setUrl(null); setScore(null); setNote(null); return; }
    let live = true;
    setNote(null);
    void getReferenceUrl(active, projectDir).then((u) => {
      if (!live) return;
      if (u) setUrl(u);
      else { setUrl(null); setScore(null); setNote("couldn't load the reference image"); }
    });
    return () => { live = false; };
  }, [active, projectDir]);

  useEffect(() => {
    if (!active || !url) return;
    let live = true;
    (async () => {
      try {
        const canvas = document.querySelector('[data-testid="viewport"] canvas') as HTMLCanvasElement | null;
        if (!canvas || !canvas.width || !canvas.height) {
          if (live) { setScore(null); setNote("no viewport pixels yet — orbit the map, then refresh"); }
          return;
        }
        const shot = gridPixels(canvas, canvas.width, canvas.height);
        if (!shot) {
          if (live) { setScore(null); setNote("capture failed (browser blocked the readback)"); }
          return;
        }
        const img = await loadImage(url);
        if (!live) return;
        const ref = gridPixels(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
        if (!ref) {
          if (live) { setScore(null); setNote("couldn't read the reference pixels"); }
          return;
        }
        const s = scoreOverlay(shot, GRID, GRID, ref, GRID, GRID);
        if (!live) return;
        setScore(s);
        setNote(null);
        if (heat && heatRef.current) {
          const { cells, max } = diffHeatmap(shot, GRID, GRID, ref, GRID, GRID);
          const hc = heatRef.current;
          hc.width = GRID;
          hc.height = GRID;
          const hctx = hc.getContext("2d");
          if (hctx) {
            const img2 = hctx.createImageData(GRID, GRID);
            for (let i = 0; i < GRID * GRID; i++) {
              const v = max > 0 ? cells[i]! / max : 0;
              // blue (match) → red (mismatch)
              img2.data[i * 4] = Math.round(255 * v);
              img2.data[i * 4 + 1] = Math.round(60 * (1 - v));
              img2.data[i * 4 + 2] = Math.round(255 * (1 - v));
              img2.data[i * 4 + 3] = 255;
            }
            hctx.putImageData(img2, 0, 0);
          }
        }
      } catch {
        if (live) { setScore(null); setNote("capture failed — refresh to retry"); }
      }
    })();
    return () => { live = false; };
  }, [url, active, heat, refreshSeq]);

  return (
    <div data-testid="reference-side" style={{ height: "100%", overflowY: "auto", padding: 12 }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 8 }}>
        <span style={{ flex: 1, fontSize: 12, color: "#9aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={active ?? ""}>
          {active ?? "No reference shown"}
        </span>
        <button className="secondary" style={{ fontSize: 11 }} title="back to the floating viewer" onClick={() => setLayout("float")}>float</button>
      </div>
      {!active && (
        <div style={{ fontSize: 12, color: "#9aa" }}>Show an image from the reference tab to compare it against the 3D view.</div>
      )}
      {active && url && (
        <img src={url} alt="" draggable={false} style={{ display: "block", width: "100%", maxHeight: 320, objectFit: "contain", background: "#000", borderRadius: 6, opacity, marginBottom: 8 }} />
      )}
      {active && (
        <>
          <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6, flexWrap: "wrap" }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              <input type="checkbox" checked={heat} onChange={(e) => setHeat(e.target.checked)} />
              Heatmap
            </label>
            <button className="secondary" style={{ fontSize: 11 }} title="re-capture the viewport and re-score" onClick={() => setRefreshSeq((n) => n + 1)}>refresh</button>
            {score && (
              <span style={{ fontSize: 12 }} title={`edge ${score.edge} · iou ${score.iou} · grid ${score.size}×${score.size}`}>
                Score <b>{score.score}</b>
              </span>
            )}
          </div>
          <div style={{ fontSize: 11, color: "#9aa", marginBottom: 6 }}>
            Frame a bookmark (B saves, Shift+B cycles), pin the match, edit geometry — the score should move.
          </div>
          {note && <div style={{ fontSize: 12, color: "#c98", marginBottom: 6 }}>{note}</div>}
          {heat && score && (
            <canvas
              ref={heatRef} data-testid="reference-heatmap"
              style={{ width: "100%", borderRadius: 6, imageRendering: "pixelated", background: "#000" }}
              title="blue = aligned edges, red = mismatch"
            />
          )}
          {playtestShots.length > 0 && (
            <div style={{ marginTop: 8, borderTop: "1px solid #2a2f37", paddingTop: 8 }}>
              <div style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
                <span style={{ fontSize: 12, flex: 1 }}>Recorded shots: {playtestShots.length}</span>
                <button
                  className="secondary" style={{ fontSize: 11 }}
                  title="Score every recorded shot against the shown reference (C3 math)"
                  disabled={!url}
                  onClick={() => {
                    if (!url) return;
                    void loadImage(url).then((img) => {
                      const ref = gridPixels(img, img.naturalWidth || img.width, img.naturalHeight || img.height);
                      if (!ref) return;
                      setRunScore(scorePlaytestRun(
                        playtestShots.map((s) => ({ name: s.name, gray: s.grid, w: SCORE_GRID, h: SCORE_GRID })),
                        { gray: ref, w: SCORE_GRID, h: SCORE_GRID }
                      ));
                    });
                  }}
                >
                  Score run
                </button>
              </div>
              {!url && <div style={{ fontSize: 11, color: "#9aa" }}>Show an image above to score against it.</div>}
              {runScore && (
                <>
                  <div style={{ fontSize: 12, marginBottom: 4 }}>
                    Mean <b>{runScore.mean}</b>
                    {runScore.best && <span> · best {runScore.best.name} ({runScore.best.score})</span>}
                    {runScore.worst && <span> · worst {runScore.worst.name} ({runScore.worst.score})</span>}
                  </div>
                  <div style={{ maxHeight: 160, overflowY: "auto" }}>
                    {playtestShots.map((s, i) => (
                      <div key={s.name} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 11, marginBottom: 2 }}>
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={`pos ${s.pos.map((v) => Math.round(v)).join(", ")}`}>{s.name}</span>
                        <b>{runScore.scores[i]}</b>
                        <button className="secondary" style={{ fontSize: 10 }} title="fly the camera to this shot's pose" onClick={() => jumpCamera([...s.pos], [...s.target])}>go</button>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
