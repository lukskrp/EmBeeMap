// C1 reference images: dockable panel for floating pictures to trace
// against. Drop image files — Tauri copies them into <projectDir>/reference/
// (durable), web keeps them for the session. Opacity slider + always-on-top
// toggle drive the floating viewer; the list persists in the project file.
import { useEffect, useState } from "react";
import { useProject } from "../store";
import {
  addWebReferenceFiles,
  dropWebReferenceFile,
  getReferenceUrl,
  ingestDroppedReference,
  releaseReferenceUrl,
  scanProjectReferenceDir,
  REFERENCE_SUBDIR,
} from "../lib/reference";
import { isTauri } from "../lib/assets";

export default function ReferencePanel({ projectDir }: { projectDir: string }) {
  const referenceNames = useProject((s) => s.referenceNames);
  const setReferenceNames = useProject((s) => s.setReferenceNames);
  const activeReference = useProject((s) => s.activeReference);
  const setActiveReference = useProject((s) => s.setActiveReference);
  const opacity = useProject((s) => s.referenceOpacity);
  const setOpacity = useProject((s) => s.setReferenceOpacity);
  const onTop = useProject((s) => s.referenceOnTop);
  const setOnTop = useProject((s) => s.setReferenceOnTop);
  const overlay = useProject((s) => s.referenceOverlay);
  const setOverlay = useProject((s) => s.setReferenceOverlay);
  const layout = useProject((s) => s.referenceLayout);
  const setLayout = useProject((s) => s.setReferenceLayout);
  const bookmarks = useProject((s) => s.mapDoc.cameraBookmarks ?? []);
  const saveBookmark = useProject((s) => s.saveCameraBookmark);
  const deleteBookmark = useProject((s) => s.deleteCameraBookmark);
  const gotoBookmark = useProject((s) => s.gotoCameraBookmark);
  const showToast = useProject((s) => s.showToast);
  const [dragging, setDragging] = useState(false);
  const [bookmarkName, setBookmarkName] = useState("");
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string[]>([]);

  // Tauri: re-list the reference folder every time the tab opens, so files
  // added outside the app (or by an agent) show up — mirrors audio scan.
  useEffect(() => {
    if (!isTauri()) return;
    let live = true;
    scanProjectReferenceDir(projectDir)
      .then((found) => {
        if (!live || !found.length) return;
        const cur = useProject.getState().referenceNames;
        const merged = [...cur];
        for (const n of found) if (!merged.includes(n)) merged.push(n);
        if (merged.length !== cur.length) useProject.getState().setReferenceNames(merged);
      })
      .catch(() => { /* empty/missing folder — the drop hint covers it */ });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectDir]);

  // Thumbnails for the listed names; unreadable ones get a missing note.
  useEffect(() => {
    let live = true;
    const gone: string[] = [];
    Promise.all(referenceNames.map(async (n) => {
      const url = await getReferenceUrl(n, projectDir);
      if (!url) gone.push(n);
      return [n, url] as const;
    })).then((pairs) => {
      if (!live) return;
      const next: Record<string, string> = {};
      for (const [n, url] of pairs) if (url) next[n] = url;
      setUrls(next);
      setMissing(gone);
    });
    return () => { live = false; };
  }, [referenceNames, projectDir]);

  const ingest = async (files: File[]) => {
    if (!files.length) return;
    try {
      const res = isTauri()
        ? await ingestDroppedReference(projectDir, files)
        : await addWebReferenceFiles(files);
      if (res.skipped.length) {
        showToast(`skipped (images only — png/jpg/gif/webp/bmp): ${res.skipped.join(", ")}`);
      }
      if (res.names.length) {
        const cur = useProject.getState().referenceNames;
        const merged = [...cur];
        for (const n of res.names) if (!merged.includes(n)) merged.push(n);
        setReferenceNames(merged);
        setActiveReference(res.names[0]); // latest drop shows in the viewer
      } else if (!res.skipped.length) {
        showToast("nothing ingestible in that drop");
      }
    } catch (e) {
      showToast(`drop failed: ${String(e)}`);
    }
  };

  const remove = (name: string) => {
    releaseReferenceUrl(name);
    if (!isTauri()) dropWebReferenceFile(name);
    const next = useProject.getState().referenceNames.filter((n) => n !== name);
    setReferenceNames(next);
    if (useProject.getState().activeReference === name) {
      setActiveReference(next.length ? next[next.length - 1] : null);
    }
    // Tauri disk file stays in reference/ (durable, re-scanned on open).
  };

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => { e.preventDefault(); setDragging(false); void ingest([...(e.dataTransfer?.files ?? [])]); }}
    >
      <div style={{ fontSize: 12, color: "#9aa", marginBottom: 8 }}>
        Trace against a picture: drop a reference image to float it over the viewport.
        C2 will pin it to camera bookmarks; C3 will score the match.
      </div>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 6 }}>
        drop .png/.jpg/.gif/.webp/.bmp here — {isTauri() ? `copied into ${REFERENCE_SUBDIR}\\ (durable)` : "kept for the session (web)"}
      </div>
      <div style={{ border: dragging ? "1px dashed #3b82f6" : "1px solid transparent", borderRadius: 6, padding: dragging ? 8 : 0, marginBottom: 8 }}>
        {referenceNames.length === 0 && (
          <div style={{ fontSize: 12, color: "#9aa" }}>No reference images yet — drop one above.</div>
        )}
        {referenceNames.map((n) => (
          <div key={n} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 6 }}>
            {urls[n]
              ? <img src={urls[n]} alt="" style={{ width: 56, height: 42, objectFit: "cover", borderRadius: 4, border: activeReference === n ? "2px solid #3b82f6" : "1px solid #2a2f37" }} />
              : <div style={{ width: 56, height: 42, borderRadius: 4, border: "1px dashed #555", fontSize: 10, color: "#9aa", display: "flex", alignItems: "center", justifyContent: "center", textAlign: "center" }}>missing</div>}
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={n}>{n}</div>
              {missing.includes(n) && (
                <div style={{ fontSize: 11, color: "#c98" }}>
                  {isTauri() ? "not on disk (removed outside?)" : "session-only — re-drop it"}
                </div>
              )}
            </div>
            <button className={activeReference === n ? "" : "secondary"} style={{ fontSize: 11 }} title={activeReference === n ? "shown in the floating viewer" : "show in the floating viewer"} onClick={() => setActiveReference(n)}>
              {activeReference === n ? "shown" : "show"}
            </button>
            <button className="secondary" style={{ fontSize: 11 }} title={`remove ${n} from the list`} onClick={() => remove(n)}>×</button>
          </div>
        ))}
      </div>
      {referenceNames.length > 0 && (
        <>
          <label style={{ display: "block", marginBottom: 6 }}>Viewer opacity {Math.round(opacity * 100)}%
            <input
              type="range" min={15} max={100} value={Math.round(opacity * 100)}
              aria-label="reference opacity"
              onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              style={{ width: "100%" }}
            />
          </label>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
            <input type="checkbox" checked={onTop} onChange={(e) => setOnTop(e.target.checked)} />
            Always on top (floats above dialogs too)
          </label>
        </>
      )}
      <fieldset style={{ marginTop: 10, marginBottom: 8 }}>
        <legend>Layout (C4: split view)</legend>
        {(["float", "overlay", "side"] as const).map((m) => (
          <label key={m} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, marginBottom: 2 }}>
            <input type="radio" name="reference-layout" checked={layout === m} onChange={() => setLayout(m)} />
            {m === "float" ? "Floating viewer (drag anywhere)" : m === "overlay" ? "Pin to viewport (trace over the 3D view)" : "Side-by-side (reference + heatmap + score)"}
          </label>
        ))}
      </fieldset>
      <fieldset style={{ marginTop: 10, marginBottom: 8 }}>
        <legend>Viewport overlay (C2)</legend>
        {layout !== "overlay" && (
          <div style={{ fontSize: 12, color: "#9aa" }}>Pick “Pin to viewport” above to trace over the 3D view.</div>
        )}
        {layout === "overlay" && (
          <>
            <label style={{ display: "block", marginBottom: 6, fontSize: 12 }}>Scale {overlay?.scale ?? 100}%
              <input
                type="range" min={25} max={200} value={overlay?.scale ?? 100}
                aria-label="overlay scale"
                onChange={(e) => setOverlay({ dx: overlay?.dx ?? 0, dy: overlay?.dy ?? 0, scale: Number(e.target.value) })}
                style={{ width: "100%" }}
              />
            </label>
            <div style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              <label>X <input type="number" step={8} value={overlay?.dx ?? 0} aria-label="overlay offset X" onChange={(e) => setOverlay({ scale: overlay?.scale ?? 100, dy: overlay?.dy ?? 0, dx: Math.round(Number(e.target.value) || 0) })} style={{ width: 64 }} /></label>
              <label>Y <input type="number" step={8} value={overlay?.dy ?? 0} aria-label="overlay offset Y" onChange={(e) => setOverlay({ scale: overlay?.scale ?? 100, dx: overlay?.dx ?? 0, dy: Math.round(Number(e.target.value) || 0) })} style={{ width: 64 }} /></label>
              <button className="secondary" style={{ fontSize: 11 }} title="recenter at 100%" onClick={() => setOverlay({ scale: 100, dx: 0, dy: 0 })}>reset</button>
            </div>
            <div style={{ fontSize: 11, color: "#9aa", marginTop: 4 }}>
              {activeReference ? "Overlay tracks the shown image — clicks pass through to the canvas." : "Show an image above to overlay it."}
            </div>
          </>
        )}
      </fieldset>
      <fieldset style={{ marginTop: 10, marginBottom: 8 }}>
        <legend>Camera bookmarks (B / Shift+B)</legend>
        <div style={{ display: "flex", gap: 4, marginBottom: 6 }}>
          <input
            value={bookmarkName} onChange={(e) => setBookmarkName(e.target.value)}
            placeholder="View name (empty = auto)"
            aria-label="bookmark name" style={{ flex: 1, fontSize: 12 }}
          />
          <button style={{ fontSize: 11 }} title="save the current camera (B)" onClick={() => { saveBookmark(bookmarkName || undefined); setBookmarkName(""); }}>save</button>
        </div>
        {bookmarks.length === 0 && (
          <div style={{ fontSize: 12, color: "#9aa" }}>No bookmarks — frame a view, press B. Stored in MapDoc; sketch + playtest reuse them.</div>
        )}
        {bookmarks.map((b) => (
          <div key={b.name} style={{ display: "flex", gap: 6, alignItems: "center", marginBottom: 4 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 12, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={b.name}>{b.name}</div>
              <div style={{ fontSize: 10, color: "#9aa" }}>pos {b.pos.map((v) => Math.round(v)).join(", ")} → tgt {b.target.map((v) => Math.round(v)).join(", ")}</div>
            </div>
            <button className="secondary" style={{ fontSize: 11 }} title={`fly to ${b.name}`} onClick={() => gotoBookmark(b.name)}>go</button>
            <button className="secondary" style={{ fontSize: 11 }} title={`delete ${b.name}`} onClick={() => deleteBookmark(b.name)}>×</button>
          </div>
        ))}
      </fieldset>
      <div style={{ fontSize: 11, color: "#9aa", marginTop: 8 }}>
        Editor-only: reference images never touch the .map, .pk3, or validation.
      </div>
    </div>
  );
}
