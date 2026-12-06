// .mbtc parse + serialize + defaults.
// Format (tolerant reader: values may be bare or "quoted"):
//
//   name "My Team"
//   TimePeriod 0
//   EUAllowed 0
//   FriendlyShader "gfx/2d/..."
//   Classes
//   {
//       class1 some_soldier
//       class2 some_other
//   }
//   SubclassesForClass1
//   {
//       Subclass1 some_variant
//   }
//
// Engine rules (bg_saga.c): name required, >=1 class required, whole file < 4096 bytes.

import { MAX_TEAM_FILE_LEN, type TeamConfig } from "../types/teamconfig";

export const TIME_PERIODS = [
  { value: 0, label: "All eras (NOTIMESET)" },
  { value: 1, label: "Ancient" },
  { value: 2, label: "Pre-PT" },
  { value: 4, label: "TPM" },
  { value: 8, label: "AOTC" },
  { value: 16, label: "EPIII" },
  { value: 32, label: "ANH" },
  { value: 64, label: "ESB" },
  { value: 128, label: "ESB post-carbonite" },
  { value: 256, label: "ROTJ" },
  { value: 512, label: "Post-OT" }
] as const;

/**
 * Verified stock MBAssets3 Siege class rosters (MBII/TextAssets Siege1_Rebel /
 * Siege1_Imperial .mbtc). These are real .mbch base names — no base assets are
 * bundled; the game must already own them. Sides stay generic Team 1 / Team 2.
 */
export const STOCK_SIEGE_ROSTERS: Record<1 | 2, readonly string[]> = {
  1: ["Siege_RebelInfantry", "Siege_Wookiee", "Siege_RebelDemo", "Siege_RebelSniper", "Siege_RebelTech", "Siege_JediGuardian"],
  2: ["Siege_Snowtrooper", "Siege_RocketTrooper", "Siege_ImperialDemo", "Siege_ImperialSniper", "Siege_ImpTech", "Siege_DarkJediInvader"],
};

/** Replace a team config's classes with a verified stock roster (keeps other keys). */
export function applyStockRoster(cfg: TeamConfig, side: 1 | 2): TeamConfig {
  return { ...cfg, classes: STOCK_SIEGE_ROSTERS[side].map((className) => ({ className, subclasses: [] })) };
}

export function createDefaultTeamConfig(fileName: string, displayName: string, side: 1 | 2 = 1): TeamConfig {
  return {
    fileName,
    name: displayName,
    timePeriod: 0,
    euAllowed: 0,
    classes: STOCK_SIEGE_ROSTERS[side].slice(0, 1).map((className) => ({ className, subclasses: [] }))
  };
}

function tokenizeMbtc(text: string): string[] {
  // Strips // comments; splits on whitespace/braces, keeps "quoted strings" whole.
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      continue;
    }
    if (/\s/.test(c) || c === "\n") { i++; continue; }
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

/** Parse .mbtc text. Throws on structural errors. Unknown keys are ignored (forward-compat). */
export function parseMbtc(text: string, fileName: string): TeamConfig {
  const t = tokenizeMbtc(text);
  let pos = 0;
  const cfg: TeamConfig = { fileName, name: "", timePeriod: 0, euAllowed: 0, classes: [] };
  const readValue = (): string => {
    if (pos >= t.length) throw new Error("unexpected EOF in .mbtc");
    return t[pos++];
  };
  const readGroup = (): string[] => {
    if (t[pos] !== "{") throw new Error(`expected '{' at token ${pos}, got '${t[pos]}'`);
    pos++;
    const inner: string[] = [];
    while (pos < t.length && t[pos] !== "}") inner.push(t[pos++]);
    if (t[pos] !== "}") throw new Error("unbalanced '{' in .mbtc");
    pos++;
    return inner;
  };
  const classNames: string[] = [];
  const subclassGroups = new Map<number, string[]>();
  while (pos < t.length) {
    const key = t[pos++];
    if (key === "Classes") {
      const g = readGroup();
      for (let k = 0; k + 1 < g.length; k += 2) {
        const m = /^class(\d+)$/i.exec(g[k]);
        if (m) classNames[Number(m[1]) - 1] = g[k + 1];
      }
    } else if (/^SubclassesForClass\d+$/i.test(key)) {
      const idx = Number(/(\d+)$/.exec(key)![1]) - 1;
      const g = readGroup();
      const subs: string[] = [];
      for (let k = 0; k + 1 < g.length; k += 2) {
        if (/^Subclass\d+$/i.test(g[k])) subs.push(g[k + 1]);
      }
      subclassGroups.set(idx, subs);
    } else if (key === "name") cfg.name = readValue();
    else if (key === "TimePeriod") cfg.timePeriod = Number(readValue()) || 0;
    else if (key === "EUAllowed") cfg.euAllowed = readValue() === "1" ? 1 : 0;
    else if (key === "FriendlyShader") cfg.friendlyShader = readValue();
    else {
      // Unknown paired value or stray group: skip one value or one group.
      if (t[pos] === "{") readGroup();
      else if (pos < t.length) pos++;
    }
  }
  cfg.classes = classNames
    .filter((c) => c && c.length > 0)
    .map((className, i) => ({ className, subclasses: subclassGroups.get(i) ?? [] }));
  return cfg;
}

const q = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export interface MbtcExport { text: string; errors: string[]; warnings: string[] }

/** Serialize to canonical .mbtc. Errors on engine rule violations (name/classes/4096 cap). */
export function serializeMbtc(cfg: TeamConfig): MbtcExport {
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!cfg.name) errors.push(`${cfg.fileName}.mbtc: missing name (engine drops the file)`);
  if (cfg.classes.length === 0) errors.push(`${cfg.fileName}.mbtc: no classes (engine: "Team defined with no allowable classes")`);
  if (!/^[A-Za-z0-9_-]+$/.test(cfg.fileName)) errors.push(`bad fileName "${cfg.fileName}" (use [A-Za-z0-9_-])`);
  const L: string[] = [];
  L.push(`name ${q(cfg.name)}`);
  L.push(`TimePeriod ${cfg.timePeriod}`);
  L.push(`EUAllowed ${cfg.euAllowed}`);
  if (cfg.friendlyShader) L.push(`FriendlyShader ${q(cfg.friendlyShader)}`);
  L.push("Classes");
  L.push("{");
  cfg.classes.forEach((c, i) => {
    if (!c.className) errors.push(`${cfg.fileName}.mbtc: class${i + 1} is empty`);
    else L.push(`    class${i + 1} ${c.className}`);
  });
  L.push("}");
  cfg.classes.forEach((c, i) => {
    if (c.subclasses.length === 0) return;
    L.push(`SubclassesForClass${i + 1}`);
    L.push("{");
    c.subclasses.forEach((s, k) => L.push(`    Subclass${k + 1} ${s}`));
    L.push("}");
  });
  L.push("");
  const text = L.join("\n");
  if (text.length >= MAX_TEAM_FILE_LEN) {
    errors.push(`${cfg.fileName}.mbtc is ${text.length} bytes, engine limit is ${MAX_TEAM_FILE_LEN} (file ignored)`);
  }
  for (const c of cfg.classes) {
    if (c.className && !/^[A-Za-z0-9_/-]+$/.test(c.className)) {
      warnings.push(`${cfg.fileName}.mbtc: class "${c.className}" has unusual characters (must match a .mbch base name)`);
    }
  }
  return { text, errors, warnings };
}
