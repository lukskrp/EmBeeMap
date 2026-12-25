// Template-driven FA format projection: typed entries over a byte-exact document.
// The document remains the source of truth; form reads/writes go through these
// helpers so raw text and form values always stay in sync.
import {
  createBlockToken, createKeyValueToken, detectLineEnding, isBlockToken,
  isKeyValueToken, type FaBlockToken, type FaKeyValueToken, type FaToken,
} from "../fa/token";
import type { GameFile } from "./gameFile";
import { baseNameWithoutExtension, extensionOf } from "./profile";
import { BUILTIN_TEMPLATE_REGISTRY, type TemplateRegistry } from "./registry";
import type { FieldTemplate, ResolvedTemplate } from "./template";

export interface FaEntry {
  template: ResolvedTemplate;
  /** 0 for file entries; index among top-level named blocks for block entries. */
  index: number;
  entryName: string;
  /** Top-level block for block-entry formats; null for file formats. */
  block: FaBlockToken | null;
  /** Header block for file formats; null when top-level or block entry. */
  header: FaBlockToken | null;
  /** Token array that directly owns this entry's scalar fields. */
  scope: FaToken[];
}

export interface FieldDescriptor {
  template: FieldTemplate;
  dynamic: boolean;
}

export interface FormatCoverageRow {
  format: string;
  extensions: string[];
  entryType: "file" | "block";
  fields: number;
  rawOnly: boolean;
  source: string;
}

export function templateForFile(
  file: GameFile,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): ResolvedTemplate | null {
  return file.template ?? registry.getByExtension(extensionOf(file.virtualPath)) ?? null;
}

export function findFieldDescriptor(template: ResolvedTemplate, fieldName: string): FieldDescriptor | null {
  const direct = template.fieldMap.get(fieldName.toLowerCase());
  if (direct) return { template: direct, dynamic: false };
  for (const dynamic of template.dynamicFields) {
    if (new RegExp(dynamic.pattern, "i").test(fieldName)) {
      return { template: dynamic.field, dynamic: true };
    }
  }
  return null;
}

/**
 * List editable entries: one per file for file formats, one per top-level
 * named block for block-entry formats (.npc, .sab, .veh, .vwp, .shader).
 */
export function listEntries(
  file: GameFile,
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): FaEntry[] {
  const template = templateForFile(file, registry);
  if (!template) return [];
  const doc = file.document;
  if (template.entryType === "block") {
    const entries: FaEntry[] = [];
    let index = 0;
    for (const token of doc.tokens) {
      if (!isBlockToken(token) || token.key.length === 0) continue;
      let entryName = token.key;
      if (template.entryNameField) {
        const name = getScalarValuesInTokens(token.children, template.entryNameField)[0];
        if (name) entryName = name;
      }
      entries.push({
        template, index: index++, entryName,
        block: token, header: null, scope: token.children,
      });
    }
    return entries;
  }
  const header = template.header.topLevel
    ? null
    : doc.findBlock(template.header.block ?? "ClassInfo", 0);
  const scope = header ? header.children : doc.tokens;
  let entryName = template.entryNameField
    ? getScalarValuesInTokens(scope, template.entryNameField)[0]
    : undefined;
  if (!entryName && header && template.entryNameField) {
    entryName = getScalarValuesInTokens(doc.tokens, template.entryNameField)[0];
  }
  if (!entryName) entryName = baseNameWithoutExtension(file.virtualPath);
  return [{ template, index: 0, entryName, block: null, header, scope }];
}

/** All scalar tokens with `key` in a token list, case-insensitively. */
export function findKeyValueTokens(tokens: readonly FaToken[], key: string): FaKeyValueToken[] {
  const wanted = key.toLowerCase();
  return tokens.filter((t): t is FaKeyValueToken =>
    isKeyValueToken(t) && t.key.toLowerCase() === wanted);
}

/** Scalar values for `key` in a raw token list. */
export function getScalarValuesInTokens(tokens: readonly FaToken[], key: string): string[] {
  return findKeyValueTokens(tokens, key).map(t => t.value);
}

/**
 * Concrete dynamic fields present in this entry (e.g. WP_BlasterFlags matched
 * by a template's `^(WP|AB)_...Flags$` pattern), ready for form rendering.
 */
export function findDynamicFieldInstances(file: GameFile, entry: FaEntry): FieldTemplate[] {
  const out = new Map<string, FieldTemplate>();
  const scopes: FaToken[][] = [entry.scope];
  if (entry.template.entryType === "file" && entry.header) scopes.push(file.document.tokens);
  for (const scope of scopes) {
    for (const token of scope) {
      if (!isKeyValueToken(token)) continue;
      const lower = token.key.toLowerCase();
      if (entry.template.fieldMap.has(lower)) continue;
      for (const dynamic of entry.template.dynamicFields) {
        if (!new RegExp(dynamic.pattern, "i").test(token.key)) continue;
        if (!out.has(lower)) {
          out.set(lower, {
            ...dynamic.field,
            field: token.key,
            label: token.key,
          });
        }
        break;
      }
    }
  }
  return [...out.values()];
}

