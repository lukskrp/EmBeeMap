// Minimal PNG decoder for overlay-score (MCP-only, node): 8-bit,
// non-interlaced, color types 0/2/4/6 → grayscale bytes. Heuristic input
// only (screenshots + reference art) — anything fancier is a USAGE error
// telling the agent to re-export as plain 8-bit PNG.
import { inflateSync } from "node:zlib";

export interface DecodedGray {
  w: number;
  h: number;
  gray: Uint8Array;
}

function readU32(b: Uint8Array, o: number): number {
  return ((b[o] ?? 0) * 0x1000000 + ((b[o + 1] ?? 0) << 16) + ((b[o + 2] ?? 0) << 8) + (b[o + 3] ?? 0)) >>> 0;
}

/** Decode a PNG buffer to grayscale. Throws Error (op maps to CodedError). */
export function decodePngGray(data: Uint8Array): DecodedGray {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (data.length < 8 || !sig.every((v, i) => data[i] === v)) {
    throw new Error("not a PNG file (need an 8-bit non-interlaced .png screenshot)");
  }
  let pos = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat: Uint8Array[] = [];
  let seenIhdr = false, seenIend = false;
  while (pos + 8 <= data.length && !seenIend) {
    const len = readU32(data, pos);
    const type = String.fromCharCode(data[pos + 4] ?? 0, data[pos + 5] ?? 0, data[pos + 6] ?? 0, data[pos + 7] ?? 0);
    const body = data.slice(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      if (len !== 13 || seenIhdr) throw new Error("malformed PNG (IHDR)");
      seenIhdr = true;
      width = readU32(body, 0);
      height = readU32(body, 4);
      bitDepth = body[8] ?? 0;
      colorType = body[9] ?? 0;
      if (body[10] !== 0 || body[11] !== 0) throw new Error("unsupported PNG (only standard compression/filter)");
      if (body[12] !== 0) throw new Error("interlaced PNG is not supported (re-export without interlacing)");
      if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${bitDepth} (need 8-bit)`);
      if (![0, 2, 4, 6].includes(colorType)) throw new Error(`unsupported PNG color type ${colorType}`);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width > 8192 || height > 8192) {
        throw new Error("malformed PNG dimensions");
      }
    } else if (type === "IDAT") {
      if (!seenIhdr) throw new Error("malformed PNG (IDAT before IHDR)");
      idat.push(body);
    } else if (type === "IEND") {
      seenIend = true;
    }
    pos += 8 + len + 4;
  }
  if (!seenIhdr || !seenIend || !idat.length) throw new Error("malformed PNG (missing chunks)");
  const channels = colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 4 ? 2 : 4;
  const stride = width * channels;
  let raw: Uint8Array;
  try {
    raw = inflateSync(Buffer.concat(idat.map((b) => Buffer.from(b)))) as unknown as Uint8Array;
  } catch {
    throw new Error("malformed PNG (bad IDAT stream)");
  }
  const rawArr = raw instanceof Uint8Array ? raw : new Uint8Array(raw as unknown as ArrayBuffer);
  if (rawArr.length !== height * (stride + 1)) throw new Error("malformed PNG (scanline size mismatch)");
  const gray = new Uint8Array(width * height);
  const prev = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const f = rawArr[y * (stride + 1)] ?? 0;
    if (f > 4) throw new Error("malformed PNG (bad filter type)");
    const line = rawArr.slice(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const recon = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? recon[i - channels]! : 0;
      const b = prev[i] ?? 0;
      const c = i >= channels ? prev[i - channels]! : 0;
      let pred = 0;
      if (f === 1) pred = a;
      else if (f === 2) pred = b;
      else if (f === 3) pred = (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      recon[i] = ((line[i] ?? 0) + pred) & 0xff;
    }
    prev.set(recon);
    for (let x = 0; x < width; x++) {
      const o = y * width + x;
      if (channels === 1) gray[o] = recon[x]!;
      else if (channels === 2) gray[o] = recon[x * 2]!;
      else {
        const r = recon[x * 3]!, g = recon[x * 3 + 1]!, b2 = recon[x * 3 + 2]!;
        gray[o] = Math.round(0.299 * r + 0.587 * g + 0.114 * b2);
      }
    }
  }
  return { w: width, h: height, gray };
}
