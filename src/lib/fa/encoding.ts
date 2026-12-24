// Encoding detection and byte-exact write-back for FA game text.
// Supports UTF-8, UTF-16LE/BE and Windows-1252, with optional BOM.

export type FaEncoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1252";

export interface FaDecodedText {
  text: string;
  encoding: FaEncoding;
  bom: boolean;
}

export function detectFaEncoding(bytes: Uint8Array): { encoding: FaEncoding; bom: boolean } {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { encoding: "utf-8", bom: true };
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return { encoding: "utf-16le", bom: true };
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return { encoding: "utf-16be", bom: true };
  }
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return { encoding: "utf-8", bom: false };
  } catch {
    return { encoding: "windows-1252", bom: false };
  }
}

export function decodeFaBytes(bytes: Uint8Array): FaDecodedText {
  const { encoding, bom } = detectFaEncoding(bytes);
  const offset = bom ? (encoding === "utf-8" ? 3 : 2) : 0;
  const payload = bytes.subarray(offset);
  if (encoding === "utf-16le" || encoding === "utf-16be") {
    const even = payload.length - (payload.length % 2);
    return { text: new TextDecoder(encoding).decode(payload.subarray(0, even)), encoding, bom };
  }
  return { text: new TextDecoder(encoding).decode(payload), encoding, bom };
}

let windows1252Map: Map<number, number> | null = null;
function windows1252EncodeMap(): Map<number, number> {
  if (windows1252Map) return windows1252Map;
  const decoder = new TextDecoder("windows-1252");
  const map = new Map<number, number>();
  for (let i = 0; i < 256; i++) {
    const ch = decoder.decode(new Uint8Array([i]));
    if (ch.length === 1 && !map.has(ch.codePointAt(0)!)) map.set(ch.codePointAt(0)!, i);
  }
  windows1252Map = map;
  return map;
}

function encodeUtf16(text: string, littleEndian: boolean): Uint8Array {
  const out = new Uint8Array(text.length * 2);
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    const hi = (code >>> 8) & 0xff;
    const lo = code & 0xff;
    out[i * 2] = littleEndian ? lo : hi;
    out[i * 2 + 1] = littleEndian ? hi : lo;
  }
  return out;
}

export function encodeFaText(text: string, encoding: FaEncoding, bom: boolean): Uint8Array {
  let payload: Uint8Array;
  if (encoding === "utf-8") {
    payload = new TextEncoder().encode(text);
  } else if (encoding === "utf-16le") {
    payload = encodeUtf16(text, true);
  } else if (encoding === "utf-16be") {
    payload = encodeUtf16(text, false);
  } else {
    const map = windows1252EncodeMap();
    payload = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      const code = text.codePointAt(i)!;
      const byte = map.get(code);
      if (byte === undefined) {
        throw new Error(`cannot encode U+${code.toString(16).toUpperCase().padStart(4, "0")} as windows-1252`);
      }
      payload[i] = byte;
      if (code > 0xffff) i++;
    }
  }
  if (!bom) return payload;
  const prefix = encoding === "utf-8" ? [0xef, 0xbb, 0xbf]
    : encoding === "utf-16le" ? [0xff, 0xfe] : encoding === "utf-16be" ? [0xfe, 0xff] : [];
  if (prefix.length === 0) return payload;
  const out = new Uint8Array(prefix.length + payload.length);
  out.set(prefix, 0);
  out.set(payload, prefix.length);
  return out;
}

/** Encoded byte length, used for engine limits rather than JS string length. */
export function encodedByteLength(text: string, encoding: FaEncoding, bom: boolean): number {
  return encodeFaText(text, encoding, bom).length;
}
