// C3 closeness heuristic: identical inputs hit 100, shifts degrade the
// score monotonically, blanks behave, and resolution barely matters.
import { describe, expect, it } from "vitest";
import { scoreOverlay } from "../overlayScore";

/** Grayscale buffer with a white vertical bar [x0, x1) on black. */
function bar(w: number, h: number, x0: number, x1: number): Uint8Array {
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = x0; x < Math.min(x1, w); x++) out[y * w + x] = 255;
  }
  return out;
}

function blank(w: number, h: number): Uint8Array {
  return new Uint8Array(w * h);
}

describe("overlay score", () => {
  it("scores identical inputs 100", () => {
    const a = bar(320, 200, 100, 140);
    const s = scoreOverlay(a, 320, 200, a, 320, 200);
    expect(s.score).toBe(100);
    expect(s.edge).toBe(1);
    expect(s.iou).toBe(1);
    expect(s.size).toBe(64);
  });

  it("degrades monotonically as the edge shifts away", () => {
    const ref = bar(320, 200, 100, 140);
    const s0 = scoreOverlay(ref, 320, 200, ref, 320, 200).score;
    const s1 = scoreOverlay(bar(320, 200, 108, 148), 320, 200, ref, 320, 200).score;
    const s2 = scoreOverlay(bar(320, 200, 148, 188), 320, 200, ref, 320, 200).score;
    const s3 = scoreOverlay(bar(320, 200, 220, 260), 320, 200, ref, 320, 200).score;
    expect(s0).toBe(100);
    expect(s1).toBeLessThan(s0);
    expect(s2).toBeLessThan(s1);
    expect(s3).toBeLessThan(s2);
    expect(s3).toBeLessThan(50);
  });

  it("rates blank-vs-edges 0 and blank-vs-blank 100", () => {
    const b = blank(320, 200);
    const e = bar(320, 200, 100, 140);
    expect(scoreOverlay(b, 320, 200, e, 320, 200).score).toBe(0);
    expect(scoreOverlay(e, 320, 200, b, 320, 200).score).toBe(0);
    expect(scoreOverlay(b, 320, 200, b, 320, 200).score).toBe(100);
  });

  it("barely notices resolution changes of the same content", () => {
    const hi = bar(640, 400, 200, 280);
    const lo = bar(160, 100, 50, 70);
    expect(scoreOverlay(hi, 640, 400, lo, 160, 100).score).toBeGreaterThan(90);
  });

  it("is deterministic and honors the working grid", () => {
    const a = bar(320, 200, 100, 140);
    const b = bar(320, 200, 140, 180);
    const s1 = scoreOverlay(a, 320, 200, b, 320, 200);
    const s2 = scoreOverlay(a, 320, 200, b, 320, 200);
    expect(s1).toEqual(s2);
    const small = scoreOverlay(a, 320, 200, b, 320, 200, 32);
    expect(small.size).toBe(32);
    expect(small.score).toBeGreaterThan(0);
    expect(small.score).toBeLessThan(100);
  });
});
