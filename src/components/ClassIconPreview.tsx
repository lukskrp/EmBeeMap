import { useEffect, useMemo, useState } from "react";
import type { FaEntry } from "../lib/gameData/format";
import { getScalarValue } from "../lib/gameData/format";
import type { GameFile } from "../lib/gameData/gameFile";
import type { GameAssetIndex, GameAssetRef } from "../lib/gameData/gameAssetIndex";
import {
  findClassIcon, loadPreviewAssetBytes, mimeTypeForPath,
} from "../lib/gameData/iconPreview";
import { decodeTga, decodedToDataUrl } from "../lib/tga";

interface Props {
  file: GameFile;
  entry: FaEntry;
  assetIndex: GameAssetIndex | null;
  assetRoot: string;
}

type State =
  | { status: "idle"; message: string }
  | { status: "loading"; message: string }
  | { status: "ok"; src: string; ref: GameAssetRef }
  | { status: "error"; message: string };

/** Resolves and displays a .mbch `uishader` class icon from scanned assets. */
export default function ClassIconPreview({ file, entry, assetIndex, assetRoot }: Props) {
  const iconRef = getScalarValue(file, entry, "uishader")
    ?? getScalarValue(file, entry, "uishader_1")
    ?? getScalarValue(file, entry, "class_shader");
  const icon = useMemo(() => findClassIcon(assetIndex, iconRef), [assetIndex, iconRef]);
  const [state, setState] = useState<State>({ status: "idle", message: "No icon reference." });

  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;
    if (!iconRef || !iconRef.trim()) {
      setState({ status: "idle", message: "No uishader reference in this class." });
      return;
    }
    if (!assetIndex) {
      setState({ status: "idle", message: "Scan a game profile or PK3 to index icon assets." });
      return;
    }
    if (!icon) {
      setState({ status: "idle", message: `uishader "${iconRef}" is not indexed in scanned assets.` });
      return;
    }
    setState({ status: "loading", message: `loading ${icon.path}…` });
    void (async () => {
      try {
        const bytes = await loadPreviewAssetBytes(icon, assetRoot);
        if (cancelled) return;
        let src: string;
        if (icon.path.toLowerCase().endsWith(".tga")) {
          src = decodedToDataUrl(decodeTga(bytes));
        } else {
          objectUrl = URL.createObjectURL(new Blob([bytes as unknown as BlobPart], {
            type: mimeTypeForPath(icon.path),
          }));
          src = objectUrl;
        }
        if (!cancelled) setState({ status: "ok", src, ref: icon });
      } catch (e) {
        if (!cancelled) setState({ status: "error", message: e instanceof Error ? e.message : String(e) });
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [iconRef, icon?.path, icon?.source, assetIndex, assetRoot]);

  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 3 }}>Class icon</div>
      <div style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
        <div style={{
          width: 76, height: 76, flexShrink: 0, borderRadius: 6,
          border: "1px solid #2a2f37", background: "#0d1117",
          display: "flex", alignItems: "center", justifyContent: "center",
          overflow: "hidden", fontSize: 10, color: "#6b7280",
        }}>
          {state.status === "ok"
            ? <img src={state.src} alt="Class icon preview" style={{ width: "100%", height: "100%", objectFit: "contain", imageRendering: "auto" }} />
            : state.status === "loading" ? "loading…" : "no icon"}
        </div>
        <div style={{ fontSize: 11, color: "#9aa", minWidth: 0, wordBreak: "break-word" }}>
          <div>uishader: <code>{iconRef ?? "(unset)"}</code></div>
          {state.status === "ok" && <div style={{ color: "#4ade80" }}>resolved: <code>{state.ref.path}</code></div>}
          {state.status !== "ok" && <div style={{ color: state.status === "error" ? "#f87171" : "#9aa" }}>{state.message}</div>}
          {icon?.source && <div style={{ color: "#6b7280" }}>source: {icon.source}</div>}
        </div>
      </div>
    </div>
  );
}
