// F4 bsp-scan: headless census of a compiled map (no q3map2, no project).
import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bspScanOp } from "../src/ops/bsp";
import { callTool } from "../src/tools";
import { CodedError } from "../src/envelope";

/** Minimal valid RBSP: 2 entities, 1 shader, 1 quad, 1 planar surface. */
function miniBsp(): Uint8Array {
  const enc = new TextEncoder();
  const ent = enc.encode('{\n"classname" "worldspawn"\n}\n{\n"classname" "info_player_start"\n}\n');
  const sh = new Uint8Array(72);
  sh.set(enc.encode("textures/x/a").subarray(0, 63), 0);
  const v = new Uint8Array(4 * 80);
  const vd = new DataView(v.buffer);
  [[0, 0, 0], [64, 0, 0], [64, 64, 0], [0, 64, 0]].forEach((p, i) => {
    vd.setFloat32(i * 80, p[0]!, true); vd.setFloat32(i * 80 + 4, p[1]!, true); vd.setFloat32(i * 80 + 8, p[2]!, true);
  });
  const ix = new Uint8Array(6 * 4);
  const id = new DataView(ix.buffer);
  [0, 1, 2, 0, 2, 3].forEach((n, i) => id.setInt32(i * 4, n, true));
  const su = new Uint8Array(148);
  const sd = new DataView(su.buffer);
  sd.setInt32(8, 1, true); // MST_PLANAR
  sd.setInt32(16, 4, true); sd.setInt32(24, 6, true); // numVerts, numIndexes
  // lump layout: ENTITIES SHADERS ... DRAWVERTS DRAWINDEXES FOGS SURFACES ...
  const chunks = [ent, sh, new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0),
    new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), v, ix, new Uint8Array(0), su,
    new Uint8Array(0), new Uint8Array(0), new Uint8Array(0), new Uint8Array(0)];
  let ofs = 152;
  const lumps: Array<[number, number]> = chunks.map((c) => { const o = ofs; ofs += c.length; return [o, c.length]; });
  const out = new Uint8Array(ofs);
  out.set([0x52, 0x42, 0x53, 0x50], 0); // "RBSP"
  new DataView(out.buffer).setInt32(4, 1, true);
  const hd = new DataView(out.buffer, 8, 144);
  lumps.forEach(([o, l], i) => { hd.setInt32(i * 8, o, true); hd.setInt32(i * 8 + 4, l, true); });
  let p = 152;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

describe("bsp-scan", () => {
  it("censuses a compiled map without q3map2", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-bsp-"));
    try {
      const f = join(dir, "sample.bsp");
      writeFileSync(f, miniBsp());
      const r = bspScanOp({ bsp: f }) as {
        kind: string; map: string; ident: string; version: number;
        entities: number; shaders: string[]; verts: number; faces: number;
        triangles: number; bounds: { min: number[]; max: number[] };
      };
      expect(r).toMatchObject({ kind: "bsp-scan", map: "sample", ident: "RBSP", version: 1 });
      expect(r.entities).toBe(2);
      expect(r.shaders).toEqual(["textures/x/a"]);
      expect(r.verts).toBe(4);
      expect(r.faces).toBe(1);
      expect(r.triangles).toBe(2);
      expect(r.bounds).toEqual({ min: [0, 0, 0], max: [64, 64, 0] });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("refuses missing files and non-BSP bytes with codes", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-bsp-err-"));
    try {
      expect(() => bspScanOp({ bsp: join(dir, "nope.bsp") })).toThrow(/cannot read/);
      try {
        bspScanOp({ bsp: join(dir, "nope.bsp") });
      } catch (e) {
        expect((e as CodedError).code).toBe("IO");
      }
      const bad = join(dir, "bad.bsp");
      writeFileSync(bad, new Uint8Array([1, 2, 3, 4]));
      expect(() => bspScanOp({ bsp: bad })).toThrow(/unreadable BSP/);
      const txt = join(dir, "readme.bsp");
      writeFileSync(txt, Buffer.from("{\n\"classname\" \"worldspawn\"\n}\n"));
      expect(() => bspScanOp({ bsp: txt })).toThrow(/unreadable BSP/);
      expect(() => bspScanOp({ bsp: "" })).toThrow(/bsp is required/);
      try {
        bspScanOp({ bsp: "" });
      } catch (e) {
        expect((e as CodedError).code).toBe("USAGE");
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("dispatches through callTool with the shared envelope", () => {
    const dir = mkdtempSync(join(tmpdir(), "embee-bsp-tool-"));
    try {
      const f = join(dir, "m.bsp");
      writeFileSync(f, miniBsp());
      const r = callTool("bsp_scan", { bsp: f });
      expect(r.ok).toBe(true);
      expect(r.data).toMatchObject({ kind: "bsp-scan", map: "m", verts: 4 });
      expect(r.validation).toEqual({ errors: [], warnings: [] });
      expect(() => callTool("bsp_scan", {})).toThrow(/bsp is required/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
