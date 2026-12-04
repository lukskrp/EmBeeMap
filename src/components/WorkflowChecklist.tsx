// New-map workflow checklist: ten gates from empty room to packed .pk3.
// Computed live from project state + validators + the current pack build.
// A first-run card ("first room in 3 steps") pins above the gates until the
// mapper drops a brick, moves something, and presses Play — or dismisses it.
// See specs/workflow-spec.md.
import { useMemo, useState } from "react";
import { useProject } from "../store";
import { hasDroppedBrick, hasMovedOnce, hasPlayedOnce, isOnboarded, markOnboarded } from "../lib/firstRun";
import { usePackBuild } from "../hooks/usePackBuild";
import { validateProject } from "../lib/validation";
import { exportSiege } from "../lib/siegeExport";
import { serializeMbtc } from "../lib/mbtc";

type Status = "ok" | "warn" | "missing" | "pending";

/** "play" = minimum for ▶ to work · "ship" = everything needed to release. */
type Tier = "play" | "ship";

interface Step {
  label: string;
  status: Status;
  hint: string;
  tier: Tier;
}

export default function WorkflowChecklist() {
  const mapDoc = useProject((s) => s.mapDoc);
  const siege = useProject((s) => s.siege);
  const teamConfigs = useProject((s) => s.teamConfigs);
  const icarusScripts = useProject((s) => s.icarusScripts);
  const presets = useProject((s) => s.presets);
  const assetVersion = useProject((s) => s.assetVersion);
  const simRunId = useProject((s) => s.sim.runId);
  const { build } = usePackBuild();
  const [dismissed, setDismissed] = useState(isOnboarded());

  const steps = useMemo<Step[]>(() => {
    void assetVersion;
    const issues = validateProject(mapDoc, siege, icarusScripts, presets);
    const has = (code: string, sev?: string) => issues.filter((i) => i.code === code && (!sev || i.severity === sev));
    const byClass = (c: string) => mapDoc.entities.filter((e) => e.classname === c).length;
    const t1 = byClass("info_player_siegeteam1"), t2 = byClass("info_player_siegeteam2");
    const inter = byClass("info_player_intermission") + byClass("info_player_intermission_red") + byClass("info_player_intermission_blue");
    const siegeErrors = exportSiege(siege).errors;
    const useTeams = [siege.blocks[siege.teams.team1]?.UseTeam, siege.blocks[siege.teams.team2]?.UseTeam].filter(Boolean) as string[];
    const teamProblems = useTeams.flatMap((ut) => {
      const cfg = teamConfigs[ut];
      if (!cfg) return [`${ut}: no config`];
      return serializeMbtc(cfg).errors;
    });
    const missingTex = has("E13").length;
    const rootsScanned = assetVersion > 0;

    return [
      {
        label: "1 · Layout geometry", tier: "ship" as Tier,
        status: mapDoc.worldBrushes.length > 0 ? "ok" : "missing",
        hint: mapDoc.worldBrushes.length > 0 ? `${mapDoc.worldBrushes.length} world brushes` : "no world brushes — compile has nothing to build"
      },
      {
        label: "2 · Team spawns", tier: "play" as Tier,
        status: t1 === 0 || t2 === 0 ? "missing" : t1 < 16 || t2 < 16 ? "warn" : "ok",
        hint: `Team1 ×${t1} · Team2 ×${t2} (16+ each, 32 recommended)`
      },
      {
        label: "3 · Intermission camera", tier: "ship" as Tier,
        status: inter > 0 ? "ok" : "missing",
        hint: inter > 0 ? "present" : "add info_player_intermission + look target"
      },
      {
        label: "4 · Objectives linked", tier: "play" as Tier,
        status: has("E3", "error").length + has("E5", "error").length === 0 ? "ok" : "missing",
        hint: "every info_siege_objective matches a .siege Objective; every target resolves"
      },
      {
        label: "5 · Siege file clean", tier: "play" as Tier,
        status: siegeErrors.length === 0 ? "ok" : "missing",
        hint: siegeErrors[0] ?? `${siege.teams.team1} vs ${siege.teams.team2}`
      },
      {
        label: "6 · Team configs valid", tier: "play" as Tier,
        status: teamProblems.length === 0 ? "ok" : "missing",
        hint: teamProblems[0] ?? useTeams.join(" + ") ?? "—"
      },
      {
        label: "7 · Textures resolved", tier: "ship" as Tier,
        status: !rootsScanned ? "pending" : missingTex === 0 ? "ok" : "warn",
        hint: !rootsScanned ? "scan an asset root in Textures first" : missingTex === 0 ? "all faces found in index" : `${missingTex} missing — attach in Pack or re-texture`
      },
      {
        label: "8 · Scripts wired", tier: "ship" as Tier,
        status: has("E14").length === 0 ? "ok" : "warn",
        hint: has("E14").length === 0 ? "all usescript refs resolve" : `${has("E14").length} dangling script ref(s)`
      },
      {
        label: "9 · Compiled (.bsp)", tier: "ship" as Tier,
        status: build.manifest.some((m) => m.path.endsWith(".bsp")) ? "ok" : "pending",
        hint: "attach the q3map2 output above, or install it to GameData from Send to game"
      },
      {
        label: "10 · Packed (.pk3)", tier: "ship" as Tier,
        status: build.errors.length === 0 ? "ok" : "missing",
        hint: build.errors[0] ?? `${build.manifest.length} files ready`
      }
    ];
  }, [mapDoc, siege, teamConfigs, icarusScripts, presets, assetVersion, build]);

  const dot = (s: Status) => (s === "ok" ? "#4ade80" : s === "warn" ? "#fbbf24" : s === "missing" ? "#f87171" : "#5b6470");
  const glyph = (s: Status) => (s === "ok" ? "●" : s === "warn" ? "◐" : s === "missing" ? "●" : "○");
  const row = (s: Step) => (
    <div key={s.label} style={{ fontSize: 12, display: "flex", gap: 6 }}>
      <span style={{ color: dot(s.status) }}>{glyph(s.status)}</span>
      <span>{s.label}</span>
      <span style={{ color: "#9aa" }}>— {s.hint}</span>
    </div>
  );
  const step1 = hasDroppedBrick();
  const step2 = hasMovedOnce();
  const step3 = simRunId > 0 || hasPlayedOnce();
  const showCoach = !dismissed && !(step1 && step2 && step3);
  const coachRow = (done: boolean, text: string) => (
    <div style={{ fontSize: 12, display: "flex", gap: 6 }}>
      <span style={{ color: done ? "#4ade80" : "#5b6470" }}>{done ? "●" : "○"}</span>
      <span style={{ color: done ? "#9aa" : "#e5e7eb", textDecoration: done ? "line-through" : "none" }}>{text}</span>
    </div>
  );
  return (
    <div style={{ margin: "8px 0" }}>
      {showCoach && (
        <div style={{ background: "rgba(59,130,246,.12)", border: "1px solid #3b82f6", borderRadius: 6, padding: "6px 8px", marginBottom: 8 }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>First room in 3 steps</div>
          {coachRow(step1, "Drop a Floor slab from the place tab")}
          {coachRow(step2, "Move it with the Move tool (V) — drag the gizmo or orange corners")}
          {coachRow(step3, "Press the green ▶ to walk on it")}
          <button className="secondary" style={{ fontSize: 12, marginTop: 4 }} onClick={() => { markOnboarded(); setDismissed(true); }}>
            got it
          </button>
        </div>
      )}
      <h4 style={{ margin: "4px 0" }}>Workflow checklist</h4>
      <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5, margin: "6px 0 2px" }}>To play</div>
      {steps.filter((s) => s.tier === "play").map(row)}
      <div style={{ fontSize: 11, color: "#9aa", textTransform: "uppercase", letterSpacing: 0.5, margin: "6px 0 2px" }}>To ship</div>
      {steps.filter((s) => s.tier === "ship").map(row)}
    </div>
  );
}
