// One-click validation fixes: pure doc transforms (no store, no DOM), so the
// Issues list, headless consumers, and unit tests share the same code path.
// The store wraps each application in one journaled set() — every fix undoes.
import type { MapDoc } from "../types/entities";
import type { Preset } from "../types/presets";
import { buildPlacedEntity } from "./palette";
import { deleteWaypointNode, nextWaypointId, toggleWaypointLink } from "./waypoints";
import type { IssueFix } from "./validation";

export interface FixSnapshot {
  mapDoc: MapDoc;
  presets: Preset[];
}

export type FixResult =
  | { ok: true; snapshot: FixSnapshot; applied: string }
  | { ok: false; error: string };

const err = (error: string): FixResult => ({ ok: false, error });

/** Spawn row layout for top-up fixes: continues the existing row, else starts at -600. */
function spawnRow(existing: number[], count: number, y: number): [number, number, number][] {
  const xs = [...existing].sort((a, b) => a - b);
  const startX = xs.length ? xs[xs.length - 1] + 40 : -600;
  return Array.from({ length: count }, (_, k) => [startX + k * 40, y, 8] as [number, number, number]);
}

export function applyValidationFix(
  snap: FixSnapshot,
  fix: IssueFix,
  opts: { paintTexture?: string | null } = {}
): FixResult {
  const paint = (opts.paintTexture ?? "").trim();
  switch (fix.kind) {
    case "add-intermission": {
      const inst = buildPlacedEntity("info_player_intermission", [0, -400, 64]);
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, entities: [...snap.mapDoc.entities, inst] }, presets: snap.presets },
        applied: "added info_player_intermission at 0 -400 64",
      };
    }
    case "top-up-spawns": {
      const side = String(fix.payload["side"] ?? "");
      const want = Number(fix.payload["want"] ?? 16);
      const classname = side === "1" ? "info_player_siegeteam1" : side === "2" ? "info_player_siegeteam2" : "";
      if (!classname || !Number.isInteger(want) || want < 1) return err(`bad top-up-spawns payload`);
      const y = side === "1" ? -440 : 440;
      const have = snap.mapDoc.entities.filter(
        (e) => e.classname === classname || e.classname === `${classname}_authentic`
      );
      const need = Math.max(0, want - have.length);
      if (need === 0) return err(`Team ${side} already has ${have.length} spawns (want ${want}) — nothing to add`);
      const origins = spawnRow(have.map((e) => e.origin?.[0] ?? -600), need, y);
      const added = origins.map((o) => buildPlacedEntity(classname, o));
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, entities: [...snap.mapDoc.entities, ...added] }, presets: snap.presets },
        applied: `added ${need} Team ${side} spawn(s) in a row at y=${y} — reposition with Move`,
      };
    }
    case "clear-target": {
      const id = String(fix.payload["entityId"] ?? "");
      const idx = snap.mapDoc.entities.findIndex((e) => e.id === id);
      if (idx < 0) return err(`entity ${id || "(missing id)"} is gone — nothing to clear`);
      const e = snap.mapDoc.entities[idx];
      if (!e.fields["target"]) return err(`${e.classname} ${id} no longer has a target — nothing to clear`);
      const target = e.fields["target"];
      const fields = { ...e.fields };
      delete fields["target"];
      const next = snap.mapDoc.entities.map((x, i) => (i === idx ? { ...x, fields } : x));
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, entities: next }, presets: snap.presets },
        applied: `cleared dangling target "${target}" from ${e.classname} ${id}`,
      };
    }
    case "repoint-faces": {
      const from = String(fix.payload["from"] ?? "");
      if (!from) return err("bad repoint-faces payload");
      if (!paint) return err("arm a paint texture first (Textures tab) — the fix re-points to it");
      let n = 0;
      const repoint = (tex: string) => {
        if (tex === from) { n++; return paint; }
        return tex;
      };
      const mapDoc: MapDoc = {
        ...snap.mapDoc,
        worldBrushes: snap.mapDoc.worldBrushes.map((b) => ({
          ...b,
          planes: b.planes.map((p) => (p.texture === from ? { ...p, texture: repoint(p.texture) } : p)),
        })),
        worldPatches: (snap.mapDoc.worldPatches ?? []).map((p) => (p.shader === from ? { ...p, shader: repoint(p.shader) } : p)),
        entities: snap.mapDoc.entities.map((e) => ({
          ...e,
          brushes: e.brushes?.map((b) => ({
            ...b,
            planes: b.planes.map((p) => (p.texture === from ? { ...p, texture: repoint(p.texture) } : p)),
          })),
          patches: e.patches?.map((p) => (p.shader === from ? { ...p, shader: repoint(p.shader) } : p)),
        })),
      };
      if (n === 0) return err(`no faces left with "${from}" — already fixed`);
      return { ok: true, snapshot: { mapDoc, presets: snap.presets }, applied: `re-pointed ${n} face(s): "${from}" → "${paint}"` };
    }
    case "retrigger-faces": {
      const id = String(fix.payload["entityId"] ?? "");
      const idx = snap.mapDoc.entities.findIndex((e) => e.id === id);
      if (idx < 0) return err(`entity ${id || "(missing id)"} is gone — nothing to repaint`);
      let n = 0;
      const e = snap.mapDoc.entities[idx];
      const brushes = e.brushes?.map((b) => ({
        ...b,
        planes: b.planes.map((p) => {
          if (p.texture === "system/trigger") return p;
          n++;
          return { ...p, texture: "system/trigger" };
        }),
      }));
      if (n === 0) return err(`${e.classname} ${id} already fully system/trigger — nothing to repaint`);
      const next = snap.mapDoc.entities.map((x, i) => (i === idx ? { ...x, brushes } : x));
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, entities: next }, presets: snap.presets },
        applied: `repainted ${n} face(s) system/trigger on ${e.classname} ${id}`,
      };
    }
    case "repoint-preset": {
      const pid = String(fix.payload["presetId"] ?? "");
      const from = String(fix.payload["from"] ?? "");
      if (!pid || !from) return err("bad repoint-preset payload");
      if (!paint) return err("arm a paint texture first (Textures tab) — the fix re-points to it");
      const idx = snap.presets.findIndex((p) => p.id === pid);
      if (idx < 0) return err(`preset is gone — nothing to re-point`);
      const p = snap.presets[idx];
      if (!p.textures.includes(from)) return err(`preset "${p.name}" no longer uses "${from}" — already fixed`);
      const next = snap.presets.map((x, i) =>
        i === idx ? { ...x, textures: x.textures.map((t) => (t === from ? paint : t)) } : x
      );
      return {
        ok: true,
        snapshot: { mapDoc: snap.mapDoc, presets: next },
        applied: `preset "${p.name}": "${from}" → "${paint}"`,
      };
    }
    case "waypoint-link-nearest": {
      const from = String(fix.payload["from"] ?? "");
      const to = String(fix.payload["to"] ?? "");
      if (!from || !to) return err("bad waypoint-link-nearest payload");
      const nodes = snap.mapDoc.waypoints?.nodes ?? [];
      if (!nodes.some((n) => n.id === from)) return err(`waypoint ${from} is gone — nothing to link`);
      if (!nodes.some((n) => n.id === to)) return err(`waypoint ${to} is gone — nothing to link`);
      if (nodes.find((n) => n.id === from)?.links.some((l) => l.to === to)) {
        return err(`${from} ↔ ${to} is already linked — nothing to do`);
      }
      const next = toggleWaypointLink(nodes, from, to, false);
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, waypoints: { nodes: next } }, presets: snap.presets },
        applied: `linked ${from} ↔ ${to} (mutual)`,
      };
    }
    case "waypoint-split-edge": {
      const a = String(fix.payload["a"] ?? "");
      const b = String(fix.payload["b"] ?? "");
      if (!a || !b) return err("bad waypoint-split-edge payload");
      const nodes = snap.mapDoc.waypoints?.nodes ?? [];
      const na = nodes.find((n) => n.id === a);
      const nb = nodes.find((n) => n.id === b);
      if (!na || !nb) return err(`waypoint ${!na ? a : b} is gone — nothing to split`);
      if (!na.links.some((l) => l.to === b)) return err(`${a} → ${b} is no longer linked — nothing to split`);
      const s8 = (v: number): number => Math.round(v / 8) * 8;
      const mid: [number, number, number] = [
        s8((na.pos[0] + nb.pos[0]) / 2),
        s8((na.pos[1] + nb.pos[1]) / 2),
        s8((na.pos[2] + nb.pos[2]) / 2),
      ];
      const id = nextWaypointId(nodes);
      const next = nodes.map((n) => {
        if (n.id === a) return { ...n, links: [...n.links.filter((l) => l.to !== b), { to: id, forceJump: false }] };
        if (n.id === b) return { ...n, links: [...n.links.filter((l) => l.to !== a), { to: id, forceJump: false }] };
        return n;
      });
      next.push({ id, pos: mid, flags: 0, weight: 0, links: [{ to: a, forceJump: false }, { to: b, forceJump: false }] });
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, waypoints: { nodes: next } }, presets: snap.presets },
        applied: `inserted ${id} midway and rewired ${a} → ${id} → ${b}`,
      };
    }
    case "waypoint-delete-node": {
      const id = String(fix.payload["id"] ?? "");
      if (!id) return err("bad waypoint-delete-node payload");
      const nodes = snap.mapDoc.waypoints?.nodes ?? [];
      if (!nodes.some((n) => n.id === id)) return err(`waypoint ${id} is gone — nothing to delete`);
      return {
        ok: true,
        snapshot: { mapDoc: { ...snap.mapDoc, waypoints: { nodes: deleteWaypointNode(nodes, id) } }, presets: snap.presets },
        applied: `deleted waypoint ${id} (dangling links pruned)`,
      };
    }
    default:
      return err(`unknown fix kind "${(fix as { kind: string }).kind}"`);
  }
}
