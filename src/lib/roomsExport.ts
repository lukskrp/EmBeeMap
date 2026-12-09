// B4 room diagram export: top-down SVG/PNG (white bg, black walls, pastel
// room fills, names, door diamonds) for sharing/feedback outside the editor.
// One shared layout (world → px) feeds both the SVG string builder and the
// Canvas2D painter so the two outputs always agree.
import type { MapDoc } from "../types/entities";
import { INCHES_PER_M, ROOM_COLORS, type DoorGap, type Room, type RoomRect, type RoomScan } from "./rooms";

export interface DiagramGeom {
  width: number;
  height: number;
  /** px per world unit. */
  scale: number;
  bounds: RoomRect;
  rooms: Room[];
  doors: DoorGap[];
  walls: RoomRect[];
  mapName: string;
  step: number;
  eyeZ: number;
}

export const diagramCss = (n: number): string => `#${n.toString(16).padStart(6, "0")}`;
export const SKETCH_INK_CSS = "#1f2937";

const esc = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Fit rooms + walls + doors into pxWidth, Y-flipped (north up). */
export function diagramLayout(mapDoc: MapDoc, scan: RoomScan, pxWidth = 1600): DiagramGeom {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const eat = (r: RoomRect) => {
    minX = Math.min(minX, r.minX); minY = Math.min(minY, r.minY);
    maxX = Math.max(maxX, r.maxX); maxY = Math.max(maxY, r.maxY);
  };
  for (const r of scan.rooms) eat(r.bbox);
  for (const w of scan.walls) eat(w);
  for (const d of scan.doors) eat({ minX: d.cx - d.w / 2, minY: d.cy - d.h / 2, maxX: d.cx + d.w / 2, maxY: d.cy + d.h / 2 });
  if (!Number.isFinite(minX)) { minX = -512; minY = -512; maxX = 512; maxY = 512; }
  const pad = 128;
  minX -= pad; minY -= pad; maxX += pad; maxY += pad;
  const scale = pxWidth / (maxX - minX);
  const height = Math.round((maxY - minY) * scale);
  const bounds = { minX, minY, maxX, maxY };
  return {
    width: pxWidth, height, scale, bounds,
    rooms: scan.rooms, doors: scan.doors, walls: scan.walls,
    mapName: mapDoc.mapName || "mymap", step: scan.step, eyeZ: scan.eyeZ,
  };
}

const m1 = (u: number): string => (u / INCHES_PER_M).toFixed(1);

export function roomDiagramSvg(mapDoc: MapDoc, scan: RoomScan, pxWidth = 1600): string {
  const L = diagramLayout(mapDoc, scan, pxWidth);
  const X = (x: number): number => Math.round((x - L.bounds.minX) * L.scale * 10) / 10;
  const Y = (y: number): number => Math.round((L.bounds.maxY - y) * L.scale * 10) / 10;
  const W = (w: number): number => Math.round(w * L.scale * 10) / 10;
  const out: string[] = [];
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${L.width}" height="${L.height}" viewBox="0 0 ${L.width} ${L.height}" font-family="system-ui, sans-serif">`);
  out.push(`<rect x="0" y="0" width="${L.width}" height="${L.height}" fill="#ffffff"/>`);
  for (const w of L.walls) {
    out.push(`<rect x="${X(w.minX)}" y="${Y(w.maxY)}" width="${W(w.maxX - w.minX)}" height="${W(w.maxY - w.minY)}" fill="#000000"/>`);
  }
  L.rooms.forEach((r, i) => {
    const fill = diagramCss(ROOM_COLORS[i % ROOM_COLORS.length]);
    for (const q of r.quads) {
      out.push(`<rect x="${X(q.x0)}" y="${Y(q.y1)}" width="${W(q.x1 - q.x0)}" height="${W(q.y1 - q.y0)}" fill="${fill}" stroke="${SKETCH_INK_CSS}" stroke-width="0.5"/>`);
    }
  });
  for (const d of L.doors) {
    const s = Math.max(d.w, d.h, 32) * 0.35 * L.scale;
    const cx = X(d.cx), cy = Y(d.cy);
    out.push(`<polygon points="${cx},${cy - s} ${cx + s},${cy} ${cx},${cy + s} ${cx - s},${cy}" fill="${SKETCH_INK_CSS}"><title>door</title></polygon>`);
  }
  const fs = Math.max(11, Math.round(pxWidth / 110));
  L.rooms.forEach((r) => {
    const cx = X(r.cx), cy = Y(r.cy);
    out.push(`<text x="${cx}" y="${cy - fs * 0.2}" text-anchor="middle" font-size="${fs}" font-weight="bold" fill="#111111">${esc(r.name)}</text>`);
    out.push(`<text x="${cx}" y="${cy + fs}" text-anchor="middle" font-size="${Math.round(fs * 0.75)}" fill="#444444">${esc(`${Math.round(r.areaU2)}u² (~${r.areaM2.toFixed(0)}m²)`)}</text>`);
  });
  // Title + scale bar.
  out.push(`<text x="16" y="28" font-size="20" font-weight="bold" fill="#111111">${esc(`${L.mapName} — room diagram`)}</text>`);
  out.push(`<text x="16" y="48" font-size="12" fill="#555555">${esc(`${L.rooms.length} rooms, ${L.doors.length} doors · slice z=${L.eyeZ} · grid ${L.step}u`)}</text>`);
  const barU = 512, barPx = Math.round(barU * L.scale);
  const by = L.height - 24;
  out.push(`<line x1="16" y1="${by}" x2="${16 + barPx}" y2="${by}" stroke="#111111" stroke-width="3"/>`);
  out.push(`<text x="16" y="${by - 8}" font-size="12" fill="#111111">${barU}u (~${m1(barU)}m)</text>`);
  out.push(`</svg>`);
  return out.join("\n");
}

