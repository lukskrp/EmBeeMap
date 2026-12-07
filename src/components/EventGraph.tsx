// GUI workflow scripting of objective events: nodes = entities, edges = target -> targetname.
// P2: unlinked decor entities collapse into per-class count nodes (toggle to reveal),
// MiniMap, roomier auto-layout, double-click a node to jump the 3D camera to it.
import { useMemo, useState } from "react";
import { ReactFlow, Background, Controls, MiniMap, type Node, type Edge } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useProject } from "../store";
import { getEntityDef } from "../lib/registry";
import type { Brush, EntityInstance } from "../types/entities";

const COL: Record<string, number> = {
  trigger: 0, func: 0, npc: 0, capture: 0, timer: 0,
  logic: 220, script: 220, fx: 220,
  objective: 440, decomplete: 440, radar: 440, item: 440,
  dest: 660, path: 660, marker: 660, end: 880
};

/** Workflow verbs stay visible even unlinked; decor (spawns, lights, models…) collapses. */
const ALWAYS_SHOW = new Set(["trigger", "func", "objective", "decomplete", "radar", "end", "item", "func", "capture", "timer", "logic", "script", "npc", "dest", "path", "marker"]);

function focusPoint(e: EntityInstance): [number, number, number] | null {
  if (e.origin) return e.origin;
  const b: Brush | undefined = e.brushes?.[0];
  if (!b) return null;
  let x = 0, y = 0, z = 0, n = 0;
  for (const p of b.planes) for (const v of [p.p1, p.p2, p.p3]) { x += v[0]; y += v[1]; z += v[2]; n++; }
  return n ? [x / n, y / n, z / n] : null;
}

