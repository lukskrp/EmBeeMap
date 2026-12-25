// Template-driven validation for FA game text.
// Rule sources: specs/fa-authoring-spec.md sections 9-10 and the local MBII source.
import { encodeFaText } from "../fa/encoding";
import { FA_LIMITS } from "../fa/limits";
import {
  isBlockToken, isKeyValueToken, serializeToken, walkTokens, type FaKeyValueToken, type FaToken,
} from "../fa/token";
import { generateClassDescription } from "./description";
import { createDiagnostic, sortDiagnostics, type GameDataDiagnostic } from "./diagnostics";
import type { EnumRegistry } from "./enums";
import {
  findFieldDescriptor, findKeyValueTokens, getBlockScalarValues, getFieldBlocks,
  getScalarValue, listEntries, templateForFile, type FaEntry,
} from "./format";
import type { GameFile } from "./gameFile";
import { computePointBuy } from "./power";
import { BUILTIN_TEMPLATE_REGISTRY, type TemplateRegistry } from "./registry";
import { RESOURCE_NAMES } from "./resources";
import { findUnboundSpecials } from "./specials";
import type { FieldTemplate } from "./template";

export interface ValidationOptions {
  registry?: TemplateRegistry;
  enums?: EnumRegistry;
  /** Opt-in advisory contrast of existing description against generated output. */
  checkDescription?: boolean;
}

const COMPOUND_TYPES = new Set([
  "block", "blockList", "classList", "rawBlockList", "anonymousBlocks",
]);

const FILE_LIMITS: Record<string, number> = {
  mbch: FA_LIMITS.MBCH_FILE,
  mbtc: FA_LIMITS.MBTC_FILE,
  scl: FA_LIMITS.SCL_FILE,
  team: FA_LIMITS.TEAM_FILE,
  siege: FA_LIMITS.SIEGE_FILE,
};

const WEAPON_INFO_REQUIRED = [
  "WeaponToReplace", "WeaponBasedOff", "NewWorldModel", "NewViewModel", "Icon",
];
const FORCE_INFO_REQUIRED = ["ForceToReplace", "Icon"];
const CUSTOM_SKILL_SLOTS = 45;

export function isScalarField(field: FieldTemplate): boolean {
  return !COMPOUND_TYPES.has(field.type);
}

/** Whole-file byte limit for a format, or undefined for unbounded formats. */
export function fileByteLimit(format: string): number | undefined {
  return FILE_LIMITS[format.toLowerCase()];
}

function pushDiag(
  out: GameDataDiagnostic[],
  input: Omit<GameDataDiagnostic, "file" | "severity"> & { severity?: GameDataDiagnostic["severity"] },
  file: GameFile,
): void {
  out.push(createDiagnostic({ ...input, file: file.virtualPath }));
}

function checkLimit(
  out: GameDataDiagnostic[],
  file: GameFile,
  limit: number,
  bytes: number,
  label: string,
  errorCode: "FL001" | "FL002",
  extra: { block?: string; blockIndex?: number } = {},
): void {
  if (bytes >= limit) {
    pushDiag(out, {
      code: errorCode, severity: "error", ...extra,
      message: `${label} is ${bytes} bytes; the engine limit is ${limit} bytes`,
    }, file);
  } else if (limit - bytes <= 256) {
    pushDiag(out, {
      code: "FL004", severity: "warning", ...extra,
      message: `${label} is ${bytes}/${limit} bytes, approaching the engine limit`,
    }, file);
  }
}

function scalarTokensFor(file: GameFile, entry: FaEntry, fieldName: string): FaKeyValueToken[] {
  const primary = findKeyValueTokens(entry.scope, fieldName);
  if (primary.length > 0) return primary;
  if (entry.template.entryType === "file" && entry.header) {
    return findKeyValueTokens(file.document.tokens, fieldName);
  }
  return [];
}

function rangeMessage(field: FieldTemplate, value: number): string | null {
  if (field.min !== undefined && value < field.min) return `is below minimum ${field.min}`;
  if (field.max !== undefined && value > field.max) return `is above maximum ${field.max}`;
  return null;
}