/** Paint the same diagram onto a 2D canvas (for the PNG download). */
export function paintRoomDiagram(ctx: CanvasRenderingContext2D, L: DiagramGeom): void {
  const X = (x: number): number => (x - L.bounds.minX) * L.scale;
  const Y = (y: number): number => (L.bounds.maxY - y) * L.scale;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, L.width, L.height);
  ctx.fillStyle = "#000000";
  for (const w of L.walls) ctx.fillRect(X(w.minX), Y(w.maxY), (w.maxX - w.minX) * L.scale, (w.maxY - w.minY) * L.scale);
  L.rooms.forEach((r, i) => {
    ctx.fillStyle = diagramCss(ROOM_COLORS[i % ROOM_COLORS.length]);
    ctx.strokeStyle = SKETCH_INK_CSS;
    ctx.lineWidth = 0.5;
    for (const q of r.quads) {
      const x = X(q.x0), y = Y(q.y1), w = (q.x1 - q.x0) * L.scale, h = (q.y1 - q.y0) * L.scale;
      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);
    }
  });
  ctx.fillStyle = SKETCH_INK_CSS;
  for (const d of L.doors) {
    const s = Math.max(d.w, d.h, 32) * 0.35 * L.scale;
    const cx = X(d.cx), cy = Y(d.cy);
    ctx.beginPath();
    ctx.moveTo(cx, cy - s); ctx.lineTo(cx + s, cy); ctx.lineTo(cx, cy + s); ctx.lineTo(cx - s, cy);
    ctx.closePath(); ctx.fill();
  }
  const fs = Math.max(11, Math.round(L.width / 110));
  ctx.textAlign = "center";
  L.rooms.forEach((r) => {
    const cx = X(r.cx), cy = Y(r.cy);
    ctx.fillStyle = "#111111";
    ctx.font = `bold ${fs}px system-ui, sans-serif`;
    ctx.fillText(r.name, cx, cy - fs * 0.2);
    ctx.fillStyle = "#444444";
    ctx.font = `${Math.round(fs * 0.75)}px system-ui, sans-serif`;
    ctx.fillText(`${Math.round(r.areaU2)}u² (~${r.areaM2.toFixed(0)}m²)`, cx, cy + fs);
  });
  ctx.textAlign = "left";
  ctx.fillStyle = "#111111";
  ctx.font = "bold 20px system-ui, sans-serif";
  ctx.fillText(`${L.mapName} — room diagram`, 16, 28);
  ctx.fillStyle = "#555555";
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(`${L.rooms.length} rooms, ${L.doors.length} doors · slice z=${L.eyeZ} · grid ${L.step}u`, 16, 48);
  const barU = 512, barPx = Math.round(barU * L.scale), by = L.height - 24;
  ctx.fillStyle = "#111111";
  ctx.fillRect(16, by - 1.5, barPx, 3);
  ctx.font = "12px system-ui, sans-serif";
  ctx.fillText(`${barU}u (~${m1(barU)}m)`, 16, by - 8);
}

/** Render the PNG offscreen (browser-only; call from a click handler). */
export function roomDiagramCanvas(mapDoc: MapDoc, scan: RoomScan, pxWidth = 1600): HTMLCanvasElement {
  const L = diagramLayout(mapDoc, scan, pxWidth);
  const canvas = document.createElement("canvas");
  canvas.width = L.width; canvas.height = L.height;
  paintRoomDiagram(canvas.getContext("2d")!, L);
  return canvas;
}
