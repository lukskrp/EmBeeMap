// ICARUS-lite export + cross-reference validation.
import type { MapDoc } from "../types/entities";
import type { IcarusScript } from "../types/icarus";

/** Machine-readable blueprint packed as scripts/<name>.eib. */
export function exportBlueprint(s: IcarusScript): string {
  return JSON.stringify(
    { tool: "EmBeeMap", kind: "icarus-blueprint", version: 1, name: s.name, description: s.description, actions: s.actions },
    null,
    2
  ) + "\n";
}

/** Human recreation guide for BehavEd (compile to .ibi with IBIze, pack the .ibi as an extra). */
export function exportGuide(s: IcarusScript): string {
  const L: string[] = [];
  L.push(`EmBeeMap ICARUS guide: ${s.name}`);
  if (s.description) L.push(s.description);
  L.push("");
  L.push("Recreate in BehavEd (JKA SDK), Compile, pack the resulting scripts/" + s.name + ".ibi as a Pack extra.");
  s.actions.forEach((a, i) => {
    L.push(`${i + 1}. ${a.command}${a.target ? ` [${a.target}]` : ""} ${a.value}`.trimEnd());
  });
  L.push("");
  L.push("Entity wiring: target_scriptrunner { usescript \"" + s.name + "\" } (count -1 for repeatable),");
  L.push("or misc_model { spawnscript \"" + s.name + "\" parm1 \"<value>\" } for spawn-time scripts.");
  return L.join("\n") + "\n";
}

export interface ScriptRefIssue {
  code: "E14";
  severity: "warn";
  message: string;
  entityId: string;
}

/**
 * Every usescript/spawnscript/deathscript value should resolve to a defined blueprint.
 * (Attached .ibi files are tracked in the Pack tab, not here — hence warn, not error.)
 */
export function validateScriptRefs(doc: MapDoc, scripts: IcarusScript[]): ScriptRefIssue[] {
  const known = new Set(scripts.map((s) => s.name));
  const issues: ScriptRefIssue[] = [];
  for (const e of doc.entities) {
    for (const key of ["usescript", "spawnscript", "deathscript"]) {
      const v = (e.fields[key] ?? "").trim();
      if (!v || v.startsWith("$")) continue;
      // Subfolder scripts ("tutorial/FirstScript") resolve by base name.
      const base = v.split("/").pop()!;
      if (!known.has(v) && !known.has(base)) {
        issues.push({ code: "E14", severity: "warn", message: `${e.classname} ${e.id}: ${key} "${v}" has no blueprint (define it in Scripts, or pack a compiled .ibi)`, entityId: e.id });
      }
    }
  }
  return issues;
}
