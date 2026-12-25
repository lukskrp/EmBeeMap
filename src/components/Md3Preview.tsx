import { useEffect, useMemo, useState } from "react";
import type { FaEntry } from "../lib/gameData/format";
import { getScalarValue } from "../lib/gameData/format";
import type { GameFile } from "../lib/gameData/gameFile";
import type { GameAssetIndex, GameAssetRef } from "../lib/gameData/gameAssetIndex";
import {
  findMd3Model, loadPreviewAssetBytes,
} from "../lib/gameData/iconPreview";
import { parseMd3, projectMd3Model, type Md3Model } from "../lib/gameData/md3";

interface Props {
  file: GameFile;
  entry: FaEntry;
  assetIndex: GameAssetIndex | null;
  assetRoot: string;
}

/** First-frame MD3 preview (geometry + surface limits); GLM is intentionally not shown. */
export default function Md3Preview({ file, entry, assetIndex, assetRoot }: Props) {
  const classModel = getScalarValue(file, entry, "model") ?? getScalarValue(file, entry, "playerModel") ?? "";
  const [query, setQuery] = useState(classModel);
  const [yaw, setYaw] = useState(35);
  const [pitch, setPitch] = useState(20);
  const [model, setModel] = useState<Md3Model | null>(null);
  const [modelRef, setModelRef] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => { setQuery(classModel); }, [classModel]);
  const resolved = useMemo<GameAssetRef | null>(
    () => findMd3Model(assetIndex, query),
    [assetIndex, query],
  );

  const load = async () => {
    if (!resolved) { setError("No matching .md3 in scanned assets."); return; }
    setLoading(true);
    setError("");
    try {
      const bytes = await loadPreviewAssetBytes(resolved, assetRoot);
      const parsed = parseMd3(bytes);
      setModel(parsed);
      setModelRef(resolved.path);
    } catch (e) {
      setModel(null);
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  const projected = useMemo(
    () => model ? projectMd3Model(model, { yaw, pitch, width: 340, height: 210 }) : null,
    [model, yaw, pitch],
  );
  const statusColor = error ? "#f87171" : resolved ? "#4ade80" : "#9aa";

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 3 }}>MD3 first-frame preview</div>
      <div style={{ fontSize: 11, color: "#6b7280", marginBottom: 4 }}>
        class model: <code>{classModel || "(unset)"}</code>
      </div>
      <div style={{ display: "flex", gap: 4, marginBottom: 4 }}>
        <input
          aria-label="MD3 model reference"
          value={query}
          placeholder="models/players/.../model.md3"
          style={{ flex: 1, fontSize: 11, padding: "3px 5px" }}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button className="secondary" style={{ fontSize: 11 }} disabled={!resolved || loading} onClick={() => void load()}>
          {loading ? "Loading…" : "Load MD3"}
        </button>
      </div>
      <div style={{ fontSize: 11, color: statusColor, wordBreak: "break-word", marginBottom: 4 }}>
        {resolved ? `resolved: ${resolved.path}` : "No matching .md3 indexed (GLM models are not supported by this first-frame preview)."}
      </div>
      {error && <div style={{ fontSize: 11, color: "#f87171", marginBottom: 4 }}>MD3 error: {error}</div>}
      {model && projected && (
        <>
          <svg
            width="100%" height="210" viewBox={`0 0 ${projected.width} ${projected.height}`}
            style={{ background: "#0c1016", border: "1px solid #2a2f37", borderRadius: 6, display: "block" }}
          >
            {projected.triangles.map((tri, i) => {
              const color = `rgba(96, 165, 250, ${0.2 + tri.shade * 0.65})`;
              return (
                <polygon
                  key={i}
                  points={tri.points.map(p => p.join(",")).join(" ")}
                  fill={color}
                  stroke="rgba(147, 197, 253, 0.45)"
                  strokeWidth="0.6"
                />
              );
            })}
          </svg>
          <div style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 11, color: "#9aa", marginTop: 4 }}>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0 }}>
              yaw
              <input type="range" min={-180} max={180} value={yaw} onChange={(e) => setYaw(Number(e.target.value))} style={{ width: 90 }} />
            </label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 4, margin: 0 }}>
              pitch
              <input type="range" min={-80} max={80} value={pitch} onChange={(e) => setPitch(Number(e.target.value))} style={{ width: 80 }} />
            </label>
          </div>
          <div style={{ fontSize: 11, color: "#9aa", marginTop: 4 }}>
            <div><code>{modelRef}</code> · {model.frames} frame(s) · {model.surfaces.length} surface(s) · {model.totalVertices} vert(s) · {model.totalTriangles} tri(s)</div>
            {model.surfaces.map((surface, i) => (
              <div key={i} style={{ color: "#6b7280" }}>
                {surface.name}: {surface.numVerts} verts / {surface.numTriangles} tris{surface.shader ? ` · ${surface.shader}` : ""}
              </div>
            ))}
            {model.warnings.map((w, i) => <div key={i} style={{ color: "#fbbf24" }}>WARN {w}</div>)}
          </div>
        </>
      )}
      {!model && !error && query.trim() !== "" && !resolved && (
        <div style={{ fontSize: 11, color: "#6b7280" }}>
          Enter a scanned model folder or full .md3 path, then press Load MD3.
        </div>
      )}
    </div>
  );
}
