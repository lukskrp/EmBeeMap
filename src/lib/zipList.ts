// Minimal ZIP central-directory reader + single-file extractor.
// Reads entry names WITHOUT decompressing (fast enough to index MBs of .pk3s in the web fallback).
// Full-zip work (packing) still uses fflate. Does not support ZIP64 (JKA-era pk3s don't need it).

import { inflateSync } from "fflate";

export interface ZipEntry {
  path: string;
  method: number; // 0 = stored, 8 = deflated
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LF_SIG = 0x04034b50;

function u16(d: DataView, o: number): number { return d.getUint16(o, true); }
function u32(d: DataView, o: number): number { return d.getUint32(o, true); }

function findEocd(d: DataView): number {
  const len = d.byteLength;
  const start = Math.max(0, len - 65557);
  for (let o = len - 22; o >= start; o--) {
    if (u32(d, o) === EOCD_SIG) return o;
  }
  throw new Error("not a zip: EOCD record not found");
}

/** List all entries via the central directory. Skips directory entries and __MACOSX noise. */
export function listZipCentralDirectory(data: Uint8Array): ZipEntry[] {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const eocd = findEocd(d);
  const count = u16(d, eocd + 10);
  const cdOffset = u32(d, eocd + 16);
  const entries: ZipEntry[] = [];
  let o = cdOffset;
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (u32(d, o) !== CD_SIG) throw new Error(`bad central directory at entry ${i}`);
    const method = u16(d, o + 10);
    const compSize = u32(d, o + 20);
    const uncompSize = u32(d, o + 24);
    const nameLen = u16(d, o + 28);
    const extraLen = u16(d, o + 30);
    const commentLen = u16(d, o + 32);
    const localOffset = u32(d, o + 42);
    const path = dec.decode(data.subarray(o + 46, o + 46 + nameLen));
    o += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith("/") || path.startsWith("__MACOSX/")) continue;
    entries.push({ path, method, compressedSize: compSize, uncompressedSize: uncompSize, localHeaderOffset: localOffset });
  }
  return entries;
}

/** Extract one entry by bytes. Throws on unsupported method or bad local header. */
export function extractZipEntry(data: Uint8Array, entry: ZipEntry): Uint8Array {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const o = entry.localHeaderOffset;
  if (u32(d, o) !== LF_SIG) throw new Error(`bad local header for ${entry.path}`);
  const nameLen = u16(d, o + 26);
  const extraLen = u16(d, o + 28);
  const start = o + 30 + nameLen + extraLen;
  const raw = data.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return raw.slice();
  if (entry.method === 8) return inflateSync(raw);
  throw new Error(`unsupported zip method ${entry.method} for ${entry.path}`);
}
