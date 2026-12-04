// Q3 .shader parser (subset that matters to a map editor).
// Extracts per-shader: editor image, surfaceparms, stage maps, tool/nodraw flags.
// `textures/common/caulk`, `system/trigger` etc. are what the validators + viewport need.

export interface ShaderStage {
  map?: string;
}

export interface ShaderDef {
  /** Shader path as referenced by brush faces, e.g. textures/yavin/wall01 */
  name: string;
  editorImage?: string;
  surfaceparms: string[];
  stages: ShaderStage[];
  /** Has surfaceparm nodraw (or is a known tool path). */
  noDraw: boolean;
  /** Tool texture: under system/ or common/, or nodraw. Never rendered in-game. */
  tool: boolean;
}

const TOOL_PREFIXES = ["system/", "common/"];

export function isToolPath(name: string): boolean {
  const n = name.toLowerCase();
  return TOOL_PREFIXES.some((p) => n.startsWith(p));
}

function tokenizeShader(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "{" || c === "}") { out.push(c); i++; continue; }
    if (c === '"') {
      let j = i + 1, s = "";
      while (j < text.length && text[j] !== '"') { s += text[j]; j++; }
      out.push(s);
      i = j + 1;
      continue;
    }
    let j = i, s = "";
    while (j < text.length && !/[\s{}"]/.test(text[j])) { s += text[j]; j++; }
    out.push(s);
    i = j;
  }
  return out;
}

/** Parse a whole scripts/*.shader file. Unknown directives are skipped. */
export function parseShaderFile(text: string): ShaderDef[] {
  const t = tokenizeShader(text);
  const shaders: ShaderDef[] = [];
  let pos = 0;
  const tableEntity = new Set(["table", "guide"]);
  while (pos < t.length) {
    const name = t[pos++];
    if (name === "{" || name === "}" || tableEntity.has(name.toLowerCase())) {
      // Skip stray blocks (e.g. table definitions: name { ... }).
      if (t[pos] === "{") {
        let depth = 0;
        while (pos < t.length) {
          if (t[pos] === "{") depth++;
          else if (t[pos] === "}") { depth--; pos++; if (depth <= 0) break; continue; }
          pos++;
        }
      }
      continue;
    }
    if (pos >= t.length || t[pos] !== "{") continue; // not a shader block (e.g. shaderlist entry)
    pos++; // consume {
    const def: ShaderDef = { name, surfaceparms: [], stages: [], noDraw: false, tool: false };
    let depth = 1;
    let stage: ShaderStage | null = null;
    while (pos < t.length && depth > 0) {
      const tok = t[pos++];
      if (tok === "{") { depth++; if (depth === 2) stage = {}; continue; }
      if (tok === "}") {
        if (depth === 2 && stage) { def.stages.push(stage); stage = null; }
        depth--;
        continue;
      }
      const low = tok.toLowerCase();
      if (depth === 1 && low === "qer_editorimage" && pos < t.length) def.editorImage = t[pos++];
      else if (depth === 1 && low === "surfaceparm" && pos < t.length) def.surfaceparms.push(t[pos++].toLowerCase());
      else if (depth === 2 && stage && (low === "map" || low === "clampmap") && pos < t.length) stage.map = t[pos++];
    }
    def.noDraw = def.surfaceparms.includes("nodraw");
    def.tool = isToolPath(name) || def.noDraw;
    shaders.push(def);
  }
  return shaders;
}
