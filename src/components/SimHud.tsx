// EmBeeSim HUD: objectives with live states, round timer, event console, sim controls.
// Overlays the viewport while playing. All state lives in the store sim slice.
import { useProject } from "../store";

function fmtTime(s: number): string {
  const m = Math.floor(Math.max(0, s) / 60), r = Math.floor(Math.max(0, s) % 60);
  return `${m}:${String(r).padStart(2, "0")}`;
}

export default function SimHud() {
  const sim = useProject((s) => s.sim);
  const siege = useProject((s) => s.siege);
  const simStart = useProject((s) => s.simStart);
  const simStop = useProject((s) => s.simStop);
  const simResetPlay = useProject((s) => s.simResetPlay);
  const simPause = useProject((s) => s.simPause);
  const simResume = useProject((s) => s.simResume);
  const playtestPath = useProject((s) => s.playtestPath);
  const playtestShots = useProject((s) => s.playtestShots);
  const savePlaytestRun = useProject((s) => s.savePlaytestRun);
  const clearPlaytestRun = useProject((s) => s.clearPlaytestRun);
  if (!sim.playing) return null;

  const blocks = [siege.teams.team1, siege.teams.team2]
    .map((bn) => ({ name: bn, block: siege.blocks[bn], side: (siege.teams.team1 === bn ? 1 : 2) as 1 | 2 }))
    .filter((b) => b.block);
  const timed = blocks.find((b) => b.block.Timed != null);

  return (
    <div style={{ position: "absolute", top: 8, left: "50%", transform: "translateX(-50%)", width: 420, maxWidth: "60%", background: "rgba(10,13,18,.88)", border: "1px solid #3b82f6", borderRadius: 8, padding: "8px 12px", fontSize: 12, zIndex: 5, pointerEvents: "none" }}>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 4 }}>
        <b>SIM{sim.paused ? " — PAUSED" : ""}</b>
        <span style={{ color: "#9aa" }}>fly: WASD + QE · hold E to hack · click NPC to kill · right-drag orbits</span>
        <span style={{ flex: 1 }} />
        {sim.timeLeft != null && <b style={{ color: sim.timeLeft < 30 ? "#f87171" : "#fff" }}>⏱ {fmtTime(sim.timeLeft)}{timed ? ` · ${timed.name} attacks` : ""}</b>}
      </div>
      {sim.dirty && (
        <div style={{ fontSize: 11, color: "#fbbf24", marginBottom: 4 }}>
          map edited mid-play — triggers/volumes re-read live; NPC paths stay stale. Reset re-syncs everything.
        </div>
      )}
      {blocks.map(({ name, block, side }) => (
        <div key={name} style={{ marginBottom: 2 }}>
          <span style={{ color: side === 1 ? "#ef4444" : "#3b82f6" }}>■</span> <b>{name}</b>
          {[...block.Objectives].sort((a, b) => a.index - b.index).map((o) => (
            <span key={o.index} style={{ marginLeft: 8, color: sim.objectivesDone[`${side}:${o.index}`] ? "#4ade80" : "#9aa" }}>
              [{sim.objectivesDone[`${side}:${o.index}`] ? "✓" : "·"}] {o.index}. {o.goalname}
            </span>
          ))}
        </div>
      ))}
      <div style={{ maxHeight: 88, overflowY: "auto", marginTop: 4, borderTop: "1px solid #2a2f37", paddingTop: 4, pointerEvents: "auto" }}>
        {sim.messages.slice(-4).map((m, i) => <div key={i} style={{ color: "#b9c0c9" }}>{m}</div>)}
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 6, pointerEvents: "auto" }}>
        <span data-testid="playtest-rec" title="E4 playtest recording: avatar path + periodic screenshots (Tauri run folder, session-only on web)">
          ● REC {playtestPath.length} pts · {playtestShots.length} shots
        </span>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 6, pointerEvents: "auto" }}>
        <button className="secondary" style={{ fontSize: 11 }} title="Write path.json for this run (screenshots already landed in the run folder on Tauri)" onClick={savePlaytestRun}>Save run</button>
        <button className="secondary" style={{ fontSize: 11 }} title="Drop this run's path + shots" onClick={clearPlaytestRun}>Clear</button>
      </div>
      <div style={{ display: "flex", gap: 6, marginTop: 6, pointerEvents: "auto" }}>
        {sim.paused ? (
          <button style={{ fontSize: 11 }} onClick={simResume} title="Resume (P)">▶ Resume</button>
        ) : (
          <button className="secondary" style={{ fontSize: 11 }} onClick={simPause} title="Freeze the sim, tweak the map, resume intact (P)">⏸ Pause</button>
        )}
        <button className={sim.side === 1 ? "" : "secondary"} style={{ fontSize: 11 }} onClick={() => simStart(1)}>Team 1</button>
        <button className={sim.side === 2 ? "" : "secondary"} style={{ fontSize: 11 }} onClick={() => simStart(2)}>Team 2</button>
        <button className="secondary" style={{ fontSize: 11 }} onClick={simResetPlay} title="Restart the sim from scratch">Reset</button>
        <button className="secondary" style={{ fontSize: 11 }} onClick={simStop} title="Exit sim (Esc)">Exit sim</button>
      </div>
      {sim.roundOver && (
        <div style={{ marginTop: 8, padding: 10, background: "rgba(43,108,176,.25)", border: "1px solid #3b82f6", borderRadius: 6, textAlign: "center" }}>
          <b style={{ fontSize: 14 }}>{sim.roundOver}</b>
          <div style={{ marginTop: 6, display: "flex", gap: 6, justifyContent: "center", pointerEvents: "auto" }}>
            <button style={{ fontSize: 12 }} onClick={simResetPlay}>Play again</button>
            <button className="secondary" style={{ fontSize: 12 }} onClick={simStop}>Back to editor</button>
          </div>
        </div>
      )}
    </div>
  );
}
