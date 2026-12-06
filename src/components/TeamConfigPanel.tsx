// Team config (.mbtc) editor — one config per side, keyed by the .siege UseTeam value.
// Writes ext_data/mb2/teamconfig/<UseTeam>.mbtc (engine cap 4096 bytes, name + >=1 class required).
import { useProject } from "../store";
import { TIME_PERIODS, serializeMbtc, applyStockRoster } from "../lib/mbtc";

export default function TeamConfigPanel() {
  const siege = useProject((s) => s.siege);
  const setSiege = useProject((s) => s.setSiege);
  const teamConfigs = useProject((s) => s.teamConfigs);
  const ensureTeamConfig = useProject((s) => s.ensureTeamConfig);
  const updateTeamConfig = useProject((s) => s.updateTeamConfig);

  return (
    <div>
      {[siege.teams.team1, siege.teams.team2].map((bn, i) => {
        const useTeam = siege.blocks[bn]?.UseTeam ?? "";
        const cfg = teamConfigs[useTeam];
        return (
          <fieldset key={bn} style={{ marginBottom: 12 }}>
            <legend>Side {i + 1} ({bn}) team config</legend>
            <label>UseTeam — .mbtc file base name
              <input
                value={useTeam}
                onChange={(e) => {
                  const v = e.target.value.replace(/[^A-Za-z0-9_-]/g, "");
                  setSiege({ ...siege, blocks: { ...siege.blocks, [bn]: { ...siege.blocks[bn], UseTeam: v } } });
                  if (v) ensureTeamConfig(v, bn, i === 0 ? 1 : 2);
                }}
              />
            </label>
            {!cfg ? (
              <div style={{ fontSize: 12, color: "#9aa" }}>Type a UseTeam name to create its config.</div>
            ) : (
              <>
                <label>name (display, required)
                  <input value={cfg.name} onChange={(e) => updateTeamConfig(useTeam, { ...cfg, name: e.target.value })} />
                </label>
                <label>TimePeriod (era bitmask — 0 = all eras)
                  <select value={cfg.timePeriod} onChange={(e) => updateTeamConfig(useTeam, { ...cfg, timePeriod: Number(e.target.value) })}>
                    {TIME_PERIODS.map((t) => <option key={t.value} value={t.value}>{t.value} — {t.label}</option>)}
                  </select>
                </label>
                {cfg.timePeriod !== 0 && (
                  <div style={{ fontSize: 12, color: "#9aa" }}>
                    = {TIME_PERIODS.filter((t) => t.value !== 0 && (cfg.timePeriod & t.value) !== 0).map((t) => t.label).join(" + ") || `custom bitmask ${cfg.timePeriod}`}
                  </div>
                )}
                <label style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>EUAllowed (EU classes)
                  <input type="checkbox" checked={cfg.euAllowed === 1} onChange={(e) => updateTeamConfig(useTeam, { ...cfg, euAllowed: e.target.checked ? 1 : 0 })} />
                </label>
                <label>FriendlyShader (optional)
                  <input value={cfg.friendlyShader ?? ""} onChange={(e) => updateTeamConfig(useTeam, { ...cfg, friendlyShader: e.target.value })} />
                </label>
                <h4>Classes → ext_data/mb2/character/&lt;name&gt;.mbch</h4>
                {cfg.classes.map((c, ci) => (
                  <div key={ci} style={{ border: "1px solid #333", borderRadius: 6, padding: 8, marginBottom: 6 }}>
                    <label>class{ci + 1}
                      <input value={c.className} onChange={(e) => {
                        const classes = cfg.classes.map((x, k) => k === ci ? { ...x, className: e.target.value } : x);
                        updateTeamConfig(useTeam, { ...cfg, classes });
                      }} />
                    </label>
                    <label>subclasses (one per line → Subclass1..N)
                      <textarea
                        rows={Math.max(1, c.subclasses.length)}
                        value={c.subclasses.join("\n")}
                        onChange={(e) => {
                          const subclasses = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean);
                          const classes = cfg.classes.map((x, k) => k === ci ? { ...x, subclasses } : x);
                          updateTeamConfig(useTeam, { ...cfg, classes });
                        }}
                      />
                    </label>
                    <button className="secondary" onClick={() => updateTeamConfig(useTeam, { ...cfg, classes: cfg.classes.filter((_, k) => k !== ci) })}>
                      remove class
                    </button>
                  </div>
                ))}
                <button onClick={() => updateTeamConfig(useTeam, applyStockRoster(cfg, i === 0 ? 1 : 2))}
                  title="Verified stock MBAssets3 Siege classes (6 per side); the game must already own them">
                  Seed stock MB2 roster (Side {i + 1})
                </button>
                <button onClick={() => updateTeamConfig(useTeam, { ...cfg, classes: [...cfg.classes, { className: "", subclasses: [] }] })}>
                  Add class
                </button>
                {(() => {
                  const res = serializeMbtc(cfg);
                  return (
                    <div style={{ marginTop: 8, fontSize: 12 }}>
                      <div>ext_data/mb2/teamconfig/{useTeam}.mbtc — {res.text.length} / 4096 bytes</div>
                      {res.errors.map((e) => <div key={e} style={{ color: "#f87171" }}>ERROR {e}</div>)}
                      {res.warnings.map((w) => <div key={w} style={{ color: "#fbbf24" }}>WARN {w}</div>)}
                    </div>
                  );
                })()}
              </>
            )}
          </fieldset>
        );
      })}
      <p style={{ fontSize: 12, color: "#9aa" }}>
        Class names must match <code>.mbch</code> files in <code>ext_data/mb2/character/</code> (shipped in MB2 assets — EmBeeMap can't verify them until the asset browser lands with texture/shader wiring).
      </p>
    </div>
  );
}
