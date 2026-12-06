// Read-only entity query + target cross-reference (pure op).
// Finding/understanding for gameplay wiring: filter point entities and brush
// entities by classname/targetname/id/side/region/search, and trace the
// targetname graph both ways. Link keys are target, target2, ... (target\d*):
// identity is fields.targetname. Dangling refs are reported, never resolved.
import { brushBBox, type V3 } from "../../../src/lib/gizmo";
import type { EntityInstance } from "../../../src/types/entities";
import type { LoadedProject } from "../project";
import { CodedError } from "../envelope";
import { normalizeEditorArrays } from "./common";

export interface EntityQueryArgs {
  classname?: string;
  targetname?: string;
  id?: string;
  side?: 1 | 2;
  region?: { min: V3; max: V3 };
  search?: string;
  xref?: string;
  limit?: number;
}

export interface EntityTargetLink {
  key: string;
  value: string;
  resolvedId: string | null;
}

export interface EntityMatch {
  id: string;
  classname: string;
  origin: V3;
  side: 1 | 2 | null;
  targetname: string | null;
  targets: EntityTargetLink[];
  hasBrushes: boolean;
  bbox: { min: V3; max: V3 } | null;
  fields: Record<string, string>;
}

const LINK_KEY = /^target\d*$/;

function linkTargets(e: EntityInstance): { key: string; value: string }[] {
  return Object.entries(e.fields ?? {})
    .filter(([k, v]) => LINK_KEY.test(k) && typeof v === "string" && v !== "")
    .map(([k, v]) => ({ key: k, value: v as string }));
}

/** Side from classname (siegeteam1/2) else side/sim_side fields. Null when neutral. */
export function entitySide(e: EntityInstance): 1 | 2 | null {
  const m = /siegeteam([12])/.exec(e.classname);
  if (m) return (Number(m[1]) === 1 ? 1 : 2) as 1 | 2;
  for (const k of ["side", "sim_side"]) {
    const v = e.fields?.[k];
    if (v === "1" || v === "2") return (Number(v) === 1 ? 1 : 2) as 1 | 2;
  }
  return null;
}

function entityBBox(e: EntityInstance): { min: V3; max: V3 } | null {
  if (!e.brushes?.length) return null;
  let min: V3 | null = null;
  let max: V3 | null = null;
  for (const b of e.brushes) {
    const bb = brushBBox(b);
    if (!bb) continue;
    if (!min || !max) {
      min = [...bb.min] as V3;
      max = [...bb.max] as V3;
    } else {
      min = [Math.min(min[0], bb.min[0]), Math.min(min[1], bb.min[1]), Math.min(min[2], bb.min[2])];
      max = [Math.max(max[0], bb.max[0]), Math.max(max[1], bb.max[1]), Math.max(max[2], bb.max[2])];
    }
  }
  return min && max ? { min, max } : null;
}

function toMatch(e: EntityInstance, resolve: (v: string) => EntityInstance | undefined): EntityMatch {
  const origin: V3 = e.origin ?? [0, 0, 0];
  return {
    id: e.id,
    classname: e.classname,
    origin: [...origin] as V3,
    side: entitySide(e),
    targetname: e.fields?.["targetname"] ?? null,
    targets: linkTargets(e).map((t) => ({ ...t, resolvedId: resolve(t.value)?.id ?? null })),
    hasBrushes: (e.brushes?.length ?? 0) > 0,
    bbox: entityBBox(e),
    fields: { ...(e.fields ?? {}) },
  };
}

