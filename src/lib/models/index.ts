// Model format dispatch: extension -> parser or honest proxy.
import { parseMd3 } from "./md3";
import { parseAse } from "./ase";
import { parseObj } from "./obj";
import { ModelCategory, ModelFormat, ParsedModel, UnsupportedModelError } from "./types";

export { UnsupportedModelError };
export type { ModelCategory, ModelFormat, ParsedModel };

/** Extensions indexed under models/ (renderable + pack sidecars). */
export const MODEL_EXTENSIONS = ["md3", "glm", "ase", "obj", "mdr", "skin"] as const;

export function modelFormatOf(path: string): ModelFormat {
  const low = path.toLowerCase();
  if (low.endsWith(".md3")) return "md3";
  if (low.endsWith(".glm")) return "glm";
  if (low.endsWith(".ase")) return "ase";
  if (low.endsWith(".obj")) return "obj";
  if (low.endsWith(".mdr")) return "mdr";
  if (low.endsWith(".skin")) return "skin";
  return "unknown";
}

export function modelCategoryOf(path: string): ModelCategory {
  const f = modelFormatOf(path);
  if (f === "md3" || f === "ase" || f === "obj") return "static";
  if (f === "glm") return "ghoul2";
  if (f === "skin") return "meta";
  return "unsupported";
}

/** True when the file can become a viewport mesh (not just a proxy). */
export function modelHasMeshPreview(path: string): boolean {
  return modelCategoryOf(path) === "static";
}

export function parseModelBytes(path: string, bytes: Uint8Array): ParsedModel {
  const f = modelFormatOf(path);
  if (f === "md3") return parseMd3(bytes);
  if (f === "ase") return parseAse(bytes);
  if (f === "obj") return parseObj(bytes);
  if (f === "glm") throw new UnsupportedModelError("glm", "Ghoul2 skeletal model — proxy preview only");
  if (f === "mdr") throw new UnsupportedModelError("mdr", "Raven skeletal model — proxy preview only");
  if (f === "skin") throw new UnsupportedModelError("skin", ".skin files are material lists, not geometry");
  throw new UnsupportedModelError("unknown", `unknown model format for "${path}"`);
}
