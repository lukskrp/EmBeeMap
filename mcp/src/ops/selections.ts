// Named bbox selections: GUI intent made agent-addressable. Saved in the
// project file (editor preserves them on save), resolved by --sel on every
// region-capable op and by recipe steps. Mutations return summaries; the
// caller (writeOp/runMutating) owns the validate-delta gate + write target.
import type { LoadedProject } from "../project";
import type { SelectionDef } from "../../../src/lib/projectFile";
import { CodedError } from "../envelope";
import { isSelectionName, parseRegion6, type RegionBox } from "./common";

export function selectionSaveOp(
  proj: LoadedProject,
  a: { name: string; region: RegionBox; note?: string }
): Record<string, unknown> {
  const { name, region } = a;
  if (!isSelectionName(name)) throw new CodedError("USAGE", `selection name must match [A-Za-z0-9_-]+ (got "${name}")`);
  const prev = proj.file.selections?.[name];
  const def: SelectionDef = { min: [...region.min], max: [...region.max] };
  if (a.note !== undefined) def.note = a.note;
  proj.file.selections = { ...(proj.file.selections ?? {}), [name]: def };
  return { kind: "selection-save", name, min: def.min, max: def.max, replaced: prev !== undefined };
}

export function selectionListOp(proj: LoadedProject): Record<string, unknown> {
  const entries = Object.entries(proj.file.selections ?? {}).sort(([a], [b]) => a.localeCompare(b));
  return {
    kind: "selection-list",
    count: entries.length,
    selections: entries.map(([name, s]) => ({ name, min: s.min, max: s.max, note: s.note ?? null })),
  };
}

export function selectionDeleteOp(proj: LoadedProject, a: { name: string }): Record<string, unknown> {
  const { name } = a;
  if (!isSelectionName(name)) throw new CodedError("USAGE", `selection name must match [A-Za-z0-9_-]+ (got "${name}")`);
  if (!proj.file.selections?.[name]) {
    const known = Object.keys(proj.file.selections ?? {});
    throw new CodedError("USAGE", `no selection "${name}" in this project${known.length ? ` (have: ${known.join(", ")})` : ""}`);
  }
  const { [name]: _drop, ...rest } = proj.file.selections;
  proj.file.selections = rest;
  return { kind: "selection-delete", name, remaining: Object.keys(rest).length };
}

/** Recipe/CLI arg shape: name + region (6-tuple or CSV string) + optional note. */
export function selectionSaveArgs(
  raw: { name?: unknown; region?: unknown; note?: unknown }
): { name: string; region: RegionBox; note?: string } {
  const name = typeof raw.name === "string" ? raw.name : "";
  if (!isSelectionName(name)) throw new CodedError("USAGE", `selection name must match [A-Za-z0-9_-]+ (got ${typeof raw.name === "string" ? `"${raw.name}"` : "nothing"})`);
  if (raw.region === undefined) throw new CodedError("USAGE", "selection-save needs --region x0,y0,z0,x1,y1,z1");
  const region = parseRegion6(raw.region, "--region");
  const note = typeof raw.note === "string" ? raw.note : undefined;
  return { name, region, note };
}
