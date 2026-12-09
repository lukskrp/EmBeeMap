// EmBeeMap .map subset parser — implements specs/map-parser-spec.md (v1: brushes only, no patches).
// Pure TS, no deps. Tokenizer preserves raw kv strings for lossless round-trip.

import type { Brush, BrushPlane, EntityInstance, MapDoc } from "../types/entities";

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

const fmtNum = (n: number): string => {
  if (!Number.isFinite(n)) return "0";
  const r = Math.round(n * 1000) / 1000;
  return String(r);
};

export interface ParseWarnings { code: string; message: string; line?: number }

export function parseMap(text: string, mapName: string): { doc: MapDoc; warnings: ParseWarnings[] } {
  const tokens = tokenize(text);
  const warnings: ParseWarnings[] = [];
  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  const entities: { fields: Record<string, string>; brushes: Brush[]; line: number }[] = [];

  while (pos < tokens.length) {
    const t = next();
    if (t.type !== "brace" || t.value !== "{") throw new Error(`E101 expected '{' at line ${t.line}`);
    const fields: Record<string, string> = {};
    const brushes: Brush[] = [];
    const entityLine = t.line;
    for (;;) {
      const h = peek();
      if (!h) throw new Error("E101 unbalanced braces: unexpected EOF inside entity");
      if (h.type === "brace" && h.value === "}") { next(); break; }
      if (h.type === "brace" && h.value === "{") {
        // brush block
        next(); // consume {
        const planes: BrushPlane[] = [];
        for (;;) {
          const b = peek();
          if (!b) throw new Error("E101 unbalanced braces inside brush");
          if (b.type === "brace" && b.value === "}") { next(); break; }
          if (b.type === "paren" && b.value === "(") {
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
          } else if (b.type === "bare" && (b.value === "patchDef2" || b.value === "terrain")) {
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
        if (planes.length === 0) continue; // patch-only brush: dropped (W105 already recorded)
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
    entities.push({ fields, brushes, line: entityLine });
  }

  if (entities.length === 0) throw new Error("E103 empty map: no entities");
  if (entities[0].fields["classname"] !== "worldspawn") throw new Error("E103 first entity must be worldspawn");

  const [world, ...rest] = entities;
  const doc: MapDoc = {
    mapName,
    worldspawn: { ...world.fields },
    worldBrushes: world.brushes,
    waypoints: { nodes: [] },
    cameraBookmarks: [],
    entities: rest.map((e) => {
      if (!e.fields["classname"]) throw new Error(`E102 entity missing classname at line ${e.line}`);
      const inst: EntityInstance = { id: newId(), classname: e.fields["classname"], fields: { ...e.fields } };
      if (e.fields["origin"]) {
        try { inst.origin = parseVec3(e.fields["origin"], e.line); } catch { /* keep raw, validator flags */ }
      }
      if (e.brushes.length) inst.brushes = e.brushes;
      return inst;
    })
  };
  return { doc, warnings };
}

export function serializeMap(doc: MapDoc): string {
  const out: string[] = [];
  const kv = (k: string, v: string) => `  "${k}" "${v}"`;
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
  return serializeMap(doc).replace(
    /^(\s*\(.+\)\s+\(.+\)\s+\(.+\)\s+)[Tt][Ee][Xx][Tt][Uu][Rr][Ee][Ss]\//gm,
    "$1"
  );
}
