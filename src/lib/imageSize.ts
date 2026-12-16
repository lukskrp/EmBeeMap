// Header-only image dimension sniffing (PNG/JPEG/TGA).
// Used by import UV restoration to recover true texture sizes (IMG)
// without decoding pixels: convert assumes 64px (lab emission LAW), the
// editor knows the real size, and the inversion needs it. Pure + sync;
// returns null on anything unrecognized/truncated — callers treat null
// as "unknown size", never guess.

export interface ImageSize { w: number; h: number; }

function be16(b: Uint8Array, o: number): number { return (b[o]! << 8) | b[o + 1]!; }
function be32(b: Uint8Array, o: number): number {
  return ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0;
}
function le16(b: Uint8Array, o: number): number { return b[o]! | (b[o + 1]! << 8); }

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export function sniffImageSize(bytes: Uint8Array): ImageSize | null {
  if (bytes.length < 18) return null;

  // PNG: 8-byte signature, then IHDR chunk (length@8, "IHDR"@12, w@16, h@20 BE32).
  if (PNG_SIG.every((v, i) => bytes[i] === v)) {
    if (bytes.length < 24) return null;
    if (String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!) !== "IHDR") return null;
    const w = be32(bytes, 16), h = be32(bytes, 20);
    return w > 0 && h > 0 ? { w, h } : null;
  }

  // JPEG: FF D8 start; walk markers to SOF0/C0, SOF1/C1, SOF2/C2
  // (precision@+4, height BE16@+5, width BE16@+7 relative to the FF).
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let pos = 2;
    while (pos + 1 < bytes.length) {
      if (bytes[pos] !== 0xff) return null;
      while (pos + 1 < bytes.length && bytes[pos + 1] === 0xff) pos++; // FF padding
      if (pos + 1 >= bytes.length) return null;
      const marker = bytes[pos + 1]!;
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        if (pos + 8 >= bytes.length) return null;
        const h = be16(bytes, pos + 5), w = be16(bytes, pos + 7);
        return w > 0 && h > 0 ? { w, h } : null;
      }
      // Standalone markers carry no length: RSTn (D0-D7), TEM (01), SOI (D8).
      if ((marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) { pos += 2; continue; }
      if (pos + 3 >= bytes.length) return null;
      const len = be16(bytes, pos + 2); // includes its own 2 length bytes
      if (len < 2) return null;
      pos += 2 + len;
    }
    return null;
  }

  // TGA: header byte 2 = image type, LE16 width@12 / height@14 (guarded
  // like decodeTga: sane type + nonzero depth).
  const imgType = bytes[2]!;
  if ([1, 2, 3, 9, 10, 11].includes(imgType) && bytes[16]! > 0) {
    const w = le16(bytes, 12), h = le16(bytes, 14);
    return w > 0 && h > 0 ? { w, h } : null;
  }
  return null;
}
