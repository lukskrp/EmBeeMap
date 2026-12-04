// Clickable q3map2 log viewer. Click an error/warning -> selects the linked map entity
// (by entity number, else nearest origin), so mappers jump straight to the problem brush/entity.
import { useMemo, useState } from "react";
import { findEntityForEntry, parseQ3Map2Log, type LogSeverity } from "../lib/q3map2Log";
import { useProject } from "../store";

export default function CompileLog({ log }: { log: string[] }) {
  const mapDoc = useProject((s) => s.mapDoc);
  const setSelected = useProject((s) => s.setSelected);
  const [filter, setFilter] = useState<"all" | LogSeverity>("all");

  const entries = useMemo(() => parseQ3Map2Log(log.join("\n")), [log]);
  const shown = entries.filter((e) => filter === "all" || e.severity === filter);
  const counts = useMemo(() => ({
    error: entries.filter((e) => e.severity === "error").length,
    warning: entries.filter((e) => e.severity === "warning").length
  }), [entries]);

  if (log.length === 0) {
    return <div style={{ fontSize: 12, color: "#9aa" }}>No compile output yet. Hit "Compile (q3map2)" to run the sidecar.</div>;
  }

  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
        {(["all", "error", "warning", "info"] as const).map((f) => (
          <button key={f} className={filter === f ? "" : "secondary"} onClick={() => setFilter(f as "all" | LogSeverity)}>
            {f}{f === "error" ? ` (${counts.error})` : f === "warning" ? ` (${counts.warning})` : ""}
          </button>
        ))}
      </div>
      <div style={{ maxHeight: 380, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
        {shown.map((e) => {
          const target = findEntityForEntry(mapDoc, e);
          const linked = mapDoc.entities.find((x) => x.id === target);
          return (
            <div
              key={e.id}
              onClick={() => { if (target) setSelected(target); }}
              title={target ? `Jump to ${linked?.classname} (${linked?.fields["targetname"] || target.slice(-6)})` : "No map entity linked"}
              style={{
                fontSize: 12,
                padding: "4px 8px",
                borderRadius: 6,
                background: e.severity === "error" ? "#3f1d1d" : e.severity === "warning" ? "#3a2c10" : "#1a1e24",
                borderLeft: `3px solid ${e.severity === "error" ? "#ef4444" : e.severity === "warning" ? "#f59e0b" : "#4b5563"}`,
                cursor: target ? "pointer" : "default"
              }}
            >
              <span style={{ color: "#9aa" }}>[{e.stage}:{e.code} L{e.line}]</span> {e.message}
              {target && <span style={{ color: "#7dd3fc" }}> → {linked?.classname}</span>}
              {e.entityNum !== undefined && <span style={{ color: "#9aa" }}> (entity {e.entityNum}{e.brushNum !== undefined ? ` brush ${e.brushNum}` : ""})</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