function validateScalarField(
  file: GameFile,
  field: FieldTemplate,
  tokens: FaKeyValueToken[],
  enums: EnumRegistry,
  out: GameDataDiagnostic[],
): void {
  if (tokens.length === 0) {
    if (field.required) {
      pushDiag(out, {
        code: "FD011", severity: "error", key: field.field,
        message: `required value "${field.field}" is missing`,
      }, file);
    }
    return;
  }
  if (field.required && tokens.every(t => !t.value.trim())) {
    pushDiag(out, {
      code: "FD011", severity: "error", key: field.field, line: tokens[0].line,
      message: `required value "${field.field}" is blank`,
    }, file);
  }

  tokens.forEach((token, valueIndex) => {
    const raw = token.value;
    const value = raw.trim();
    const base = { key: field.field, valueIndex, line: token.line };
    if (value.length === 0) return;
    if (raw.includes('"')) {
      pushDiag(out, { ...base, code: "FD012", severity: "error", message: "value cannot contain a double quote" }, file);
      return;
    }
    const type = field.type;
    if (type === "int" || type === "bitmask") {
      if (!/^-?\d+$/.test(value)) {
        pushDiag(out, {
          ...base, code: type === "int" ? "FD001" : "FD006", severity: "error",
          message: type === "int" ? `"${raw}" is not a valid integer` : `"${raw}" is not a valid bitmask integer`,
        }, file);
        return;
      }
      const n = Number(value);
      const problem = rangeMessage(field, n);
      if (problem) pushDiag(out, {
        ...base, code: type === "int" ? "FD001" : "FD006", severity: "error",
        message: `"${raw}" ${problem}`,
      }, file);
      return;
    }
    if (type === "float") {
      const n = Number(value);
      if (!Number.isFinite(n)) {
        pushDiag(out, { ...base, code: "FD002", severity: "error", message: `"${raw}" is not a finite number` }, file);
        return;
      }
      const problem = rangeMessage(field, n);
      if (problem) pushDiag(out, { ...base, code: "FD002", severity: "error", message: `"${raw}" ${problem}` }, file);
      return;
    }
    if (type === "bool") {
      if (!/^(0|1|true|false)$/i.test(value) && !Number.isFinite(Number(value))) {
        pushDiag(out, { ...base, code: "FD003", severity: "error", message: `"${raw}" is not a boolean token` }, file);
      }
      return;
    }
    if (type === "enum") {
      const enumId = field.enumRef!;
      // Unknown resource values are reported once as FG004 (treated as NONE).
      if (enumId === "resources" && !enums.hasValue(enumId, value)) return;
      if (!enums.hasValue(enumId, value)) {
        const suggestion = enums.suggest(enumId, value);
        pushDiag(out, {
          ...base, code: "FD004", severity: "error",
          message: `"${raw}" is not an allowed ${enumId} value${suggestion ? ` (did you mean ${suggestion}?)` : ""}`,
        }, file);
      }
      return;
    }
    if (type === "enumFlags") {
      if (value === "0") return;
      const enumId = field.enumRef!;
      for (const part of value.split("|")) {
        const tokenValue = part.trim();
        if (!tokenValue) continue;
        if (!enums.hasValue(enumId, tokenValue)) {
          const suggestion = enums.suggest(enumId, tokenValue);
          pushDiag(out, {
            ...base, code: "FD005", severity: "error",
            message: `"${tokenValue}" is not an allowed ${enumId} value${suggestion ? ` (did you mean ${suggestion}?)` : ""}`,
          }, file);
        }
      }
      return;
    }
    if (type === "enumLevels") {
      const enumId = field.enumRef!;
      const minLevel = field.minLevel ?? 1;
      const maxLevel = field.maxLevel ?? 5;
      for (const part of value.split("|")) {
        const item = part.trim();
        if (!item || item === "0") continue;
        const standalone = field.standaloneValues?.some(v => v.toLowerCase() === item.toLowerCase());
        if (standalone) continue;
        const comma = item.indexOf(",");
        const id = (comma >= 0 ? item.slice(0, comma) : item).trim();
        if (!enums.hasValue(enumId, id)) {
          const suggestion = enums.suggest(enumId, id);
          pushDiag(out, {
            ...base, code: "FD005", severity: "error",
            message: `"${id}" is not an allowed ${enumId} value${suggestion ? ` (did you mean ${suggestion}?)` : ""}`,
          }, file);
          continue;
        }
        if (comma >= 0) {
          const level = Number(item.slice(comma + 1).trim());
          if (!Number.isInteger(level) || level < minLevel || level > maxLevel) {
            pushDiag(out, {
              ...base, code: "FD005", severity: "error",
              message: `"${item}" has a level outside ${minLevel}..${maxLevel}`,
            }, file);
          }
        }
      }
      return;
    }
    if (type === "vector3") {
      const parts = value.split(/\s+/);
      if (parts.length !== 3 || parts.some(p => !Number.isFinite(Number(p)))) {
        pushDiag(out, { ...base, code: "FD007", severity: "error", message: `"${raw}" is not three finite numbers` }, file);
      } else {
        for (const part of parts) {
          const problem = rangeMessage(field, Number(part));
          if (problem) {
            pushDiag(out, { ...base, code: "FD007", severity: "error", message: `"${raw}" ${problem}` }, file);
            break;
          }
        }
      }
    }
  });
}

