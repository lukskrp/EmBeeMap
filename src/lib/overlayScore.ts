// C3 closeness heuristic (pure, headless-safe): score 0–100 for how well a
// viewport screenshot matches the pinned reference overlay at a bookmark.
// Edge-map alignment (Sobel magnitudes, cosine similarity) carries the score;
// a binarized edge-pixel IoU steadies it. Heuristic, not ML — v1.
// Inputs are grayscale buffers; decoding (canvas in-app, PNG in MCP) lives
// with the callers so this file stays dependency-free and unit-testable.
export interface OverlayScore {
  /** 0–100 blend, 1 decimal (70% edge alignment + 30% edge IoU). */
  score: number;
  /** Cosine similarity of normalized Sobel magnitudes, 0–1. */
  edge: number;
  /** IoU of top-quintile edge cells, 0–1. */
  iou: number;
  /** Working grid both images were resampled to. */
  size: number;
}

/** Working grid edge length (64 keeps Sobel cheap and pose-sensitive). */
export const SCORE_GRID = 64;
/** Blend weights: alignment leads, IoU steadies. */
export const SCORE_EDGE_WEIGHT = 0.7;

/** Bilinear resample of a grayscale buffer to an N×N grid. */
export function resampleGray(src: ArrayLike<number>, sw: number, sh: number, n: number): Float64Array {
  const out = new Float64Array(n * n);
  if (sw <= 0 || sh <= 0 || src.length === 0) return out;
  for (let y = 0; y < n; y++) {
    const sy = (y + 0.5) * (sh / n) - 0.5;
    const y0 = Math.max(0, Math.min(sh - 1, Math.floor(sy)));
    const y1 = Math.max(0, Math.min(sh - 1, y0 + 1));
    const fy = Math.max(0, Math.min(1, sy - y0));
    for (let x = 0; x < n; x++) {
      const sx = (x + 0.5) * (sw / n) - 0.5;
      const x0 = Math.max(0, Math.min(sw - 1, Math.floor(sx)));
      const x1 = Math.max(0, Math.min(sw - 1, x0 + 1));
      const fx = Math.max(0, Math.min(1, sx - x0));
      const a = src[y0 * sw + x0] ?? 0;
      const b = src[y0 * sw + x1] ?? 0;
      const c = src[y1 * sw + x0] ?? 0;
      const d = src[y1 * sw + x1] ?? 0;
      out[y * n + x] = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
    }
  }
  return out;
}

/** Sobel gradient magnitude per cell (borders replicate). */
export function sobelMagnitude(gray: Float64Array, n: number): Float64Array {
  const out = new Float64Array(n * n);
  const at = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(n - 1, x));
    const cy = Math.max(0, Math.min(n - 1, y));
    return gray[cy * n + cx] ?? 0;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1)
        + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1)
        + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      out[y * n + x] = Math.hypot(gx, gy);
    }
  }
  return out;
}

const round1 = (v: number): number => Math.round(v * 10) / 10;

/**
 * One 3×3 Gaussian pass ([1,2,1]²/16, borders replicate). Two passes spread
 * an edge over ~±2 cells so near-misses score partial credit and the score
 * decays smoothly with shift instead of cliffing at one cell.
 */
export function blurGrid(mag: Float64Array, n: number): Float64Array {
  const out = new Float64Array(n * n);
  const at = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(n - 1, x));
    const cy = Math.max(0, Math.min(n - 1, y));
    return mag[cy * n + cx] ?? 0;
  };
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      out[y * n + x] = (
        at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1) +
        2 * at(x - 1, y) + 4 * at(x, y) + 2 * at(x + 1, y) +
        at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)
      ) / 16;
    }
  }
  return out;
}

/**
 * Score a screenshot against the reference overlay. Both are grayscale;
 * sizes may differ (each is resampled to `size`×`size`). Identical inputs
 * score 100; a blank-vs-edges pair scores 0; two blanks score 100
 * (vacuous but identical — the agent still has to frame something).
 */