export default function EventGraph() {
  const mapDoc = useProject((s) => s.mapDoc);
  const selectedId = useProject((s) => s.selectedId);
  const selectedIds = useProject((s) => s.selectedIds);
  const setSelected = useProject((s) => s.setSelected);
  const toggleSelected = useProject((s) => s.toggleSelected);
  const groups = useProject((s) => s.groups);
  const selectGroup = useProject((s) => s.selectGroup);
  const requestCameraJump = useProject((s) => s.requestCameraJump);
  const [showHidden, setShowHidden] = useState(false);
  // Phase-1 groups collapse to one node each (expandable), mirroring decor collapse.
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);

  const { nodes, edges, hiddenCount, hiddenGroups } = useMemo(() => {
    const names = new Map<string, string>();
    for (const e of mapDoc.entities) if (e.fields["targetname"]) names.set(e.fields["targetname"], e.id);

    const relevant = (e: EntityInstance) => {
      if (e.fields["target"]) return true;
      const tn = e.fields["targetname"];
      // Shown only if another entity actually fires at this targetname (dangling names collapse).
      if (tn && mapDoc.entities.some((o) => o !== e && o.fields["target"] === tn)) return true;
      const role = getEntityDef(e.classname)?.graph?.role;
      if (role && ALWAYS_SHOW.has(role)) return true;
      return false;
    };

    const shown = mapDoc.entities.filter((e) => {
      const def = getEntityDef(e.classname);
      if (!def?.graph?.node && !e.fields["target"] && !e.fields["targetname"]) return false;
      return showHidden || relevant(e) || e.id === selectedId;
    });

    const hidden = mapDoc.entities.filter((e) => {
      const def = getEntityDef(e.classname);
      if (!def?.graph?.node && !e.fields["target"] && !e.fields["targetname"]) return false;
      return !showHidden && !relevant(e) && e.id !== selectedId;
    });
    const decorGroups = new Map<string, number>();
    for (const e of hidden) decorGroups.set(e.classname, (decorGroups.get(e.classname) ?? 0) + 1);

    const byCol = new Map<number, number>();
    const memberNodes = new Map<string, Node>();
    const nodes: Node[] = shown.map((e) => {
      const def = getEntityDef(e.classname);
      const role = def?.graph?.role ?? "logic";
      const col = COL[role] ?? 660;
      const row = (byCol.get(col) ?? 0) + 1;
      byCol.set(col, row);
      const side = e.fields["side"];
      const label = `${e.classname}\n${e.fields["targetname"] || e.id.slice(-4)}${e.fields["objective"] ? ` · obj ${e.fields["objective"]} S${side}` : ""}`;
      const n: Node = {
        id: e.id,
        position: { x: col, y: (row - 1) * 120 },
        data: { label },
        selected: selectedIds.includes(e.id),
        style: {
          background: side === "1" ? "#3f1d1d" : side === "2" ? "#1d2a2a" : "#1e2228",
          border: `2px solid ${selectedIds.includes(e.id) ? "#60a5fa" : side === "1" ? "#ef4444" : side === "2" ? "#3b82f6" : "#6b7280"}`,
          color: "#fff", fontSize: 12, whiteSpace: "pre-line", borderRadius: 8, padding: 8, width: 180
        }
      };
      memberNodes.set(e.id, n);
      return n;
    });
    let gi = 0;
    const groupBase = (byCol.get(660) ?? 0) * 120;
    for (const [cls, n] of decorGroups) {
      nodes.push({
        id: `__group_${cls}`,
        position: { x: 880, y: groupBase + gi * 64 },
        data: { label: `${n}× ${cls}\n(hidden)` },
        selectable: false, draggable: true,
        style: { background: "#14161a", border: "1px dashed #4b5563", color: "#9aa", fontSize: 11, borderRadius: 8, padding: 6, width: 180 }
      });
      gi++;
    }

    // Phase-1 user groups: collapse members (2+ visible, not expanded) into one node.
    const shownIds = new Set(shown.map((e) => e.id));
    const collapsed = new Map<string, string>(); // memberId -> groupNodeId
    const finalNodes = [...nodes];
    for (const g of groups) {
      if (expandedGroups.includes(g.id)) continue;
      const members = g.memberIds.filter((m) => shownIds.has(m));
      if (members.length < 2) continue;
      const gid = `__edbGroup_${g.id}`;
      const pts = members.map((m) => memberNodes.get(m)).filter(Boolean) as Node[];
      const cx = pts.length ? pts.reduce((a, n) => a + n.position.x, 0) / pts.length : 220;
      const cy = pts.length ? pts.reduce((a, n) => a + n.position.y, 0) / pts.length : 0;
      const gsel = members.every((m) => selectedIds.includes(m));
      finalNodes.push({
        id: gid,
        position: { x: cx, y: cy },
        data: { label: `▦ ${g.name}\n${members.length} entities (group)` },
        selected: gsel,
        style: {
          background: "#17233a", border: `2px ${gsel ? "solid #60a5fa" : "dashed #60a5fa"}`,
          color: "#fff", fontSize: 12, whiteSpace: "pre-line", borderRadius: 8, padding: 8, width: 180
        }
      });
      for (const m of members) collapsed.set(m, gid);
    }
    const liveNodes = collapsed.size
      ? finalNodes.filter((n) => !collapsed.has(n.id))
      : finalNodes;

    const edges: Edge[] = [];
    const seenEdge = new Set<string>();
    for (const e of shown) {
      const t = e.fields["target"];
      if (!t || !names.has(t)) continue;
      const src = collapsed.get(e.id) ?? e.id;
      const dst = collapsed.get(names.get(t)!) ?? names.get(t)!;
      if (src === dst) continue; // internal group link — hidden with the members
      const key = `${src}->${dst}:${t}`;
      if (seenEdge.has(key)) continue;
      seenEdge.add(key);
      edges.push({ id: key, source: src, target: dst, label: t, animated: true });
    }
    return { nodes: liveNodes, edges, hiddenCount: hidden.length, hiddenGroups: decorGroups.size };
  }, [mapDoc, selectedId, selectedIds, groups, expandedGroups, showHidden]);

  const jumpTo = (id: string) => {
    const e = mapDoc.entities.find((x) => x.id === id);
    if (!e) return;
    setSelected(id);
    const p = focusPoint(e);
    if (p) requestCameraJump(p);
  };

  const jumpToGroup = (gid: string) => {
    const g = groups.find((x) => x.id === gid);
    if (!g) return;
    selectGroup(g.id);
    const pts = g.memberIds
      .map((m) => mapDoc.entities.find((e) => e.id === m))
      .map((e) => e && focusPoint(e))
      .filter(Boolean) as [number, number, number][];
    if (pts.length) {
      const c: [number, number, number] = [
        pts.reduce((a, p) => a + p[0], 0) / pts.length,
        pts.reduce((a, p) => a + p[1], 0) / pts.length,
        pts.reduce((a, p) => a + p[2], 0) / pts.length
      ];
      requestCameraJump(c);
    }
  };

  const isGroupNode = (id: string) => id.startsWith("__edbGroup_");
  const groupIdOf = (id: string) => id.slice("__edbGroup_".length);
  const collapsedGroups = groups.filter((g) => !expandedGroups.includes(g.id) &&
    g.memberIds.filter((m) => mapDoc.entities.some((e) => e.id === m)).length >= 2);

  return (
    <div style={{ height: "100%", minHeight: 200, background: "#0b0e13", borderRadius: 8, position: "relative" }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodeClick={(ev, n) => {
          if (n.id.startsWith("__group_")) return;
          const additive = (ev as unknown as { ctrlKey?: boolean; metaKey?: boolean }).ctrlKey ||
            (ev as unknown as { metaKey?: boolean }).metaKey;
          if (isGroupNode(n.id)) {
            const gid = groupIdOf(n.id);
            if (additive) {
              const g = groups.find((x) => x.id === gid);
              if (g) for (const m of g.memberIds) toggleSelected(m, true);
            } else selectGroup(gid);
            return;
          }
          if (additive) toggleSelected(n.id, true);
          else setSelected(n.id);
        }}
        onNodeDoubleClick={(_, n) => {
          if (n.id.startsWith("__group_")) return;
          if (isGroupNode(n.id)) {
            const gid = groupIdOf(n.id);
            setExpandedGroups((p) => p.includes(gid) ? p : [...p, gid]);
            jumpToGroup(gid);
            return;
          }
          jumpTo(n.id);
        }}
        onPaneClick={() => setSelected(null)}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.2}
        proOptions={{ hideAttribution: true }}
      >
        <Background color="#2a2f37" />
        <MiniMap pannable zoomable style={{ background: "#14161a", width: 120, height: 80 }} />
        {/* top-left: the bottom-left corner is taken by the collapse notice below */}
        <Controls position="top-left" />
      </ReactFlow>
      <div style={{ position: "absolute", right: 8, top: 8, display: "flex", gap: 6 }}>
        <button
          className={showHidden ? "" : "secondary"}
          style={{ fontSize: 11 }}
          title="Decor entities (spawns, lights, models) without links are collapsed by default"
          onClick={() => setShowHidden((v) => !v)}
        >
          {showHidden ? "hide decor" : `show decor (${hiddenCount})`}
        </button>
      </div>
      {(collapsedGroups.length > 0 || expandedGroups.length > 0) && (
        <div style={{ position: "absolute", left: "50%", transform: "translateX(-50%)", bottom: 8, display: "flex", gap: 4, flexWrap: "wrap", maxWidth: "60%", justifyContent: "center" }}>
          {collapsedGroups.map((g) => (
            <button key={g.id} className="secondary" style={{ fontSize: 11 }} title="expand group into member nodes" onClick={() => setExpandedGroups((p) => [...p, g.id])}>
              ▦ {g.name} +
            </button>
          ))}
          {expandedGroups.map((gid) => {
            const g = groups.find((x) => x.id === gid);
            if (!g) return null;
            return (
              <button key={gid} style={{ fontSize: 11 }} title="collapse group into one node" onClick={() => setExpandedGroups((p) => p.filter((x) => x !== gid))}>
                ▦ {g.name} −
              </button>
            );
          })}
        </div>
      )}
      {hiddenGroups > 0 && !showHidden && (
        <div style={{ position: "absolute", left: 8, bottom: 8, fontSize: 11, color: "#9aa" }}>
          {hiddenCount} decor entities collapsed in {hiddenGroups} group{hiddenGroups === 1 ? "" : "s"} — double-click a node to fly the camera to it
        </div>
      )}
    </div>
  );
}
