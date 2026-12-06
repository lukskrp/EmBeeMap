// Placing ops: brick / glass / kit / single entity. Mirror the store's rules
// exactly (contact snap + overlap block unless --allow-overlaps, yaw stops,
// tint/src parity, kit stem+group) so headless drops behave like UI drops.
import { brickDef, BRICK_DEFS, buildBrickBrushes, type BrickDef } from "../../../src/lib/bricks";
import { buildGlassEntity, glassDef, GLASS_DEFS, type GlassDef } from "../../../src/lib/glass";
import { buildKit, kitBase, uniqueStem, KIT_DEFS, type KitId } from "../../../src/lib/kits";
import { buildPlacedEntity, isNpcClassname, npcDropFields } from "../../../src/lib/palette";
import { unionContact, snapShift, brushContactBox, type ContactBox } from "../../../src/lib/contact";
import { brushesOverlap } from "../../../src/lib/overlap";
import { translateBrush, unionBBox, type V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normYaw, normalizeEditorArrays, obstacleBoxesOf } from "./common";

function knownIds(list: { id: string }[], kind: string, id: string): void {
  if (!list.some((d) => d.id === id)) {
    throw new CodedError("USAGE", `unknown ${kind} "${id}" (known: ${list.map((d) => d.id).join(", ")})`);
  }
}

function contactShift(ob: { min: V3; max: V3 }[], obstacles: ContactBox[]): [number, number, number] {
  const union = unionContact(ob);
  if (!union) return [0, 0, 0];
  const s = snapShift(union, obstacles);
  return [s[0], s[1], s[2]];
}

export function placeBrickOp(proj: LoadedProject, a: {
  brick: string; at: V3; texture?: string; yaw?: number; allowOverlap: boolean;
}): Record<string, unknown> {
  knownIds(BRICK_DEFS, "brick", a.brick);
  const def: BrickDef = brickDef(a.brick);
  const yaw = normYaw(a.yaw ?? def.defaultYaw ?? 0);
  const { tint, src } = normalizeEditorArrays(proj.file);
  let brushes = buildBrickBrushes(a.at, def, a.texture ?? def.texture, yaw);
  if (!a.allowOverlap) {
    const shift = contactShift(
      brushes.map((b) => brushContactBox(b)).filter((x): x is ContactBox => !!x),
      obstacleBoxesOf(proj.file.mapDoc)
    );
    if (shift[0] || shift[1] || shift[2]) brushes = brushes.map((b) => translateBrush(b, [shift[0], shift[1], shift[2]] as V3));
    if (brushes.some((b) => proj.file.mapDoc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
      throw new CodedError("VALIDATION", "refused: overlaps existing geometry (use --allow-overlaps to place anyway)");
    }
  }
  for (const b of brushes) {
    proj.file.mapDoc.worldBrushes.push(b);
    tint.push(null);
    src.push({ brick: def.id, yaw });
  }
  const box = unionBBox(brushes);
  return {
    kind: "brick", id: def.id, count: brushes.length,
    bbox: box ? { min: [...box.min] as V3, max: [...box.max] as V3 } : null,
  };
}

export function placeGlassOp(proj: LoadedProject, a: {
  glass: string; at: V3; texture?: string; yaw?: number; allowOverlap: boolean;
}): Record<string, unknown> {
  knownIds(GLASS_DEFS, "glass", a.glass);
  const def: GlassDef = glassDef(a.glass);
  const yaw = normYaw(a.yaw ?? 0);
  normalizeEditorArrays(proj.file);
  let inst: ReturnType<typeof buildGlassEntity>;
  try {
    inst = buildGlassEntity(a.at, def, a.texture ?? def.texture, yaw);
  } catch {
    throw new CodedError("VALIDATION", "refused: degenerate glass drop");
  }
  if (!a.allowOverlap && inst.brushes?.length) {
    const shift = contactShift(
      inst.brushes.map((b) => brushContactBox(b)).filter((x): x is ContactBox => !!x),
      obstacleBoxesOf(proj.file.mapDoc)
    );
    const brushes = inst.brushes ?? [];
    if (shift[0] || shift[1] || shift[2]) {
      const d: V3 = [shift[0], shift[1], shift[2]];
      const moved = brushes.map((b) => translateBrush(b, d));
      const o: V3 = [a.at[0] + d[0], a.at[1] + d[1], a.at[2] + d[2]];
      inst = { ...inst, origin: o, fields: { ...inst.fields, origin: `${o[0]} ${o[1]} ${o[2]}` }, brushes: moved };
    }
    if (brushes.some((b) => proj.file.mapDoc.worldBrushes.some((o) => brushesOverlap(b, o)))) {
      throw new CodedError("VALIDATION", "refused: overlaps existing geometry (use --allow-overlaps to place anyway)");
    }
  }
  proj.file.mapDoc.entities.push(inst);
  return { kind: "glass", id: inst.id, classname: inst.classname, origin: inst.origin };
}

export function placeKitOp(proj: LoadedProject, a: {
  kit: string; at: V3; side: 1 | 2;
}): Record<string, unknown> {
  const ids = KIT_DEFS.map((k) => k.id);
  if (!ids.includes(a.kit as (typeof ids)[number])) {
    throw new CodedError("USAGE", `unknown kit "${a.kit}" (known: ${ids.join(", ")})`);
  }
  const kit = a.kit as KitId;
  normalizeEditorArrays(proj.file);
  const stem = uniqueStem(proj.file.mapDoc.entities, kitBase(kit));
  const { entities, groupName } = buildKit(kit, a.at, { stem, side: a.side });
  const groups = proj.file.editor?.groups ?? [];
  let n = groups.length + 1;
  let gid = `g_cli${n}`;
  const taken = new Set(groups.map((g) => g.id));
  while (taken.has(gid)) { n += 1; gid = `g_cli${n}`; }
  proj.file.mapDoc.entities.push(...entities);
  groups.push({ id: gid, name: groupName, memberIds: entities.map((e) => e.id) });
  if (proj.file.editor) proj.file.editor.groups = groups;
  else proj.file.editor = { groups };
  return { kind: "kit", id: kit, stem, group: gid, groupName, ids: entities.map((e) => e.id) };
}

export function placeEntityOp(proj: LoadedProject, a: {
  classname: string; at: V3; set: Record<string, string>; side: 1 | 2; npcBehavior: string;
}): Record<string, unknown> {
  normalizeEditorArrays(proj.file);
  const base = isNpcClassname(a.classname) ? npcDropFields(a.side, a.npcBehavior) : {};
  const inst = buildPlacedEntity(a.classname, a.at, { ...base, ...a.set });
  proj.file.mapDoc.entities.push(inst);
  return { kind: "entity", id: inst.id, classname: inst.classname, origin: inst.origin };
}
