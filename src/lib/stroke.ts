// Drag-to-drop ("painting") for Place/Copy: hold the button and sweep to stamp
// repeated copies along the path. Spacing keys off the footprint so slabs tile
// without overlapping; the no-overlap rule + contact snap still apply per drop.
export type V3 = [number, number, number];

/** Step between stroke drops: largest horizontal footprint extent (never tiny). */
export function strokeStepForSize(size: V3, fallback = 64): number {
  const m = Math.max(size[0], size[1]);
  return Number.isFinite(m) && m > 0 ? Math.max(m, 8) : fallback;
}

/** Drop when this is the first point of the stroke or it moved a full step. */
export function strokeShouldDrop(last: V3 | null, p: V3, step: number): boolean {
  if (!last) return true;
  const dx = p[0] - last[0], dy = p[1] - last[1];
  return Math.hypot(dx, dy) >= step;
}
