// Form-based .siege editor over SiegeDef: teams, per-side config, objectives table.
import { useProject } from "../store";
import { exportSiege } from "../lib/siegeExport";
import type { SiegeBlock } from "../types/siege";

export default function SiegePanel() {
  const siege = useProject((s) => s.siege);
  const setSiege = useProject((s) => s.setSiege);
  const res = exportSiege(siege);

  const patchBlock = (name: string, p: Partial<SiegeBlock>) => {
    setSiege({ ...siege, blocks: { ...siege.blocks, [name]: { ...siege.blocks[name], ...p } } });
  };

  return (
    <div>
      <fieldset style={{ marginBottom: 12 }}>
        <legend>Global siege keys</legend>
        <label>missionname <input value={siege.missionname ?? ""} onChange={(e) => setSiege({ ...siege, missionname: e.target.value })} /></label>
        <label>MBModeOverride (2 = Full Authentic)
          <input value={siege.MBModeOverride === undefined ? "" : String(siege.MBModeOverride)}
            onChange={(e) => setSiege({ ...siege, MBModeOverride: e.target.value === "" ? undefined : e.target.value })} />
        </label>
        <label>MBModesAllowed (e.g. "0 2" for open + Full Authentic)
          <input value={siege.MBModesAllowed ?? ""} onChange={(e) => setSiege({ ...siege, MBModesAllowed: e.target.value })} />
        </label>
      </fieldset>
      {[siege.teams.team1, siege.teams.team2].map((bn, i) => {
        const b = siege.blocks[bn];
        if (!b) return null;
        return (
          <fieldset key={bn} style={{ marginBottom: 12 }}>
            <legend>Side {i + 1} — block "{bn}" (generic Team{i + 1})</legend>
            <label>Block name (teams.team{i + 1})
              <input value={bn} onChange={(e) => {
                const nb = e.target.value.replace(/[^A-Za-z0-9_]/g, "") || bn;
                const blocks = { ...siege.blocks };
                delete blocks[bn];
                blocks[nb] = { ...b, name: nb };
                const teams = i === 0 ? { ...siege.teams, team1: nb } : { ...siege.teams, team2: nb };
                setSiege({ ...siege, teams, blocks });
              }} />
            </label>
            <label>RequiredObjectives
              <input type="number" min={1} max={32} value={b.RequiredObjectives}
                onChange={(e) => patchBlock(bn, { RequiredObjectives: Number(e.target.value) })} />
            </label>
            <label>Timed (seconds, attacker only — leave empty for defender)
              <input type="number" value={b.Timed ?? ""} placeholder="e.g. 300"
                onChange={(e) => patchBlock(bn, { Timed: e.target.value === "" ? null : Number(e.target.value) })} />
            </label>
            <label>UseTeam (ext_data/mb2/teamconfig/*.mbtc)
              <input value={b.UseTeam} onChange={(e) => patchBlock(bn, { UseTeam: e.target.value })} />
            </label>
            <label>briefing <input value={b.briefing ?? ""} onChange={(e) => patchBlock(bn, { briefing: e.target.value })} /></label>
            <label>roundover_target <input value={b.roundover_target ?? ""} onChange={(e) => patchBlock(bn, { roundover_target: e.target.value })} /></label>
            <h4>Objectives</h4>
            {[...b.Objectives].sort((a, z) => a.index - z.index).map((o) => (
              <div key={o.index} style={{ border: "1px solid #333", borderRadius: 6, padding: 8, marginBottom: 6 }}>
                <b>Objective{o.index}</b>{" "}
                <button className="secondary" onClick={() => patchBlock(bn, { Objectives: b.Objectives.filter((x) => x.index !== o.index) })}>remove</button>
                <label>goalname <input value={o.goalname} onChange={(e) => patchBlock(bn, { Objectives: b.Objectives.map((x) => x.index === o.index ? { ...x, goalname: e.target.value } : x) })} /></label>
                <label>final
                  <select value={o.final} onChange={(e) => patchBlock(bn, { Objectives: b.Objectives.map((x) => x.index === o.index ? { ...x, final: Number(e.target.value) as -1 | 0 | 1 } : x) })}>
                    <option value={-1}>-1 non-terminal</option><option value={0}>0 counts to Required</option><option value={1}>1 instant win</option>
                  </select></label>
                <label>message_team1 <input value={o.message_team1 ?? ""} onChange={(e) => patchBlock(bn, { Objectives: b.Objectives.map((x) => x.index === o.index ? { ...x, message_team1: e.target.value } : x) })} /></label>
                <label>message_team2 <input value={o.message_team2 ?? ""} onChange={(e) => patchBlock(bn, { Objectives: b.Objectives.map((x) => x.index === o.index ? { ...x, message_team2: e.target.value } : x) })} /></label>
                <label>objdesc <input value={o.objdesc ?? ""} onChange={(e) => patchBlock(bn, { Objectives: b.Objectives.map((x) => x.index === o.index ? { ...x, objdesc: e.target.value } : x) })} /></label>
              </div>
            ))}
            <button onClick={() => {
              const used = new Set(b.Objectives.map((o) => o.index));
              let idx = 1; while (used.has(idx)) idx++;
              patchBlock(bn, { Objectives: [...b.Objectives, { index: idx, goalname: "ACCOMPLISH: new objective", final: -1 as const }] });
            }}>Add objective</button>
          </fieldset>
        );
      })}
      <h4>Export preview ({res.text.length} / 16384 bytes)</h4>
      {res.errors.map((e) => <div key={e} style={{ color: "#f87171" }}>ERROR {e}</div>)}
      {res.warnings.map((w) => <div key={w} style={{ color: "#fbbf24" }}>WARN {w}</div>)}
      <pre style={{ background: "#0b0e13", padding: 8, maxHeight: 260, overflow: "auto" }}>{res.text}</pre>
    </div>
  );
}