function scopesForEntry(file: GameFile, entry: FaEntry, fieldName: string): FaToken[][] {
  const primary = entry.scope;
  if (findKeyValueTokens(primary, fieldName).length > 0) return [primary];
  if (entry.template.entryType === "file" && entry.header) {
    const rootMatches = findKeyValueTokens(file.document.tokens, fieldName);
    if (rootMatches.length > 0) return [primary, file.document.tokens];
  }
  return [primary];
}

/**
 * Read scalar values for a template field. Falls back from the header block
 * to top-level tokens (needed for top-level `description` in stock .mbch/.scl).
 */
export function getScalarValues(file: GameFile, entry: FaEntry, fieldName: string): string[] {
  if (!findFieldDescriptor(entry.template, fieldName)) return [];
  for (const scope of scopesForEntry(file, entry, fieldName)) {
    const values = getScalarValuesInTokens(scope, fieldName);
    if (values.length > 0) return values;
  }
  return [];
}

export function getScalarValue(file: GameFile, entry: FaEntry, fieldName: string): string | undefined {
  return getScalarValues(file, entry, fieldName)[0];
}

export interface SetScalarOptions {
  occurrence?: number;
  quoted?: boolean;
  lineEnding?: string;
}

/** Set one existing or new scalar token inside a raw token list. */
export function setScalarValueInTokens(
  tokens: FaToken[],
  key: string,
  value: string,
  options: SetScalarOptions = {},
): boolean {
  const matches = findKeyValueTokens(tokens, key);
  const occurrence = options.occurrence ?? 0;
  const existing = matches[occurrence];
  if (existing) {
    existing.hasValue = true;
    existing.value = value;
    if (existing.keySeparator.length === 0) existing.keySeparator = " ";
    if (options.quoted !== undefined) {
      existing.valueQuoted = options.quoted;
      existing.hasClosingQuote = true;
    }
    return true;
  }
  if (occurrence > 0) return false;
  const first = tokens.find(isKeyValueToken);
  const indent = first?.leadingWhitespace ?? "";
  const eol = options.lineEnding ?? "\n";
  tokens.push(createKeyValueToken({
    line: 0,
    leadingWhitespace: indent,
    key,
    keySeparator: " ",
    hasValue: true,
    valueQuoted: options.quoted ?? false,
    value,
    suffix: eol,
  }));
  return true;
}

/**
 * Set the first value for a field, creating it in the entry scope when absent.
 * Existing tokens keep their authored quoting unless `quoted` is given.
 */
export function setScalarValue(
  file: GameFile,
  entry: FaEntry,
  fieldName: string,
  value: string,
  options: SetScalarOptions = {},
): boolean {
  if (!findFieldDescriptor(entry.template, fieldName)) return false;
  const scopes = scopesForEntry(file, entry, fieldName);
  let scope = entry.scope;
  for (const candidate of scopes) {
    if (findKeyValueTokens(candidate, fieldName).length > 0) { scope = candidate; break; }
  }
  return setScalarValueInTokens(scope, fieldName, value, {
    ...options,
    lineEnding: options.lineEnding ?? detectLineEnding(file.originalText || "\n"),
  });
}

/** Synchronize all occurrences of a field inside a raw token list. */
export function setScalarValuesInTokens(
  scope: FaToken[],
  fieldName: string,
  values: string[],
  options: { lineEnding?: string } = {},
): boolean {
  const matches = findKeyValueTokens(scope, fieldName);
  const eol = options.lineEnding ?? "\n";
  for (let i = 0; i < values.length; i++) {
    if (matches[i]) {
      matches[i].hasValue = true;
      matches[i].value = values[i];
      if (matches[i].keySeparator.length === 0) matches[i].keySeparator = " ";
    } else {
      scope.push(createKeyValueToken({
        line: 0,
        leadingWhitespace: matches[0]?.leadingWhitespace
          ?? scope.find(isKeyValueToken)?.leadingWhitespace ?? "",
        key: fieldName,
        keySeparator: " ",
        hasValue: true,
        valueQuoted: false,
        value: values[i],
        suffix: eol,
      }));
    }
  }
  for (let i = values.length; i < matches.length; i++) {
    const index = scope.indexOf(matches[i]);
    if (index >= 0) scope.splice(index, 1);
  }
  return true;
}

/**
 * Synchronize all occurrences of a field to the supplied values.
 * Used for repeated/multi fields such as NPC `weapon`.
 */
export function setScalarValues(
  file: GameFile,
  entry: FaEntry,
  fieldName: string,
  values: string[],
): boolean {
  if (!findFieldDescriptor(entry.template, fieldName)) return false;
  const scopes = scopesForEntry(file, entry, fieldName);
  let scope = entry.scope;
  for (const candidate of scopes) {
    if (findKeyValueTokens(candidate, fieldName).length > 0) { scope = candidate; break; }
  }
  return setScalarValuesInTokens(scope, fieldName, values, {
    lineEnding: detectLineEnding(file.originalText || "\n"),
  });
}

