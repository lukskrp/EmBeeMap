// Shader preview projection over the byte-exact FA parser.
// Captures shader-level directives and anonymous stage blocks without
// rewriting the source.
import { isBlockToken, type FaBlockToken } from "../fa/token";
import { FaDocument } from "../fa/document";
import { getScalarValuesInTokens } from "./format";

export interface ShaderPreviewStage {
  index: number;
  map?: string;
  blendFunc?: string;
  rgbGen?: string;
  alphaGen?: string;
  tcMod?: string[];
  depthWrite?: string;
  depthFunc?: string;
  directives: Record<string, string[]>;
}

export interface ShaderPreviewDef {
  name: string;
  editorImage?: string;
  surfaceparms: string[];
  cull?: string;
  sort?: string;
  stages: ShaderPreviewStage[];
}

function firstValue(block: FaBlockToken, key: string): string | undefined {
  return getScalarValuesInTokens(block.children, key)[0];
}

/** Parse every top-level shader block in a .shader text. */
export function parseShaderPreview(text: string): ShaderPreviewDef[] {
  const doc = FaDocument.parse(text);
  const out: ShaderPreviewDef[] = [];
  for (const block of doc.tokens) {
    if (!isBlockToken(block) || !block.key) continue;
    const def: ShaderPreviewDef = {
      name: block.key,
      surfaceparms: getScalarValuesInTokens(block.children, "surfaceparm").map(v => v.trim()).filter(Boolean),
      stages: [],
    };
    const editorImage = firstValue(block, "qer_editorimage");
    if (editorImage) def.editorImage = editorImage;
    const cull = firstValue(block, "cull");
    if (cull) def.cull = cull;
    const sort = firstValue(block, "sort");
    if (sort) def.sort = sort;
    let stageIndex = 0;
    for (const child of block.children) {
      if (!isBlockToken(child) || child.key) continue; // only anonymous stage blocks
      const directives: Record<string, string[]> = {};
      for (const token of child.children) {
        if (token.kind !== "keyValue") continue;
        const key = token.key.toLowerCase();
        (directives[key] ??= []).push(token.value);
      }
      const stage: ShaderPreviewStage = { index: ++stageIndex, directives };
      const map = directives["map"]?.[0] ?? directives["clampmap"]?.[0];
      if (map) stage.map = map;
      const blend = directives["blendfunc"]?.[0];
      if (blend) stage.blendFunc = blend;
      const rgb = directives["rgbgen"]?.[0];
      if (rgb) stage.rgbGen = rgb;
      const alpha = directives["alphagen"]?.[0];
      if (alpha) stage.alphaGen = alpha;
      if (directives["tcmod"]?.length) stage.tcMod = directives["tcmod"];
      const depthWrite = directives["depthwrite"]?.[0];
      if (depthWrite) stage.depthWrite = depthWrite;
      const depthFunc = directives["depthfunc"]?.[0];
      if (depthFunc) stage.depthFunc = depthFunc;
      def.stages.push(stage);
    }
    out.push(def);
  }
  return out;
}

/** Human-readable stage line for preview lists. */
export function describeShaderStage(stage: ShaderPreviewStage): string {
  return [
    `Stage ${stage.index}`,
    stage.map ? `map=${stage.map}` : "map=(none)",
    stage.blendFunc ? `blendFunc=${stage.blendFunc}` : "blendFunc=GL_ONE GL_ZERO",
    stage.rgbGen ? `rgbGen=${stage.rgbGen}` : null,
    stage.alphaGen ? `alphaGen=${stage.alphaGen}` : null,
    stage.tcMod?.length ? `tcMod=${stage.tcMod.join("; ")}` : null,
  ].filter(Boolean).join(" · ");
}
