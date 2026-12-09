// C3 overlay-score: PNG decode, op resolution, tool dispatch.
import { describe, expect, it } from "vitest";
import { deflateSync } from "node:zlib";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectFile } from "../src/project";
import { serializeProject } from "../../src/lib/projectFile";
import { overlayScoreOp } from "../src/ops/overlay";
import { decodePngGray } from "../src/ops/png";
import { callTool } from "../src/tools";
import { CodedError } from "../src/envelope";

const here = dirname(fileURLToPath(import.meta.url));
const td = (n: string) => join(here, "..", "testdata", n);

// Minimal 8-bit RGB PNG encoder (filter-0 scanlines) for fixtures.
function crc32(buf: Uint8Array): number {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = t[(c ^ buf[i]!) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const td = new Uint8Array(4 + data.length);
  td.set([type.charCodeAt(0), type.charCodeAt(1), type.charCodeAt(2), type.charCodeAt(3)], 0);
  td.set(data, 4);
  const crc = crc32(td);
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  out.set(td, 4);
  dv.setUint32(8 + data.length, crc);
  return out;
}

/** RGB PNG with a white vertical bar [x0,x1) on black. */
export function barPng(w: number, h: number, x0: number, x1: number): Uint8Array {
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0;
    for (let x = 0; x < w; x++) {
      const v = x >= x0 && x < x1 ? 255 : 0;
      raw[y * (1 + w * 3) + 1 + x * 3] = v;
      raw[y * (1 + w * 3) + 1 + x * 3 + 1] = v;
      raw[y * (1 + w * 3) + 1 + x * 3 + 2] = v;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8; ihdr[9] = 2;
  const parts = [
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array(0)),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Project dir fixture: minimal-valid + one bookmark + referenceImages list. */
function projectWithBookmark(dir: string, refNames: string[]): string {
  const proj = loadProjectFile(td("minimal-valid.embeemap.json"));
  proj.file.mapDoc.cameraBookmarks = [{ name: "Base", pos: [10, 20, 30], target: [0, 0, 0] }];
  proj.file.editor = { ...(proj.file.editor ?? {}), referenceImages: refNames };
  const p = join(dir, "p.embeemap.json");
  writeFileSync(p, serializeProject(proj.file));
  return p;
}

describe("png decode", () => {
  it("round-trips RGB art to grayscale dims + pixels", () => {
    const d = decodePngGray(barPng(32, 16, 8, 16));
    expect(d.w).toBe(32);
    expect(d.h).toBe(16);
    expect(d.gray.length).toBe(32 * 16);
    expect(d.gray[8]).toBe(255);
    expect(d.gray[0]).toBe(0);
  });

  it("rejects non-PNG, truncated, and interlaced input", () => {
    expect(() => decodePngGray(new Uint8Array([1, 2, 3]))).toThrow(/not a PNG/);
    const bad = barPng(8, 8, 0, 4);
    expect(() => decodePngGray(bad.slice(0, 20))).toThrow();
    // flip the interlace byte (IHDR offset 8+8+12 = 28)
    const inter = barPng(8, 8, 0, 4).slice();
    inter[28] = 1;
    expect(() => decodePngGray(inter)).toThrow(/interlaced/);
  });
});

describe("overlay-score op", () => {
  it("scores identical art 100 and shifted art lower", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-overlay-"));
    try {
      const proj = projectWithBookmark(dir, ["ref.png"]);
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), barPng(320, 200, 100, 140));
      const same = join(dir, "same.png");
      writeFileSync(same, barPng(320, 200, 100, 140));
      const shifted = join(dir, "shifted.png");
      writeFileSync(shifted, barPng(320, 200, 148, 188));
      const p = loadProjectFile(proj);
      const r1 = overlayScoreOp(p, { bookmark: "Base", screenshot: same }) as { score: number; edge: number };
      expect(r1.score).toBe(100);
      const r2 = overlayScoreOp(p, { bookmark: "Base", screenshot: shifted, reference: "ref.png", size: 32 }) as { score: number };
      expect(r2.score).toBeLessThan(100);
      expect(r2.score).toBeGreaterThan(0);
      // bookmark pose rides along for the agent to reproduce the framing
      expect(r1).toMatchObject({ bookmark: { name: "Base", pos: [10, 20, 30], target: [0, 0, 0] }, reference: "ref.png" });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses missing bookmarks, references, and screenshots with codes", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-overlay-err-"));
    try {
      const proj = projectWithBookmark(dir, ["ref.png"]);
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), barPng(32, 32, 8, 16));
      const p = loadProjectFile(proj);
      expect(() => overlayScoreOp(p, { bookmark: "Nope", screenshot: join(dir, "x.png") }))
        .toThrowError(CodedError);
      try {
        overlayScoreOp(p, { bookmark: "Nope", screenshot: join(dir, "x.png") });
      } catch (e) {
        expect((e as CodedError).code).toBe("USAGE");
      }
      const shot = join(dir, "s.png");
      writeFileSync(shot, barPng(32, 32, 8, 16));
      expect(() => overlayScoreOp(p, { bookmark: "Base", screenshot: join(dir, "missing.png") }))
        .toThrowError(/cannot read screenshot/);
      // project with no images at all
      const bare = projectWithBookmark(dir, []);
      expect(() => overlayScoreOp(loadProjectFile(bare), { bookmark: "Base", screenshot: shot }))
        .toThrowError(/no reference images/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("dispatches through callTool with the shared envelope", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-overlay-tool-"));
    try {
      const proj = projectWithBookmark(dir, ["ref.png"]);
      mkdirSync(join(dir, "reference"), { recursive: true });
      writeFileSync(join(dir, "reference", "ref.png"), barPng(64, 64, 16, 32));
      const shot = join(dir, "s.png");
      writeFileSync(shot, barPng(64, 64, 16, 32));
      const r = callTool("overlay_score", { project: proj, bookmark: "Base", screenshot: shot });
      expect(r.ok).toBe(true);
      expect((r.data as { score: number }).score).toBe(100);
      expect(r.validation).toBeTruthy();
      expect(() => callTool("overlay_score", { project: proj, bookmark: "Base", screenshot: shot, size: 3 }))
        .toThrow(/size must be an integer/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