/** Read a scalar from a raw child block. */
export function getBlockScalarValues(block: FaBlockToken, fieldName: string): string[] {
  return getScalarValuesInTokens(block.children, fieldName);
}

/** Write a scalar inside a raw child block. */
export function setBlockScalarValue(block: FaBlockToken, fieldName: string, value: string,
  options: SetScalarOptions = {}): boolean {
  return setScalarValueInTokens(block.children, fieldName, value, {
    lineEnding: options.lineEnding ?? "\n", ...options,
  });
}

/**
 * Find child blocks for a block/blockList/classList/rawBlockList/
 * anonymousBlocks field. For file formats with a header block, compound
 * blocks are normally top-level (e.g. WeaponInfo0 in .mbch).
 */
export function getFieldBlocks(file: GameFile, entry: FaEntry, fieldName: string): FaBlockToken[] {
  const descriptor = findFieldDescriptor(entry.template, fieldName);
  if (!descriptor) return [];
  const template = descriptor.template;
  const type = template.type;
  if (!["block", "blockList", "classList", "rawBlockList", "anonymousBlocks"].includes(type)) return [];
  const root = file.document.tokens;
  const searchScopes = entry.template.entryType === "file" && entry.header
    ? [root, entry.scope]
    : [entry.scope, root];
  const blockName = (template.blockName ?? template.field).toLowerCase();

  if (type === "anonymousBlocks") {
    return entry.scope.filter((t): t is FaBlockToken =>
      isBlockToken(t) && t.key.length === 0 && !t.keyQuoted);
  }

  if (template.blockNamesFrom) {
    const names: string[] = [];
    for (const scope of searchScopes) {
      const holder = scope.find((t): t is FaBlockToken =>
        isBlockToken(t) && t.key.toLowerCase() === template.blockNamesFrom!.toLowerCase());
      if (!holder) continue;
      for (const kv of holder.children) {
        if (isKeyValueToken(kv) && kv.value.trim()) names.push(kv.value.trim());
      }
      if (names.length > 0) break;
    }
    const wanted = new Set(names.map(n => n.toLowerCase()));
    return root.filter((t): t is FaBlockToken =>
      isBlockToken(t) && wanted.has(t.key.toLowerCase()));
  }

  for (const scope of searchScopes) {
    const found = scope.filter((t): t is FaBlockToken => {
      if (!isBlockToken(t) || t.key.length === 0) return false;
      const key = t.key.toLowerCase();
      if (type === "block" || type === "classList") return key === blockName;
      return key.startsWith(blockName);
    });
    if (found.length > 0) return found;
  }
  return [];
}

/**
 * Add an empty block for a block/blockList field. For file formats with a
 * header block, blocks are added to the document root (e.g. WeaponInfo0).
 */
export function addFieldBlock(file: GameFile, entry: FaEntry, fieldName: string): FaBlockToken | null {
  const descriptor = findFieldDescriptor(entry.template, fieldName);
  if (!descriptor) return null;
  const template = descriptor.template;
  if (!["block", "blockList", "rawBlockList"].includes(template.type)) return null;
  const base = template.blockName ?? template.field;
  if (!base) return null;
  const container = entry.template.entryType === "file" && entry.header
    ? file.document.tokens : entry.scope;
  const existing = getFieldBlocks(file, entry, fieldName);
  let key = base;
  if (template.type === "block") {
    if (existing.length > 0) return null;
  } else {
    const used = new Set(existing.map(b => b.key.toLowerCase()));
    let n = 0;
    while (used.has(`${base}${n}`.toLowerCase())) n++;
    key = `${base}${n}`;
  }
  const eol = detectLineEnding(file.originalText || "\n");
  const block = createBlockToken({
    line: 0, leadingWhitespace: "", key,
    headerSuffix: eol, braceOnSameLine: false, braceLeadingWhitespace: "",
    braceSuffix: eol, children: [], closed: true,
    closeLeadingWhitespace: "", closeSuffix: eol,
  });
  container.push(block);
  return block;
}

/** Remove one block matched by a block/blockList field. */
export function removeFieldBlock(file: GameFile, entry: FaEntry, fieldName: string, occurrence = 0): boolean {
  const blocks = getFieldBlocks(file, entry, fieldName);
  const target = blocks[occurrence];
  if (!target) return false;
  const containers = [
    entry.template.entryType === "file" && entry.header ? file.document.tokens : entry.scope,
    entry.scope,
    file.document.tokens,
  ];
  for (const container of containers) {
    const index = container.indexOf(target);
    if (index >= 0) { container.splice(index, 1); return true; }
  }
  return false;
}

/** Summarize all templates for the format coverage matrix. */
export function formatCoverage(
  registry: TemplateRegistry = BUILTIN_TEMPLATE_REGISTRY,
): FormatCoverageRow[] {
  return registry.templates.map(template => ({
    format: template.format,
    extensions: [...template.extensions],
    entryType: template.entryType,
    fields: template.fields.length,
    rawOnly: template.rawOnly,
    source: template.source,
  })).sort((a, b) => a.format.localeCompare(b.format));
}
