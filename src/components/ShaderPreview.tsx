import { useMemo, useState } from "react";
import type { GameFile } from "../lib/gameData/gameFile";
import {
  describeShaderStage, parseShaderPreview, type ShaderPreviewDef,
} from "../lib/gameData/shaderPreview";

const STAGE_COLORS = ["#60a5fa", "#fbbf24", "#4ade80", "#f472b6", "#a78bfa", "#fb923c"];

/** Shader stage structure preview parsed from a .shader file. */
export default function ShaderPreview({ file }: { file: GameFile }) {
  const defs = useMemo(() => parseShaderPreview(file.text), [file.text]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [soloStage, setSoloStage] = useState<number | null>(null);

  if (defs.length === 0) {
    return <div style={{ fontSize: 11, color: "#9aa", marginBottom: 10 }}>No shader blocks found.</div>;
  }
  const index = Math.min(activeIndex, defs.length - 1);
  const active: ShaderPreviewDef = defs[index];

  return (
    <div style={{ marginBottom: 12 }}>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 3 }}>Shader preview</div>
      {defs.length > 1 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 4 }}>
          {defs.map((def, i) => (
            <button
              key={def.name}
              className={i === index ? "" : "secondary"}
              style={{ fontSize: 10, padding: "2px 6px" }}
              onClick={() => { setActiveIndex(i); setSoloStage(null); }}
            >
              {def.name}
            </button>
          ))}
        </div>
      )}
      <div style={{ fontSize: 11, marginBottom: 3 }}>
        <b>{active.name}</b>
      </div>
      <div style={{ fontSize: 11, color: "#9aa", marginBottom: 4 }}>
        {active.editorImage && <div>qer_editorimage: <code>{active.editorImage}</code></div>}
        <div>cull={active.cull ?? "(default)"} · sort={active.sort ?? "(default)"} · surfaceparm={active.surfaceparms.length ? active.surfaceparms.join("|") : "(none)"}</div>
      </div>
      <svg width="100%" height="120" viewBox="0 0 340 120"
        style={{ background: "#0c1016", border: "1px solid #2a2f37", borderRadius: 6, display: "block", marginBottom: 5 }}>
        <rect x="0" y="0" width="340" height="120" fill="#0c1016" />
        {active.stages.map((stage) => {
          const shown = soloStage === null || soloStage === stage.index;
          if (!shown) return null;
          const color = STAGE_COLORS[(stage.index - 1) % STAGE_COLORS.length];
          const opacity = soloStage === stage.index ? 0.55 : 0.18 + stage.index * 0.04;
          const inset = 8 + (stage.index - 1) * 4;
          return (
            <g key={stage.index}>
              <rect x={inset} y={inset} width={340 - inset * 2} height={120 - inset * 2} rx="4"
                fill={color} opacity={Math.min(0.65, opacity)} stroke={color} strokeWidth="1" />
              <text x={inset + 6} y={inset + 15} fontSize="10" fontFamily="Consolas, monospace" fill="#e5e7eb">
                S{stage.index}: {stage.map ? stage.map.slice(-32) : "(no map)"}
              </text>
            </g>
          );
        })}
        {soloStage !== null && (
          <text x="330" y="112" textAnchor="end" fontSize="10" fill="#9aa" fontFamily="Consolas, monospace">solo S{soloStage}</text>
        )}
      </svg>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 2 }}>
        <span style={{ fontSize: 11, color: "#9aa" }}>stages: {active.stages.length} (schematic layer view)</span>
        {soloStage !== null && (
          <button className="secondary" style={{ fontSize: 10, padding: "1px 6px" }} onClick={() => setSoloStage(null)}>Show all</button>
        )}
      </div>
      {active.stages.length === 0 && (
        <div style={{ fontSize: 11, color: "#6b7280" }}>No anonymous stage blocks.</div>
      )}
      {active.stages.map((stage) => (
        <div key={stage.index} style={{
          border: soloStage === stage.index ? "1px solid #60a5fa" : "1px solid #2a2f37",
          borderRadius: 5, padding: "3px 5px", marginBottom: 3, fontSize: 11,
          background: soloStage === stage.index ? "rgba(96,165,250,0.10)" : undefined,
        }}>
          <div style={{ display: "flex", gap: 5, alignItems: "center" }}>
            <span style={{ flex: 1, color: "#d1d5db" }}>{describeShaderStage(stage)}</span>
            <button className="secondary" style={{ fontSize: 10, padding: "1px 5px" }}
              onClick={() => setSoloStage(soloStage === stage.index ? null : stage.index)}>
              {soloStage === stage.index ? "solo" : "Solo"}
            </button>
          </div>
          {stage.tcMod && stage.tcMod.length > 0 && (
            <div style={{ color: "#6b7280" }}>tcMod: {stage.tcMod.join("; ")}</div>
          )}
          {stage.depthWrite !== undefined && <div style={{ color: "#6b7280" }}>depthWrite={stage.depthWrite || "1"}</div>}
        </div>
      ))}
    </div>
  );
}