function checkDuplicateKeys(file: GameFile, entry: FaEntry, scope: FaToken[], out: GameDataDiagnostic[]): void {
  const seen = new Map<string, FaKeyValueToken>();
  for (const token of scope) {
    if (!isKeyValueToken(token)) continue;
    const key = token.key.toLowerCase();
    if (seen.has(key)) {
      pushDiag(out, {
        code: "FD009", severity: "warning", key: token.key, line: token.line,
        message: `duplicate key "${token.key}" in the same scope`,
      }, file);
    } else {
      seen.set(key, token);
    }
  }
  // Known key without a value at the very end of the scope.
  const last = scope[scope.length - 1];
  if (last && isKeyValueToken(last) && !last.hasValue && findFieldDescriptor(entry.template, last.key)) {
    pushDiag(out, {
      code: "FA004", severity: "error", key: last.key, line: last.line,
      message: `"${last.key}" has no value at the end of its block`,
    }, file);
  }
}

function checkDuplicateBlocks(file: GameFile, scope: FaToken[], out: GameDataDiagnostic[]): void {
  const seen = new Set<string>();
  for (const token of scope) {
    if (!isBlockToken(token) || !token.key) continue;
    const key = token.key.toLowerCase();
    if (seen.has(key)) {
      pushDiag(out, {
        code: "FD010", severity: "warning", block: token.key, line: token.line,
        message: `duplicate block "${token.key}"`,
      }, file);
    } else seen.add(key);
  }
}

function checkUnknownKeys(file: GameFile, entry: FaEntry, scope: FaToken[], out: GameDataDiagnostic[]): void {
  for (const token of scope) {
    if (!isKeyValueToken(token)) continue;
    if (!findFieldDescriptor(entry.template, token.key)) {
      pushDiag(out, {
        code: "FD008", severity: "warning", key: token.key, line: token.line,
        message: `unknown key "${token.key}" for ${entry.template.format}; the original text is preserved`,
      }, file);
    }
  }
}

function checkBlockLimits(file: GameFile, entry: FaEntry, out: GameDataDiagnostic[]): void {
  const format = entry.template.format.toLowerCase();
  if (format !== "mbch") return;
  const header = entry.header ?? file.document.findBlock("ClassInfo");
  if (header) {
    const bytes = encodeFaText(serializeToken(header), file.encoding, false).length;
    checkLimit(out, file, FA_LIMITS.MBCH_CLASS_INFO, bytes, "ClassInfo block", "FL002",
      { block: header.key, blockIndex: 0 });
  }
  getFieldBlocks(file, entry, "weaponinfo").forEach((block, index) => {
    const bytes = encodeFaText(serializeToken(block), file.encoding, false).length;
    checkLimit(out, file, FA_LIMITS.MBCH_WEAPON_INFO, bytes, `${block.key} block`, "FL002",
      { block: block.key, blockIndex: index });
  });
  getFieldBlocks(file, entry, "forceinfo").forEach((block, index) => {
    const bytes = encodeFaText(serializeToken(block), file.encoding, false).length;
    checkLimit(out, file, FA_LIMITS.MBCH_FORCE_INFO, bytes, `${block.key} block`, "FL002",
      { block: block.key, blockIndex: index });
  });
  for (const token of walkTokens(file.document.tokens)) {
    if (!isKeyValueToken(token)) continue;
    const bytes = encodeFaText(token.value, file.encoding, false).length;
    if (bytes >= FA_LIMITS.MBCH_VALUE) {
      pushDiag(out, {
        code: "FL003", severity: "error", key: token.key, line: token.line,
        message: `value for "${token.key}" is ${bytes} bytes; limit is ${FA_LIMITS.MBCH_VALUE}`,
      }, file);
    }
  }
}

