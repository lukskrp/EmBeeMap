// Mutating ops: cut / set-field / move / delete. Same rules as the store:
// cut uses contact-free through-cut with tint/src fixups, moves never block,
// deletes clean up group membership, everything re-validates via commitChange.
import { cutBrushPieces, cutRectFromDraft, type CutMode, type CutPlane } from "../../../src/lib/clip";
import { brushBBox, translateBrush, unionBBox, type V3 } from "../../../src/lib/gizmo";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays, resolveBrushIndex, resolveEntity } from "./common";

function snap(v: number): number {
  return Math.round(v / 8) * 8;
}

export function cutBrushOp(proj: LoadedProject, a: {
  at: V3; radius?: number; plane: string; rect: [number, number, number, number]; mode: string;
}): Record<string, unknown> {
  const plane = a.plane as CutPlane;
  if (plane !== "xy" && plane !== "xz" && plane !== "yz") {
    throw new CodedError("USAGE", `cut --plane must be xy, xz, or yz (got "${a.plane}")`);
  }
  const mode = a.mode as CutMode;
  if (mode !== "in" && mode !== "out") {
    throw new CodedError("USAGE", `cut --mode must be in or out (got "${a.mode}")`);
  }
  const [u0, v0, u1, v1] = a.rect;
  const [sx, sy, sz] = plane === "xy" ? [u0, v0, 0] : plane === "xz" ? [u0, 0, v0] : [0, u0, v0];
  const [cx, cy, cz] = plane === "xy" ? [u1, v1, 0] : plane === "xz" ? [u1, 0, v1] : [0, u1, v1];
  const rect = cutRectFromDraft(plane, [sx, sy, sz], [cx, cy, cz], snap);
  if (!rect) throw new CodedError("VALIDATION", "refused: cut rect is degenerate (min 8x8 after 8-snapping)");
  const { tint, src } = normalizeEditorArrays(proj.file);
  const index = resolveBrushIndex(proj.file.mapDoc.worldBrushes, a.at, a.radius ?? 64);
  const brush = proj.file.mapDoc.worldBrushes[index];
  if (!brush) throw new CodedError("USAGE", `no world brush at index ${index}`);
  const pieces = cutBrushPieces(brush, rect, mode);
  if (pieces.length === 0) {
    throw new CodedError("VALIDATION", "refused: cut blocked (rect misses, covers all of an Out cut, or the brush is rotated)");
  }
  proj.file.mapDoc.worldBrushes.splice(index, 1, ...pieces);
  tint.splice(index, 1, ...pieces.map(() => null));
  src.splice(index, 1, ...pieces.map(() => null));
  const bb = unionBBox(pieces);
  return {
    kind: "cut", kept: pieces.length, mode, plane,
    bbox: bb ? { min: [...bb.min] as V3, max: [...bb.max] as V3 } : null,
  };
}

export function setFieldOp(proj: LoadedProject, a: {
  id?: string; targetname?: string; key: string; value?: string; remove?: boolean;
}): Record<string, unknown> {
  if (!a.key) throw new CodedError("USAGE", "--key is required");
  if (a.remove && a.value !== undefined) throw new CodedError("USAGE", "pick one: --value <v> or --delete");
  if (!a.remove && a.value === undefined) throw new CodedError("USAGE", "--value <v> is required (or --delete to clear the key)");
  const e = resolveEntity(proj.file.mapDoc.entities, { id: a.id, targetname: a.targetname });
  if (a.remove || a.value === "") {
    delete e.fields[a.key];
    if (a.key === "origin") e.origin = [0, 0, 0];
  } else {
    const v = a.value as string;
    e.fields[a.key] = v;
    if (a.key === "origin") {
      const parts = v.trim().split(/\s+/).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new CodedError("USAGE", `origin must be "x y z" numbers, got "${v}"`);
      }
      e.origin = [Math.round(parts[0]), Math.round(parts[1]), Math.round(parts[2])];
    }
  }
  return { kind: "set-field", id: e.id, classname: e.classname, key: a.key, value: a.remove ? null : a.value };
}

export function moveBrushOp(proj: LoadedProject, a: {
  at: V3; radius?: number; by: [number, number, number];
}): Record<string, unknown> {
  const index = resolveBrushIndex(proj.file.mapDoc.worldBrushes, a.at, a.radius ?? 64);
  const before = brushBBox(proj.file.mapDoc.worldBrushes[index]);
  const d: V3 = [Math.round(a.by[0]), Math.round(a.by[1]), Math.round(a.by[2])];
  proj.file.mapDoc.worldBrushes[index] = translateBrush(proj.file.mapDoc.worldBrushes[index], d);
  const after = brushBBox(proj.file.mapDoc.worldBrushes[index]);
  return {
    kind: "move",
    from: before ? { min: [...before.min] as V3, max: [...before.max] as V3 } : null,
    to: after ? { min: [...after.min] as V3, max: [...after.max] as V3 } : null,
  };
}

export function deleteBrushOp(proj: LoadedProject, a: {
  at: V3; radius?: number;
}): Record<string, unknown> {
  const { tint, src } = normalizeEditorArrays(proj.file);
  const index = resolveBrushIndex(proj.file.mapDoc.worldBrushes, a.at, a.radius ?? 64);
  const [removed] = proj.file.mapDoc.worldBrushes.splice(index, 1);
  tint.splice(index, 1);
  src.splice(index, 1);
  const bb = removed ? brushBBox(removed) : null;
  return { kind: "delete-brush", removedBrushes: 1, bbox: bb ? { min: [...bb.min] as V3, max: [...bb.max] as V3 } : null };
}

export function deleteEntityOp(proj: LoadedProject, a: { id?: string; targetname?: string }): Record<string, unknown> {
  const e = resolveEntity(proj.file.mapDoc.entities, a);
  proj.file.mapDoc.entities = proj.file.mapDoc.entities.filter((x) => x.id !== e.id);
  const groups = proj.file.editor?.groups;
  let groupsCleaned = 0;
  if (groups) {
    for (const g of groups) {
      const before = g.memberIds.length;
      g.memberIds = g.memberIds.filter((m) => m !== e.id);
      if (g.memberIds.length !== before) groupsCleaned++;
    }
  }
  return { kind: "delete-entity", id: e.id, classname: e.classname, groupsCleaned };
}
