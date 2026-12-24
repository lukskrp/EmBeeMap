import { describe, expect, it } from "vitest";
import {
  decodeFaBytes, detectFaEncoding, encodeFaText, encodedByteLength, type FaEncoding,
} from "../fa/encoding";
import { FA_LIMITS, faLimitStatus, utf8ByteLength } from "../fa/limits";

describe("FA encoding", () => {
  const samples: { encoding: FaEncoding; bom: boolean; text: string }[] = [
    { encoding: "utf-8", bom: false, text: "ClassInfo\n{\n\tname \"café\"\n}\n" },
    { encoding: "utf-8", bom: true, text: "name \"café\"\n" },
    { encoding: "utf-16le", bom: true, text: "name \"café\"\r\n" },
    { encoding: "utf-16be", bom: true, text: "name \"café\"\n" },
    { encoding: "windows-1252", bom: false, text: "name \"café €\"\r\n" },
  ];

  it.each(samples)("round-trips $encoding (bom=$bom)", ({ encoding, bom, text }) => {
    const bytes = encodeFaText(text, encoding, bom);
    expect(detectFaEncoding(bytes)).toEqual({ encoding, bom });
    const decoded = decodeFaBytes(bytes);
    expect(decoded).toEqual({ text, encoding, bom });
    expect(encodedByteLength(text, encoding, bom)).toBe(bytes.length);
  });

  it("distinguishes BOMs and falls back to windows-1252 for invalid UTF-8", () => {
    expect(detectFaEncoding(new Uint8Array([0xef, 0xbb, 0xbf, 0x41])))
      .toEqual({ encoding: "utf-8", bom: true });
    expect(detectFaEncoding(new Uint8Array([0xff, 0xfe, 0x41, 0x00])))
      .toEqual({ encoding: "utf-16le", bom: true });
    expect(detectFaEncoding(new Uint8Array([0xfe, 0xff, 0x00, 0x41])))
      .toEqual({ encoding: "utf-16be", bom: true });
    const latin = new Uint8Array([0x6e, 0x61, 0x6d, 0x65, 0x20, 0xe9, 0x0d, 0x0a]);
    expect(detectFaEncoding(latin)).toEqual({ encoding: "windows-1252", bom: false });
    expect(decodeFaBytes(latin)).toEqual({
      text: "name é\r\n", encoding: "windows-1252", bom: false,
    });
  });

  it("encodes BOM-less UTF-16 but only auto-detects it with a BOM", () => {
    const le = encodeFaText("AB", "utf-16le", false);
    const be = encodeFaText("AB", "utf-16be", false);
    expect([...le]).toEqual([0x41, 0x00, 0x42, 0x00]);
    expect([...be]).toEqual([0x00, 0x41, 0x00, 0x42]);
    // Without a BOM, UTF-16 bytes of ASCII are valid UTF-8, per spec detection.
    expect(detectFaEncoding(le)).toEqual({ encoding: "utf-8", bom: false });
  });

  it("refuses characters that windows-1252 cannot represent", () => {
    expect(() => encodeFaText("name \"漢\"", "windows-1252", false)).toThrow(/windows-1252/);
  });

  it("measures encoded bytes rather than string length", () => {
    expect("é".length).toBe(1);
    expect(utf8ByteLength("é")).toBe(2);
    expect(encodedByteLength("é", "utf-8", false)).toBe(2);
    expect(encodedByteLength("é", "utf-8", true)).toBe(5);
    expect(encodedByteLength("é", "utf-16le", true)).toBe(4);
    expect(encodedByteLength("é", "windows-1252", false)).toBe(1);
  });
});

describe("FA limits", () => {
  it("matches the engine limits in the specification", () => {
    expect(FA_LIMITS).toMatchObject({
      MBCH_FILE: 16384, MBCH_CLASS_INFO: 8192, MBCH_WEAPON_INFO: 4096,
      MBCH_FORCE_INFO: 2048, MBCH_VALUE: 2048, MBTC_FILE: 4096,
      SCL_FILE: 4096, TEAM_FILE: 2048, SIEGE_FILE: 16384,
      MAX_CLASSES_PER_TEAM: 6, MAX_SUBCLASSES: 42, MAX_SUBCLASS_SLOTS: 41,
      MAX_JA_TEAM_CLASSES: 16,
    });
  });

  it("uses the parser's strict boundary and warns near the limit", () => {
    expect(faLimitStatus(4096, 4095)).toMatchObject({ exceeded: false, nearLimit: true, remaining: 1 });
    expect(faLimitStatus(4096, 4096)).toMatchObject({ exceeded: true, nearLimit: false, remaining: 0 });
    expect(faLimitStatus(4096, 4097)).toMatchObject({ exceeded: true, nearLimit: false, remaining: -1 });
    expect(faLimitStatus(4096, 100)).toMatchObject({ exceeded: false, nearLimit: false, remaining: 3996 });
  });
});