function checkMbchRequiredBlocks(file: GameFile, entry: FaEntry, out: GameDataDiagnostic[]): void {
  if (entry.template.format.toLowerCase() !== "mbch") return;
  getFieldBlocks(file, entry, "weaponinfo").forEach((block, index) => {
    for (const key of WEAPON_INFO_REQUIRED) {
      if (!(getBlockScalarValues(block, key)[0] ?? "").trim()) {
        pushDiag(out, {
          code: "FD011", severity: "error", block: block.key, blockIndex: index, key,
          message: `required value "${key}" is missing in ${block.key}`,
        }, file);
      }
    }
  });
  getFieldBlocks(file, entry, "forceinfo").forEach((block, index) => {
    for (const key of FORCE_INFO_REQUIRED) {
      if (!(getBlockScalarValues(block, key)[0] ?? "").trim()) {
        pushDiag(out, {
          code: "FD011", severity: "error", block: block.key, blockIndex: index, key,
          message: `required value "${key}" is missing in ${block.key}`,
        }, file);
      }
    }
  });
}

function checkTeamRequired(file: GameFile, entry: FaEntry, out: GameDataDiagnostic[]): void {
  const format = entry.template.format.toLowerCase();
  if (format !== "mbtc" && format !== "team") return;
  const classes = getFieldBlocks(file, entry, "classes");
  if (classes.length === 0 || !(getBlockScalarValues(classes[0], "class1")[0] ?? "").trim()) {
    pushDiag(out, {
      code: "FD011", severity: "error", block: "Classes", key: "class1",
      message: 'team requires a "Classes" block with a non-empty class1',
    }, file);
  }
  for (const block of classes) {
    for (const child of block.children) {
      if (isKeyValueToken(child) && /^class\d+$/i.test(child.key) && !child.value.trim()) {
        pushDiag(out, {
          code: "FD011", severity: "error", block: block.key, key: child.key, line: child.line,
          message: `class slot "${child.key}" is empty`,
        }, file);
      }
    }
  }
  for (const block of getFieldBlocks(file, entry, "subclassesforclass")) {
    for (const child of block.children) {
      if (isKeyValueToken(child) && /^subclass\d+$/i.test(child.key) && !child.value.trim()) {
        pushDiag(out, {
          code: "FD011", severity: "error", block: block.key, key: child.key, line: child.line,
          message: `subclass slot "${child.key}" is empty`,
        }, file);
      }
    }
  }
}

function checkCustomBuild(file: GameFile, entry: FaEntry, out: GameDataDiagnostic[]): void {
  if (entry.template.format.toLowerCase() !== "mbch") return;
  const custom = Number(getScalarValue(file, entry, "isCustomBuild") ?? "0") > 0;
  if (custom) {
    for (let i = 0; i < CUSTOM_SKILL_SLOTS; i++) {
      const skill = getScalarValue(file, entry, `c_att_skill_${i}`);
      if (skill === undefined || skill.trim() === "" || skill.trim() === "-1") continue;
      const names = getScalarValue(file, entry, `c_att_names_${i}`);
      const ranks = getScalarValue(file, entry, `c_att_ranks_${i}`);
      if (!names || !names.trim()) {
        pushDiag(out, {
          code: "FG001", severity: "error", key: `c_att_names_${i}`,
          message: `c_att_skill_${i} has no c_att_names_${i}`,
        }, file);
      }
      if (!ranks || !ranks.trim()) {
        pushDiag(out, {
          code: "FG001", severity: "error", key: `c_att_ranks_${i}`,
          message: `c_att_skill_${i} has no c_att_ranks_${i}`,
        }, file);
      }
    }
    const budget = computePointBuy(file.document);
    if (budget.overBudget) {
      pushDiag(out, {
        code: "FG003", severity: "error",
        message: `custom build spends ${budget.pointsSpent} points but mbPoints is ${budget.pointsTotal}`,
      }, file);
    }
  }
  const resource = getScalarValue(file, entry, "resource");
  if (resource && resource.trim() && resource.trim() !== "-1") {
    const known: readonly string[] = RESOURCE_NAMES;
    if (!known.some(k => k.toLowerCase() === resource.trim().toLowerCase())) {
      pushDiag(out, {
        code: "FG004", severity: "warning", key: "resource",
        message: `unknown resource "${resource}" is treated as RESOURCE_NONE`,
      }, file);
    }
  }
}

