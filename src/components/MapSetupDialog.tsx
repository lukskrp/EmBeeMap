// Map Setup dialog: configure-once panels (siege / teams / scripts) out of the daily loop.
import { useState } from "react";
import SiegePanel from "./SiegePanel";
import TeamConfigPanel from "./TeamConfigPanel";
import ScriptPanel from "./ScriptPanel";
import WorldPanel from "./WorldPanel";

type SetupTab = "world" | "siege" | "teams" | "scripts";

export default function MapSetupDialog({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<SetupTab>("world");
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,.6)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center" }} onClick={onClose}>
      <div style={{ background: "#1a1e24", border: "1px solid #2a2f37", borderRadius: 10, width: "min(860px, 94vw)", maxHeight: "88vh", display: "flex", flexDirection: "column" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", gap: 6, alignItems: "center", padding: "12px 16px", borderBottom: "1px solid #2a2f37" }}>
          <b>Map setup</b>
          <span style={{ fontSize: 12, color: "#9aa" }}>configure once per map — daily work lives in the main workspace</span>
          <span style={{ flex: 1 }} />
          {(["world", "siege", "teams", "scripts"] as SetupTab[]).map((t) => (
            <button key={t} className={tab === t ? "" : "secondary"} onClick={() => setTab(t)}>{t}</button>
          ))}
          <button className="secondary" onClick={onClose}>Close</button>
        </div>
        <div style={{ padding: 16, overflowY: "auto" }}>
          {tab === "world" && <WorldPanel />}
          {tab === "siege" && <SiegePanel />}
          {tab === "teams" && <TeamConfigPanel />}
          {tab === "scripts" && <ScriptPanel />}
        </div>
      </div>
    </div>
  );
}