export function scoreOverlay(
  shot: ArrayLike<number>, sw: number, sh: number,
  ref: ArrayLike<number>, rw: number, rh: number,
  size = SCORE_GRID
): OverlayScore {
  const n = Math.max(8, Math.min(256, Math.floor(size) || SCORE_GRID));
  // Blur the edge maps (≈±2 cells) so near-misses earn partial credit and
  // the score decays smoothly with shift instead of cliffing at one cell.
  const magS = blurGrid(blurGrid(sobelMagnitude(resampleGray(shot, sw, sh, n), n), n), n);
  const magR = blurGrid(blurGrid(sobelMagnitude(resampleGray(ref, rw, rh, n), n), n), n);
  let maxS = 0, maxR = 0;
  for (let i = 0; i < n * n; i++) {
    if (magS[i]! > maxS) maxS = magS[i]!;
    if (magR[i]! > maxR) maxR = magR[i]!;
  }
  // Blank handling before the cosine (zero vectors have no direction).
  if (maxS === 0 && maxR === 0) return { score: 100, edge: 1, iou: 1, size: n };
  if (maxS === 0 || maxR === 0) return { score: 0, edge: 0, iou: 0, size: n };
  let dot = 0, ss = 0, rr = 0;
  for (let i = 0; i < n * n; i++) {
    const a = magS[i]! / maxS, b = magR[i]! / maxR;
    dot += a * b; ss += a * a; rr += b * b;
  }
  const edge = ss === 0 || rr === 0 ? 0 : dot / Math.sqrt(ss * rr);
  // Edge-pixel IoU: each map's top quintile of magnitudes, intersected.
  const thresh = (mag: Float64Array, max: number): Uint8Array => {
    const vals = [...mag].sort((a, b) => a - b);
    const cut = vals[Math.floor(vals.length * 0.8)] ?? max;
    const out = new Uint8Array(n * n);
    for (let i = 0; i < n * n; i++) out[i] = mag[i]! >= cut && mag[i]! > 0 ? 1 : 0;
    return out;
  };
  const binS = thresh(magS, maxS), binR = thresh(magR, maxR);
  let inter = 0, union = 0;
  for (let i = 0; i < n * n; i++) {
    if (binS[i] || binR[i]) union++;
    if (binS[i] && binR[i]) inter++;
  }
  const iou = union === 0 ? 1 : inter / union;
  const clamped = Math.max(0, Math.min(1, edge));
  return {
    score: round1(100 * (SCORE_EDGE_WEIGHT * clamped + (1 - SCORE_EDGE_WEIGHT) * iou)),
    edge: round1(clamped * 1000) / 1000,
    iou: round1(iou * 1000) / 1000,
    size: n,
  };
}

/** C4 difference heatmap: per-cell |blurred edge| difference, 0..max.
 * Identical inputs → all zeros; blank-vs-edges → the edge footprint.
 * Normalize by `max` (0 when both blank) and colorize blue→red in the UI. */
export function diffHeatmap(
  shot: ArrayLike<number>, sw: number, sh: number,
  ref: ArrayLike<number>, rw: number, rh: number,
  size = SCORE_GRID
): { cells: Float64Array; max: number; size: number } {
  const n = Math.max(8, Math.min(256, Math.floor(size) || SCORE_GRID));
  const magS = blurGrid(blurGrid(sobelMagnitude(resampleGray(shot, sw, sh, n), n), n), n);
  const magR = blurGrid(blurGrid(sobelMagnitude(resampleGray(ref, rw, rh, n), n), n), n);
  const cells = new Float64Array(n * n);
  let max = 0;
  for (let i = 0; i < n * n; i++) {
    const d = Math.abs(magS[i]! - magR[i]!);
    cells[i] = d;
    if (d > max) max = d;
  }
  return { cells, max, size: n };
}
