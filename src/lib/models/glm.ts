// Ghoul2 (.glm) + Raven (.mdr) skeletal formats: proprietary, no stable public
// spec the editor can rely on, so the viewport renders a labeled proxy instead
// of a mesh. Files are still indexed, placeable (the engine loads them), and
// packable — only the in-editor preview is a stand-in.
import { ModelFormat } from "./types";

export interface SkeletalProbe {
  format: "glm" | "mdr";
  /** Byte size as found in the .pk3. */
  bytes: number;
  /** Best-effort identity: magic/version line when the header looks known. */
  identity: string;
  note: string;
}

function ascii4(bytes: Uint8Array): string {
  return Array.from(bytes.slice(0, 4)).map((c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ".")).join("");
}

/** Never throws: worst case reports an unrecognized-but-indexed file. */
export function probeSkeletal(format: "glm" | "mdr", path: string, bytes: Uint8Array): SkeletalProbe {
  const magic = bytes.length >= 4 ? ascii4(bytes) : "";
  let identity = "unrecognized header";
  if (format === "glm" && /^GLM/i.test(magic)) identity = `Ghoul2 header "${magic}"`;
  else if (format === "mdr" && /^MDR/i.test(magic)) identity = `Raven header "${magic}"`;
  else if (format === "glm" && bytes.length > 1024) identity = "Ghoul2 file (header not decoded)";
  else if (format === "mdr" && bytes.length > 1024) identity = "Raven skeletal file (header not decoded)";
  const base = path.split("/").pop() ?? path;
  return {
    format,
    bytes: bytes.length,
    identity,
    note: `${base}: skeletal ${format === "glm" ? "Ghoul2" : "Raven"} model — engine-side only, proxy preview (${identity}, ${(bytes.length / 1024).toFixed(1)} KB)`,
  };
}

export function skeletalFormatOf(path: string): ModelFormat | null {
  const low = path.toLowerCase();
  if (low.endsWith(".glm")) return "glm";
  if (low.endsWith(".mdr")) return "mdr";
  return null;
}
