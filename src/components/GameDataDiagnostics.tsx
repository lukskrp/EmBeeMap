import { useMemo } from "react";
import type { GameFile } from "../lib/gameData/gameFile";
import type { TemplateRegistry } from "../lib/gameData/registry";
import type { GameAssetIndex } from "../lib/gameData/gameAssetIndex";
import { validateGameFile } from "../lib/gameData/validation";
import { buildDependencyGraph } from "../lib/gameData/links";
import { buildDuplicateReportForFiles } from "../lib/gameData/duplicates";

interface Props {
  file: GameFile;
  registry: TemplateRegistry;
  allFiles: GameFile[];
  assetIndex?: GameAssetIndex | null;
  onJumpField: (field: string) => void;
}

const sevColor = (severity: string) =>
  severity === "error" ? "#f87171" : severity === "warning" ? "#fbbf24" : "#9aa";

export default function GameDataDiagnostics({
  file, registry, allFiles, assetIndex, onJumpField,
}: Props) {
  const text = file.text;
  const diagnostics = useMemo(
    () => validateGameFile(file, { registry }),
    [file, registry, text],
  );
  const graph = useMemo(
    () => buildDependencyGraph(allFiles, {
      registry,
      ...(assetIndex ? { assetIndex } : {}),
    }),
    [allFiles, registry, assetIndex],
  );
  const duplicates = useMemo(
    () => buildDuplicateReportForFiles(allFiles),
    [allFiles],
  );
  const duplicateGroup = duplicates.byPath.get(file.virtualPath.toLowerCase());
  const dependencies = graph.dependenciesOf(file);
  const dependents = graph.dependentsOf(file);
  const usedByMaps = graph.usedByMaps(file);
  const teams = graph.teamsForClass(file);
  const classes = graph.classesForTeam(file);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, fontSize: 12 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
          <b>Diagnostics</b>
          <span style={{ color: "#9aa" }}>
            {diagnostics.filter(d => d.severity === "error").length} error(s) ·{" "}
            {diagnostics.filter(d => d.severity === "warning").length} warning(s)
          </span>
        </div>
        {diagnostics.length === 0 && (
          <div style={{ color: "#4ade80" }}>No diagnostics for this file.</div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {diagnostics.map((d, i) => (
            <div
              key={`${d.code}-${i}`}
              style={{
                borderLeft: `3px solid ${sevColor(d.severity)}`, padding: "3px 6px",
                background: "rgba(0,0,0,0.18)", borderRadius: 4,
              }}
            >
              <div style={{ color: sevColor(d.severity), fontWeight: 600 }}>
                {d.severity.toUpperCase()} {d.code}
                {d.key && (
                  <button
                    className="secondary"
                    style={{ fontSize: 10, padding: "1px 5px", marginLeft: 6 }}
                    onClick={() => onJumpField(d.key!)}
                    title="Jump to this field in the form"
                  >
                    {d.key}
                  </button>
                )}
              </div>
              <div style={{ color: "#d1d5db" }}>{d.message}</div>
            </div>
          ))}
        </div>
      </div>

      <div>
        <b>Used by maps</b>
        {usedByMaps.length === 0
          ? <div style={{ color: "#6b7280" }}>None in the loaded files.</div>
          : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 3 }}>
              {usedByMaps.map(m => (
                <span key={m} style={{ background: "#1f2937", borderRadius: 4, padding: "2px 6px" }}>{m}</span>
              ))}
            </div>
          )}
        {teams.length > 0 && <div style={{ marginTop: 3, color: "#9aa" }}>Teams: {teams.join(", ")}</div>}
        {classes.length > 0 && <div style={{ marginTop: 3, color: "#9aa" }}>Classes: {classes.join(", ")}</div>}
      </div>

      <div>
        <b>Dependencies ({dependencies.length})</b>
        {dependencies.length === 0 && <div style={{ color: "#6b7280" }}>No outgoing references detected in loaded data.</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 170, overflowY: "auto" }}>
          {dependencies.map((edge, i) => (
            <div key={i} style={{ color: edge.status === "missing" ? "#f87171" : edge.status === "unverified" ? "#9aa" : "#9ca3af" }}>
              <span style={{ color: "#6b7280" }}>{edge.field}</span>{" → "}
              <span style={{ color: edge.status === "missing" ? "#f87171" : "#d1d5db" }}>
                {edge.targetKind}:{edge.targetName}
              </span>{" "}
              <span>[{edge.status}{edge.shadowed ? ", shadowed" : ""}{edge.caseCollision ? ", case collision" : ""}]</span>
              {edge.targets.map(t => (
                <div key={t.virtualPath} style={{ color: "#6b7280", marginLeft: 10, fontSize: 11 }}>
                  {t.virtualPath}{t.fromLoadedFile ? "" : " (asset index)"}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <div>
        <b>Referenced by ({dependents.length})</b>
        {dependents.length === 0 && <div style={{ color: "#6b7280" }}>No incoming references in loaded files.</div>}
        <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 120, overflowY: "auto" }}>
          {dependents.map((edge, i) => (
            <div key={i} style={{ color: "#9ca3af" }}>
              {edge.fromFile} <span style={{ color: "#6b7280" }}>→ {edge.field}</span>
            </div>
          ))}
        </div>
      </div>

      <div>
        <b>Sources / duplicates</b>
        {duplicateGroup ? (
          <div style={{ marginTop: 3 }}>
            <div style={{ color: "#4ade80" }}>winner: {duplicateGroup.winner.fileId}</div>
            {duplicateGroup.shadowed.map(s => (
              <div key={s.fileId} style={{ color: "#fbbf24" }}>shadowed: {s.fileId}</div>
            ))}
          </div>
        ) : (
          <div style={{ color: "#6b7280", marginTop: 3 }}>No duplicate paths among loaded files.</div>
        )}
        {duplicates.exactCopies.length > 0 && (
          <div style={{ color: "#9aa", marginTop: 3 }}>
            {duplicates.exactCopies.length} exact-copy group(s) among loaded files.
          </div>
        )}
      </div>
    </div>
  );
}
