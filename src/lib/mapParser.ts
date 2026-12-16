// EmBeeMap .map parser — implements specs/map-parser-spec.md (v1 brushes;
// patchDef2 surfaces preserved since Track P — terrain still skipped).
// Pure TS, no deps. Tokenizer preserves raw kv strings for lossless round-trip.

import type { Brush, BrushPlane, EntityInstance, MapDoc, Patch } from "../types/entities";
import { patchDegeneracy } from "./patch";

let idCounter = 0;
const newId = () => `e${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

interface Token { type: "brace" | "paren" | "string" | "bare"; value: string; line: number }

function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let i = 0, line = 1;
  const push = (t: Token) => tokens.push(t);
  while (i < text.length) {
    const c = text[i];
    if (c === "\n") { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && text[i + 1] === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (c === "{" || c === "}") { push({ type: "brace", value: c, line }); i++; continue; }
    if (c === "(" || c === ")") { push({ type: "paren", value: c, line }); i++; continue; }
    if (c === '"') {
      let j = i + 1, s = "";
      while (j < text.length && text[j] !== '"') { s += text[j]; j++; }
      if (text[j] !== '"') throw new Error(`E101 unterminated string at line ${line}`);
      push({ type: "string", value: s, line });
      i = j + 1;
      continue;
    }
    // bare token: texture path, number, patchDef2, etc.
    let j = i, s = "";
    while (j < text.length && !/\s/.test(text[j]) && !"{}()\"".includes(text[j])) { s += text[j]; j++; }
    if (s.length) { push({ type: "bare", value: s, line }); i = j; continue; }
    i++;
  }
  return tokens;
}

function parseVec3(s: string, line: number): [number, number, number] {
  const p = s.trim().split(/\s+/).map(Number);
  if (p.length !== 3 || p.some(Number.isNaN)) throw new Error(`E101 bad vec3 "${s}" at line ${line}`);
  return [p[0], p[1], p[2]];
}

const fmtNum = (n: number, decimals = 3): string => {
  if (!Number.isFinite(n)) return "0";
  const f = 10 ** decimals;
  const r = Math.round(n * f) / f;
  return String(r === 0 ? 0 : r);
};

export interface ParseWarnings { code: string; message: string; line?: number }

export function parseMap(text: string, mapName: string): { doc: MapDoc; warnings: ParseWarnings[] } {
  const tokens = tokenize(text);
  const warnings: ParseWarnings[] = [];
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const entities: { fields: Record<string, string>; brushes: Brush[]; patches: Patch[]; line: number }[] = [];

  // patchDef2 block parser (consumes the inner block; the outer block's
  // closing brace is handled by the brush-block loop in the caller).
  // Header fields 3-5 are parsed and discarded (convert always emits
  // 0 0 0 — tessSize is a shader directive, never a patch-header value).
  const parsePatch = (patchTok: Token): Patch => {
    const err = (what: string, tok?: Token): Error =>
      new Error(`E105 malformed patchDef2: ${what} at line ${tok?.line ?? patchTok.line}`);
    const expectBrace = (v: string, what: string): Token => {
      const t = next();
      if (!t || t.type !== "brace" || t.value !== v) throw err(`expected ${what}`, t);
      return t;
    };
    const expectParen = (v: string, what: string): Token => {
      const t = next();
      if (!t || t.type !== "paren" || t.value !== v) throw err(`expected ${what}`, t);
      return t;
    };
    const num = (what: string): number => {
      const t = next();
      if (!t || (t.type !== "bare" && t.type !== "string")) throw err(`expected ${what}`, t);
      const v = Number(t.value);
      if (!Number.isFinite(v)) throw err(`non-numeric ${what} "${t.value}"`, t);
      return v;
    };
    expectBrace("{", "patch opening '{'");
    const sh = next();
    if (!sh || (sh.type !== "bare" && sh.type !== "string")) throw err("expected shader token", sh);
    expectParen("(", "header '('");
    const head: number[] = [];
    for (let i = 0; i < 5; i++) head.push(num("header value"));
    expectParen(")", "header ')'");
    const w = head[0]!, h = head[1]!;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > 128 || h > 128 || w * h > 16384) {
      throw err(`bad grid size ${w}x${h}`);
    }
    expectParen("(", "grid '('");
    const verts: Patch["verts"] = [];
    for (let r = 0; r < w; r++) {
      expectParen("(", "grid row '('");
      for (let c = 0; c < h; c++) {
        expectParen("(", "control vert '('");
        const xyz: [number, number, number] = [num("x"), num("y"), num("z")];
        const uv: [number, number] = [num("s"), num("t")];
        expectParen(")", "control vert ')'");
        verts.push({ xyz, uv });
      }
      expectParen(")", "grid row ')'");
    }
    expectParen(")", "grid ')'");
    // Optional epair tail (brush-primitives format) — tolerated, dropped.
    if (peek()?.type === "string" && tokens[pos + 1]?.type === "string") { next(); next(); }
    expectBrace("}", "patch closing '}'");
    return { width: w, height: h, shader: sh.value, verts };
  };

  while (pos < tokens.length) {
    const t = next();
    if (t.type !== "brace" || t.value !== "{") throw new Error(`E101 expected '{' at line ${t.line}`);
    const fields: Record<string, string> = {};
    const brushes: Brush[] = [];
    const patches: Patch[] = [];
    const entityLine = t.line;
    for (;;) {
      const h = peek();
      if (!h) throw new Error("E101 unbalanced braces: unexpected EOF inside entity");
      if (h.type === "brace" && h.value === "}") { next(); break; }
      if (h.type === "brace" && h.value === "{") {
        // brush block
        next(); // consume {
        const planes: BrushPlane[] = [];
        const patchesBeforeBlock = patches.length;
        for (;;) {
          const b = peek();
          if (!b) throw new Error("E101 unbalanced braces inside brush");
          if (b.type === "brace" && b.value === "}") { next(); break; }
          if (b.type === "paren" && b.value === "(") {
            if (patches.length > patchesBeforeBlock) throw new Error(`E105 patchDef2 mixed into brush block at line ${b.line}`);
            const nums: number[] = [];
            for (let k = 0; k < 3; k++) {
              const o = next();
              if (o.type !== "paren" || o.value !== "(") throw new Error(`E101 expected '(' at line ${o.line}`);
              const coords: number[] = [];
              for (let n = 0; n < 3; n++) {
                const num = next();
                if (num.type !== "bare" && num.type !== "string") throw new Error(`E104 bad plane coord at line ${num.line}`);
                const v = Number(num.value);
                if (Number.isNaN(v)) throw new Error(`E104 non-numeric plane coord at line ${num.line}`);
                coords.push(v);
              }
              const c = next();
              if (c.type !== "paren" || c.value !== ")") throw new Error(`E101 expected ')' at line ${c.line}`);
              nums.push(...coords);
            }
            // texture + numbers
            const tex = next();
            if (tex.type !== "bare" && tex.type !== "string") throw new Error(`E104 missing texture at line ${tex.line}`);
            const rest: number[] = [];
            for (let n = 0; n < 5; n++) {
              const q = peek();
              if (q && (q.type === "bare" || q.type === "string") && q.value !== "(" && q.value !== "{" && q.value !== "}") {
                const v = Number(next().value);
                rest.push(Number.isNaN(v) ? 0 : v);
              } else break;
            }
            // optional contents/flags/value
            const extra: number[] = [];
            for (let n = 0; n < 3; n++) {
              const q = peek();
              if (q && (q.type === "bare") && /^-?\d+$/.test(q.value)) { extra.push(Number(next().value)); }
              else break;
            }
            planes.push({
              p1: [nums[0], nums[1], nums[2]],
              p2: [nums[3], nums[4], nums[5]],
              p3: [nums[6], nums[7], nums[8]],
              texture: tex.value,
              xOff: rest[0] ?? 0, yOff: rest[1] ?? 0, rotation: rest[2] ?? 0,
              xScale: rest[3] ?? 1, yScale: rest[4] ?? 1,
              contents: extra[0], surfaceFlags: extra[1], value: extra[2]
            });
          } else if (b.type === "bare" && (b.value === "patchDef2" || b.value === "terrain" || b.value === "terrainDef")) {
            if (b.value === "patchDef2") {
              if (planes.length > 0) throw new Error(`E105 patchDef2 mixed into brush block at line ${b.line}`);
              next(); // consume patchDef2
              const patch = parsePatch(b);
              patches.push(patch);
              const degen = patchDegeneracy(patch);
              if (degen) warnings.push({ code: "W111", message: `Degenerate patchDef2 (${degen}) at line ${b.line} — q3map2 will drop it at compile`, line: b.line });
              continue;
            }
            warnings.push({ code: "W105", message: `Skipped unsupported ${b.value} block (v2 feature)`, line: b.line });
            // Skip the balanced patch block (the brush '{' was already consumed; patch '{' comes next).
            let depth = 0;
            while (pos < tokens.length) {
              const x = next();
              if (x.type === "brace" && x.value === "{") depth++;
              if (x.type === "brace" && x.value === "}") {
                depth--;
                if (depth <= 0) break;
              }
            }
            continue; // keep parsing further planes/blocks; patch-only brushes are dropped below
          } else {
            throw new Error(`E104 unexpected token "${b.value}" in brush at line ${b.line}`);
          }
        }
        if (planes.length === 0) continue; // empty or patch-only block (patches already recorded)
        if (planes.length < 3) throw new Error(`E104 brush with <3 planes at line ${entityLine}`);
        brushes.push({ planes });
        continue;
      }
      // kv pair: two consecutive strings
      if (h.type === "string") {
        const k = next().value;
        const v = peek();
        if (!v || v.type !== "string") throw new Error(`E101 expected value string for key "${k}" at line ${h.line}`);
        next();
        fields[k] = v.value;
        continue;
      }
      throw new Error(`E101 unexpected token "${h.value}" at line ${h.line}`);
    }
    entities.push({ fields, brushes, patches, line: entityLine });
  }

  if (entities.length === 0) throw new Error("E103 empty map: no entities");
  if (entities[0].fields["classname"] !== "worldspawn") throw new Error("E103 first entity must be worldspawn");

  const [world, ...rest] = entities;
  const doc: MapDoc = {
    mapName,
    worldspawn: { ...world.fields },
    worldBrushes: world.brushes,
    worldPatches: world.patches,
    waypoints: { nodes: [] },
    cameraBookmarks: [],
    entities: rest.map((e) => {
      if (!e.fields["classname"]) throw new Error(`E102 entity missing classname at line ${e.line}`);
      const inst: EntityInstance = { id: newId(), classname: e.fields["classname"], fields: { ...e.fields } };
      if (e.fields["origin"]) {
        try { inst.origin = parseVec3(e.fields["origin"], e.line); } catch { /* keep raw, validator flags */ }
      }
      if (e.brushes.length) inst.brushes = e.brushes;
      if (e.patches.length) inst.patches = e.patches;
      return inst;
    })
  };
  return { doc, warnings };
}

export function serializeMap(doc: MapDoc): string {
  const out: string[] = [];
  const kv = (k: string, v: string) => `  "${k}" "${v}"`;
  const fmtPatch = (p: Patch): string[] => {
    const lines = ["  {", "    patchDef2", "    {", `      ${p.shader}`, `      ( ${p.width} ${p.height} 0 0 0 )`, "      ("];
    for (let r = 0; r < p.width; r++) {
      const row = p.verts.slice(r * p.height, (r + 1) * p.height)
        .map((v) => `( ${fmtNum(v.xyz[0], 6)} ${fmtNum(v.xyz[1], 6)} ${fmtNum(v.xyz[2], 6)} ${fmtNum(v.uv[0], 6)} ${fmtNum(v.uv[1], 6)} )`)
        .join(" ");
      lines.push(`        ( ${row} )`);
    }
    lines.push("      )", "    }", "  }");
    return lines;
  };
  // worldspawn
  out.push("{");
  const wKeys = Object.keys(doc.worldspawn).sort((a, b) =>
    a === "classname" ? -1 : b === "classname" ? 1 : a.localeCompare(b));
  for (const k of wKeys) out.push(kv(k, doc.worldspawn[k]));
  for (const b of doc.worldBrushes) {
    out.push("  {");
    for (const p of b.planes) {
      const f = (v: [number, number, number]) => `( ${fmtNum(v[0])} ${fmtNum(v[1])} ${fmtNum(v[2])} )`;
      const extra = [p.contents, p.surfaceFlags, p.value].every((x) => x === undefined)
        ? "" : ` ${p.contents ?? 0} ${p.surfaceFlags ?? 0} ${p.value ?? 0}`;
      out.push(`    ${f(p.p1)} ${f(p.p2)} ${f(p.p3)} ${p.texture} ${fmtNum(p.xOff)} ${fmtNum(p.yOff)} ${fmtNum(p.rotation)} ${fmtNum(p.xScale)} ${fmtNum(p.yScale)}${extra}`);
    }
    out.push("  }");
  }
  for (const p of doc.worldPatches ?? []) out.push(...fmtPatch(p));
  out.push("}");
  for (const e of doc.entities) {
    out.push("{");
    const keys = Object.keys(e.fields).sort((a, b) =>
      a === "classname" ? -1 : b === "classname" ? 1 : a === "origin" ? -1 : b === "origin" ? 1 : a.localeCompare(b));
    for (const k of keys) out.push(kv(k, e.fields[k]));
    for (const b of e.brushes ?? []) {
      out.push("  {");
      for (const p of b.planes) {
        const f = (v: [number, number, number]) => `( ${fmtNum(v[0])} ${fmtNum(v[1])} ${fmtNum(v[2])} )`;
        out.push(`    ${f(p.p1)} ${f(p.p2)} ${f(p.p3)} ${p.texture} ${fmtNum(p.xOff)} ${fmtNum(p.yOff)} ${fmtNum(p.rotation)} ${fmtNum(p.xScale)} ${fmtNum(p.yScale)}`);
      }
      out.push("  }");
    }
    for (const p of e.patches ?? []) out.push(...fmtPatch(p));
    out.push("}");
  }
  return out.join("\n") + "\n";
}

/**
 * Compiler-adapted .map text for this q3map2 build (NetRadiant-custom 2.5.17n,
 * `-game ja`): it prepends `textures/` to every brush texture token when
 * baking BSP shader names, so tokens must be prefix-less (`kenney/wall`,
 * `system/trigger`) or the BSP ends up with `textures/textures/...` and the
 * game checkers every surface. Verified empirically: prefix-less input yields
 * correct single-prefix shader names with zero image warnings; stock JA BSPs
 * carry single-prefix names. Editor files, the asset index, and `export-map`
 * keep the standard prefixed form — only the staged compile copy is adapted.
 */
export function serializeMapForCompiler(doc: MapDoc): string {
  return serializeMap(doc)
    .replace(
      /^(\s*\(.+\)\s+\(.+\)\s+\(.+\)\s+)[Tt][Ee][Xx][Tt][Uu][Rr][Ee][Ss]\//gm,
      "$1"
    )
    // Patch shader lines (bare token at line start) need the same strip:
    // ParsePatch unconditionally prepends textures/. Line-anchored, so kv
    // lines (quote first) and brush lines (paren first) cannot match.
    .replace(/^(\s*)[Tt][Ee][Xx][Tt][Uu][Rr][Ee][Ss]\//gm, "$1");
}