export function entityQueryOp(proj: LoadedProject, a: EntityQueryArgs): Record<string, unknown> {
  const classname = a.classname?.trim() || undefined;
  if (a.classname !== undefined && !classname) throw new CodedError("USAGE", "--classname must be a non-empty filter");
  const targetname = a.targetname?.trim() || undefined;
  if (a.targetname !== undefined && !targetname) throw new CodedError("USAGE", "--targetname must be a non-empty filter");
  const id = a.id?.trim() || undefined;
  if (a.id !== undefined && !id) throw new CodedError("USAGE", "--id must be a non-empty filter");
  const search = a.search?.trim().toLowerCase() || undefined;
  if (a.search !== undefined && !search) throw new CodedError("USAGE", "--search must be a non-empty filter");
  const xref = a.xref?.trim() || undefined;
  if (a.xref !== undefined && !xref) throw new CodedError("USAGE", "--xref must be a targetname or entity id");
  if (a.region) {
    const { min, max } = a.region;
    if (!(min[0] <= max[0] && min[1] <= max[1] && min[2] <= max[2])) {
      throw new CodedError("USAGE", "--region min must be below max in every axis");
    }
    for (const v of [...min, ...max]) {
      if (!Number.isFinite(v)) throw new CodedError("USAGE", "--region must be six finite numbers");
    }
  }
  const limit = a.limit ?? 200;
  if (!Number.isInteger(limit) || limit < 1 || limit > 5000) {
    throw new CodedError("USAGE", `--limit must be 1..5000 (got ${a.limit})`);
  }
  normalizeEditorArrays(proj.file);
  const entities = proj.file.mapDoc.entities;
  const byId = new Map(entities.map((e) => [e.id, e]));
  const byTarget = new Map<string, EntityInstance[]>();
  for (const e of entities) {
    const t = e.fields?.["targetname"];
    if (t) {
      const list = byTarget.get(t) ?? [];
      list.push(e);
      byTarget.set(t, list);
    }
  }
  const resolve = (v: string): EntityInstance | undefined => byId.get(v) ?? byTarget.get(v)?.[0];

  // Global census (all entities) — always full, never capped.
  const census: Record<string, number> = {};
  for (const e of entities) census[e.classname] = (census[e.classname] ?? 0) + 1;

  const hasSelector =
    classname !== undefined || targetname !== undefined || id !== undefined ||
    a.side !== undefined || a.region !== undefined || search !== undefined;
  let pool = entities;
  if (xref !== undefined && !hasSelector) {
    // Bare xref: focus the bearers + everything pointing at the name.
    const bearers = new Set<EntityInstance>();
    const direct = byId.get(xref);
    if (direct) bearers.add(direct);
    for (const e of byTarget.get(xref) ?? []) bearers.add(e);
    const incoming = entities.filter((e) => linkTargets(e).some((t) => t.value === xref));
    pool = [...new Set([...bearers, ...incoming])];
  }
  const matches: EntityMatch[] = [];
  let matchingEntities = 0;
  for (const e of pool) {
    if (classname !== undefined && !e.classname.toLowerCase().includes(classname.toLowerCase())) continue;
    if (targetname !== undefined && e.fields?.["targetname"] !== targetname) continue;
    if (id !== undefined && e.id !== id) continue;
    if (a.side !== undefined && entitySide(e) !== a.side) continue;
    if (a.region) {
      const { min, max } = a.region;
      const o: V3 = e.origin ?? [0, 0, 0];
      const originInside = o[0] >= min[0] && o[0] <= max[0] && o[1] >= min[1] && o[1] <= max[1] && o[2] >= min[2] && o[2] <= max[2];
      const bb = entityBBox(e);
      // Brush entities (e.g. triggers) sit at the world origin: judge them by
      // their brush bbox, never by the 0,0,0 point.
      const brushesOverlap =
        bb !== null &&
        bb.min[0] <= max[0] && bb.max[0] >= min[0] &&
        bb.min[1] <= max[1] && bb.max[1] >= min[1] &&
        bb.min[2] <= max[2] && bb.max[2] >= min[2];
      if (!originInside && !brushesOverlap) continue;
    }
    if (search !== undefined) {
      const hay = [e.id, e.classname, e.fields?.["targetname"] ?? "", ...Object.values(e.fields ?? {})]
        .join(" ").toLowerCase();
      if (!hay.includes(search)) continue;
    }
    matchingEntities++;
    if (matches.length < limit) matches.push(toMatch(e, resolve));
  }

  let xrefOut: Record<string, unknown> | null = null;
  if (xref !== undefined) {
    const bearers: EntityInstance[] = [];
    const direct = byId.get(xref);
    if (direct) bearers.push(direct);
    for (const e of byTarget.get(xref) ?? []) {
      if (!bearers.includes(e)) bearers.push(e);
    }
    const incoming = entities
      .filter((e) => linkTargets(e).some((t) => t.value === xref))
      .map((e) => {
        const via = linkTargets(e).filter((t) => t.value === xref).map((t) => t.key);
        const m = toMatch(e, resolve);
        return { ...m, via };
      });
    const outgoing = bearers.flatMap((b) =>
      linkTargets(b).map((t) => ({
        fromId: b.id,
        key: t.key,
        value: t.value,
        resolvedId: resolve(t.value)?.id ?? null,
      }))
    );
    xrefOut = {
      name: xref,
      bearers: bearers.slice(0, limit).map((e) => toMatch(e, resolve)),
      incoming: incoming.slice(0, limit),
      outgoing: outgoing.slice(0, limit),
      truncated: bearers.length > limit || incoming.length > limit || outgoing.length > limit,
    };
  }

  return {
    kind: "entity-query",
    totalEntities: entities.length,
    matchingEntities,
    truncated: matches.length < matchingEntities,
    census,
    matches,
    xref: xrefOut,
  };
}
