// Siege-block edits. Mirrors SiegePanel's "add objective" (goalname +
// final=-1 default) so an agent can fix E3 objective-index mismatches
// without hand-editing the project JSON.
import type { ObjectiveFinal } from "../../../src/types/siege";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";

export interface SiegeObjectiveAddArgs {
  team: "team1" | "team2";
  index: number;
  goalname?: string;
  final?: ObjectiveFinal;
  message_team1?: string;
  message_team2?: string;
  objdesc?: string;
}

export function siegeObjectiveAddOp(proj: LoadedProject, a: SiegeObjectiveAddArgs): Record<string, unknown> {
  const blockName = a.team === "team1" ? proj.file.siege.teams.team1 : proj.file.siege.teams.team2;
  const block = proj.file.siege.blocks[blockName];
  if (!block) throw new CodedError("USAGE", `no siege block "${blockName}" for ${a.team}`);
  if (!Number.isInteger(a.index) || a.index < 1 || a.index > 32) {
    throw new CodedError("USAGE", "objective index must be an integer 1..32");
  }
  if (block.Objectives.some((o) => o.index === a.index)) {
    throw new CodedError("VALIDATION", `Objective${a.index} already exists in ${blockName} — use field_set on its entity instead`);
  }
  const final: ObjectiveFinal = a.final === 1 || a.final === 0 || a.final === -1 ? a.final : -1;
  block.Objectives.push({
    index: a.index,
    goalname: a.goalname ?? "ACCOMPLISH: new objective",
    final,
    ...(a.message_team1 ? { message_team1: a.message_team1 } : {}),
    ...(a.message_team2 ? { message_team2: a.message_team2 } : {}),
    ...(a.objdesc ? { objdesc: a.objdesc } : {}),
  });
  block.Objectives.sort((x, y) => x.index - y.index);
  return { kind: "siege-objective-add", block: blockName, index: a.index, goalname: a.goalname ?? "ACCOMPLISH: new objective" };
}