function checkSpecials(file: GameFile, entry: FaEntry, out: GameDataDiagnostic[]): void {
  if (entry.template.format.toLowerCase() !== "mbch") return;
  for (const item of findUnboundSpecials(file, entry)) {
    pushDiag(out, {
      code: "FG002", severity: "warning", key: "attributes",
      message: `${item.attribute} has no class special binding; set one of ${item.requiredSpecials.join(", ")} or a default for ${item.mbClass}`,
    }, file);
  }
}

/**
 * Validate one loaded game file.
 * Returns syntax, field, limit and class diagnostics sorted deterministically.
 */
export function validateGameFile(
  file: GameFile,
  options: ValidationOptions = {},
): GameDataDiagnostic[] {
  const registry = options.registry ?? BUILTIN_TEMPLATE_REGISTRY;
  const enums = options.enums ?? registry.enums;
  const out: GameDataDiagnostic[] = [];
  for (const d of file.document.diagnostics) {
    pushDiag(out, { code: d.code, severity: d.severity, line: d.line, message: d.message }, file);
  }
  const template = templateForFile(file, registry);
  if (!template || template.rawOnly) return sortDiagnostics(out);

  const format = template.format.toLowerCase();
  const fileLimit = FILE_LIMITS[format];
  if (fileLimit !== undefined) {
    checkLimit(out, file, fileLimit, file.toBytes().length, `${template.format} file`, "FL001");
  }
  const entries = listEntries(file, registry);
  if (entries.length === 0) {
    pushDiag(out, {
      code: "FD011", severity: "error",
      message: `${template.format} file has no named blocks`,
    }, file);
    return sortDiagnostics(out);
  }

  for (const entry of entries) {
    // Scope-level syntax/duplicate/unknown checks.
    checkDuplicateKeys(file, entry, entry.scope, out);
    checkUnknownKeys(file, entry, entry.scope, out);
    checkDuplicateBlocks(file, entry.scope, out);
    if (template.entryType === "file" && entry.header) {
      checkDuplicateBlocks(file, file.document.tokens, out);
    }

    // Scalar fields from the template.
    for (const field of template.fields) {
      if (!isScalarField(field)) continue;
      const tokens = scalarTokensFor(file, entry, field.field);
      validateScalarField(file, field, tokens, enums, out);
    }

    // Compound and format-specific checks.
    checkBlockLimits(file, entry, out);
    checkMbchRequiredBlocks(file, entry, out);
    checkTeamRequired(file, entry, out);
    checkCustomBuild(file, entry, out);
    checkSpecials(file, entry, out);

    if (options.checkDescription && format === "mbch") {
      const existing = getScalarValue(file, entry, "description");
      if (existing !== undefined && existing.trim() !== ""
        && existing !== generateClassDescription(file.document, enums)) {
        pushDiag(out, {
          code: "FG010", severity: "warning", key: "description",
          message: "description differs from the generated description",
        }, file);
      }
    }
  }
  return sortDiagnostics(out);
}

export function validateGameFiles(
  files: GameFile[],
  options: ValidationOptions = {},
): GameDataDiagnostic[] {
  return sortDiagnostics(files.flatMap(file => validateGameFile(file, options)));
}
