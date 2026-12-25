// Headless game-data operations: list/read/import/set/remove/validate/diff,
// template/enum listing, and authored .mbtc/.team roster editing.
// These follow the same templates, parser and validation as the desktop UI.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { AuthoredGameFile, GameFilesMap } from "../../../src/types/gameData";
import { decodeFaBytes } from "../../../src/lib/fa/encoding";
import { isBlockToken, type FaBlockToken } from "../../../src/lib/fa/token";
import {
  findFieldDescriptor, listEntries, setScalarValue, setScalarValueInTokens, type FaEntry,
} from "../../../src/lib/gameData/format";
import { GameFile } from "../../../src/lib/gameData/gameFile";
import {
  authoredToGameFile, gameFileToAuthored, normalizeAuthoredGameFile,
} from "../../../src/lib/gameData/persistence";
import { BUILTIN_TEMPLATE_REGISTRY } from "../../../src/lib/gameData/registry";
import { extensionOf, validateGamePath } from "../../../src/lib/gameData/profile";
import {
  addTeamClass, addTeamSubclass, moveTeamSubclass, readTeamRoster,
  removeTeamClass, removeTeamSubclass, updateTeamClass, updateTeamSubclass,
} from "../../../src/lib/gameData/classRoster";
import { summarizeGameEntry } from "../../../src/lib/gameData/entrySummary";
import { diffTextLines, formatTextDiff } from "../../../src/lib/gameData/textDiff";
import {
  validateGameFile,
} from "../../../src/lib/gameData/validation";
import { CodedError, type Envelope, type ValidationReport } from "../envelope";
import type { LoadedProject } from "../project";

const REGISTRY = BUILTIN_TEMPLATE_REGISTRY;

function sha256hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function gameFilesMap(proj: LoadedProject): GameFilesMap {
  return proj.file.gameFiles ?? (proj.file.gameFiles = {});
}

function findRecordKey(proj: LoadedProject, path: string): string | undefined {
  const map = proj.file.gameFiles;
  if (!map) return undefined;
  if (Object.hasOwn(map, path)) return path;
  const wanted = path.replace(/\\/g, "/").toLowerCase();
  return Object.keys(map).find(key => key.replace(/\\/g, "/").toLowerCase() === wanted);
}

function getRecord(proj: LoadedProject, path: string | undefined): AuthoredGameFile {
  if (!path || !path.trim()) throw new CodedError("USAGE", "--path is required");
  const key = findRecordKey(proj, path);
  if (!key) throw new CodedError("USAGE", `no game file "${path}" in the project (use game-data-list)`);
  return proj.file.gameFiles![key];
}

function putRecord(proj: LoadedProject, record: AuthoredGameFile): AuthoredGameFile {
  let normalized: AuthoredGameFile;
  try {
    normalized = normalizeAuthoredGameFile(record);
  } catch (e) {
    throw new CodedError("USAGE", e instanceof Error ? e.message : String(e));
  }
  const map = gameFilesMap(proj);
  const existing = findRecordKey(proj, normalized.path);
  if (existing && existing !== normalized.path) delete map[existing];
  map[normalized.path] = normalized;
  return normalized;
}

function updatedRecord(file: GameFile, base: AuthoredGameFile): AuthoredGameFile {
  const record = gameFileToAuthored(file, base.origin, base.source);
  return {
    ...record,
    originalText: base.originalText ?? base.text,
    ...(base.originalSha256 ? { originalSha256: base.originalSha256 } : {}),
  };
}

function entryForRecord(record: AuthoredGameFile, selector?: string): {
  file: GameFile; entry: FaEntry; entries: FaEntry[];
} {
  const file = authoredToGameFile(record, REGISTRY);
  const entries = listEntries(file, REGISTRY);
  if (entries.length === 0) {
    throw new CodedError("USAGE", `no editable entries in ${record.path}`);
  }
  if (selector === undefined || selector === "") return { file, entry: entries[0], entries };
  const byName = entries.find(e => e.entryName.toLowerCase() === selector.toLowerCase());
  if (byName) return { file, entry: byName, entries };
  const numeric = Number(selector);
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= entries.length) {
    return { file, entry: entries[numeric - 1], entries };
  }
  throw new CodedError("USAGE",
    `no entry "${selector}" in ${record.path} (have: ${entries.map((e, i) => `${i + 1}:${e.entryName}`).join(", ")})`);
}

function validateRecord(record: AuthoredGameFile) {
  const file = authoredToGameFile(record, REGISTRY);
  return validateGameFile(file, { registry: REGISTRY });
}

export function gameDataValidationReport(diagnostics: ReturnType<typeof validateGameFile>): ValidationReport {
  const errors = diagnostics.filter(d => d.severity === "error").map(d => ({
    code: d.code,
    severity: "error" as const,
    message: `${d.file}${d.key ? ` [${d.key}]` : ""}: ${d.message}`,
  }));
  const warnings = diagnostics.filter(d => d.severity !== "error").map(d => ({
    code: d.code,
    severity: "warn" as const,
    message: `${d.file}${d.key ? ` [${d.key}]` : ""}: ${d.message}`,
  }));
  return { errors, warnings };
}

export function gameDataListOp(proj: LoadedProject): Record<string, unknown> {
  const files = Object.values(proj.file.gameFiles ?? {})
    .map(record => {
      const file = authoredToGameFile(record, REGISTRY);
      const entries = listEntries(file, REGISTRY);
      const diagnostics = validateGameFile(file, { registry: REGISTRY });
      return {
        path: record.path,
        format: record.format,
        encoding: record.encoding,
        bom: record.bom,
        bytes: file.toBytes().length,
        origin: record.origin,
        source: record.source ?? null,
        entries: entries.length,
        entryNames: entries.map(e => e.entryName),
        summary: entries[0] ? summarizeGameEntry(file, entries[0]) : null,
        errors: diagnostics.filter(d => d.severity === "error").length,
        warnings: diagnostics.filter(d => d.severity !== "error").length,
        diagnosticCodes: diagnostics.map(d => d.code),
      };
    })
    .sort((a, b) => a.path.toLowerCase().localeCompare(b.path.toLowerCase()));
  return { kind: "game-data-list", count: files.length, files };
}

export function gameDataReadOp(proj: LoadedProject, a: { path: string; raw?: boolean }): Record<string, unknown> {
  const record = getRecord(proj, a.path);
  const file = authoredToGameFile(record, REGISTRY);
  const entries = listEntries(file, REGISTRY);
  const diagnostics = validateGameFile(file, { registry: REGISTRY });
  return {
    kind: "game-data-read",
    path: record.path,
    format: record.format,
    encoding: record.encoding,
    bom: record.bom,
    bytes: file.toBytes().length,
    raw: a.raw === true,
    text: file.text,
    entries: entries.map(e => ({ index: e.index, entryName: e.entryName, block: e.block?.key ?? null })),
    summary: entries[0] ? summarizeGameEntry(file, entries[0]) : null,
    diagnostics,
  };
}

export function gameDataImportOp(
  proj: LoadedProject,
  a: { path: string; input: string; force?: boolean },
): Record<string, unknown> {
  const check = validateGamePath(a.path);
  if (!check.ok) throw new CodedError("USAGE", `invalid --path: ${check.error}`);
  const path = check.path!;
  if (!a.input || !a.input.trim()) throw new CodedError("USAGE", "--in <file> is required");
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(readFileSync(a.input));
  } catch {
    throw new CodedError("IO", `cannot read input file: ${a.input}`);
  }
  const existing = findRecordKey(proj, path);
  if (existing && a.force !== true) {
    throw new CodedError("VALIDATION", `game file "${path}" already exists in the project (use --force to replace)`);
  }
  const decoded = decodeFaBytes(bytes);
  const template = REGISTRY.getByExtension(extensionOf(path));
  const format = template?.format ?? (extensionOf(path).replace(/^\./, "") || "txt");
  const record: AuthoredGameFile = {
    path,
    format,
    encoding: decoded.encoding,
    bom: decoded.bom,
    text: decoded.text,
    origin: "imported",
    source: a.input,
    originalText: decoded.text,
    originalSha256: sha256hex(bytes),
  };
  const normalized = putRecord(proj, record);
  const diagnostics = validateRecord(normalized);
  return {
    kind: "game-data-import",
    gamePath: normalized.path,
    format: normalized.format,
    encoding: normalized.encoding,
    bom: normalized.bom,
    bytes: bytes.length,
    sha256: sha256hex(bytes),
    diagnostics,
  };
}

export function gameDataRemoveOp(proj: LoadedProject, a: { path: string }): Record<string, unknown> {
  if (!a.path?.trim()) throw new CodedError("USAGE", "--path is required");
  const key = findRecordKey(proj, a.path);
  if (!key) throw new CodedError("USAGE", `no game file "${a.path}" in the project`);
  const path = proj.file.gameFiles![key].path;
  delete proj.file.gameFiles![key];
  return { kind: "game-data-remove", gamePath: path, removed: true };
}

export interface GameDataSetArgs {
  path: string;
  field: string;
  value?: string;
  block?: string;
  entry?: string;
  occurrence?: number;
  delete?: boolean;
  quoted?: boolean;
}

export function gameDataSetOp(proj: LoadedProject, a: GameDataSetArgs): Record<string, unknown> {
  const field = (a.field ?? "").trim();
  if (!field) throw new CodedError("USAGE", "--field is required");
  const removing = a.delete === true;
  if (removing && a.value !== undefined) throw new CodedError("USAGE", "pick one: --value <v> or --delete");
  if (!removing && a.value === undefined) throw new CodedError("USAGE", "--value <v> is required (or --delete to clear the field)");
  const record = getRecord(proj, a.path);
  const { file, entry } = entryForRecord(record, a.entry);
  const occurrence = a.occurrence ?? 0;
  if (!Number.isInteger(occurrence) || occurrence < 0) {
    throw new CodedError("USAGE", "--occurrence must be a non-negative integer");
  }

  let blockToken: FaBlockToken | null = null;
  if (a.block) {
    const wanted = a.block.toLowerCase();
    blockToken = file.document.tokens.find((t): t is FaBlockToken =>
      isBlockToken(t) && t.key.toLowerCase() === wanted)
      ?? entry.scope.find((t): t is FaBlockToken =>
        isBlockToken(t) && t.key.toLowerCase() === wanted) ?? null;
    if (!blockToken) throw new CodedError("USAGE", `no block "${a.block}" in ${record.path}`);
  }

  if (removing) {
    const scopes = blockToken ? [blockToken.children]
      : entry.template.entryType === "file" && entry.header
        ? [entry.scope, file.document.tokens] : [entry.scope];
    let deleted = 0;
    for (const scope of scopes) {
      for (let i = scope.length - 1; i >= 0; i--) {
        const token = scope[i];
        if (token.kind === "keyValue" && token.key.toLowerCase() === field.toLowerCase()) {
          scope.splice(i, 1);
          deleted++;
        }
      }
    }
    const updated = putRecord(proj, updatedRecord(file, record));
    const diagnostics = validateRecord(updated);
    return {
      kind: "game-data-set", gamePath: updated.path, entry: entry.entryName,
      field, ...(a.block ? { block: a.block } : {}), value: null, deleted,
      bytes: file.toBytes().length, diagnostics,
    };
  }

  const value = a.value as string;
  if (blockToken) {
    const applied = setScalarValueInTokens(blockToken.children, field, value, {
      occurrence, ...(a.quoted !== undefined ? { quoted: a.quoted } : {}),
    });
    if (!applied) {
      throw new CodedError("USAGE", `field "${field}" occurrence ${occurrence} not found in block "${a.block}"`);
    }
  } else {
    if (!findFieldDescriptor(entry.template, field)) {
      throw new CodedError("USAGE", `unknown field "${field}" for ${entry.template.format}`);
    }
    const applied = setScalarValue(file, entry, field, value, {
      occurrence, ...(a.quoted !== undefined ? { quoted: a.quoted } : {}),
    });
    if (!applied) {
      throw new CodedError("USAGE", `field "${field}" occurrence ${occurrence} not found in ${entry.entryName}`);
    }
  }

  const updated = putRecord(proj, updatedRecord(file, record));
  const diagnostics = validateRecord(updated);
  return {
    kind: "game-data-set", gamePath: updated.path, entry: entry.entryName, field,
    ...(a.block ? { block: a.block } : {}), value, bytes: file.toBytes().length, diagnostics,
  };
}

export function gameDataValidateOp(
  proj: LoadedProject,
  a: { path?: string } = {},
): Envelope<Record<string, unknown>> {
  const records = a.path
    ? [getRecord(proj, a.path)]
    : Object.values(proj.file.gameFiles ?? {});
  const diagnostics = records.flatMap(validateRecord);
  const report = gameDataValidationReport(diagnostics);
  const errors = diagnostics.filter(d => d.severity === "error").length;
  const warnings = diagnostics.length - errors;
  return {
    ok: errors === 0,
    data: {
      kind: "game-data-validate", fileCount: records.length, errors, warnings, diagnostics,
    },
    error: null,
    code: null,
    validation: report,
  };
}

export function gameDataDiffOp(
  proj: LoadedProject,
  a: { path: string; against?: string },
): Record<string, unknown> {
  const record = getRecord(proj, a.path);
  let baselineText: string;
  let baselineLabel: string;
  if (a.against) {
    try {
      baselineText = decodeFaBytes(new Uint8Array(readFileSync(a.against))).text;
    } catch {
      throw new CodedError("IO", `cannot read --against file: ${a.against}`);
    }
    baselineLabel = `file:${a.against}`;
  } else if (record.originalText !== undefined) {
    baselineText = record.originalText;
    baselineLabel = "originalText";
  } else {
    baselineText = record.text;
    baselineLabel = "current";
  }
  const lines = diffTextLines(baselineText, record.text);
  const added = lines.filter(l => l.op === "add").length;
  const removed = lines.filter(l => l.op === "remove").length;
  return {
    kind: "game-data-diff",
    path: record.path,
    baseline: baselineLabel,
    identical: added === 0 && removed === 0,
    added,
    removed,
    lines,
    unified: formatTextDiff(lines),
  };
}

export function templateListOp(): Record<string, unknown> {
  const templates = REGISTRY.templates
    .map(t => ({
      format: t.format,
      extensions: [...t.extensions],
      games: [...t.games],
      entryType: t.entryType,
      rawOnly: t.rawOnly,
      fieldCount: t.fields.length,
      sections: t.sections.map(s => s.title),
      source: t.source,
    }))
    .sort((a, b) => a.format.localeCompare(b.format));
  return { kind: "template-list", count: templates.length, templates };
}

export function enumListOp(): Record<string, unknown> {
  const enums = REGISTRY.enums.ids().sort().map(id => {
    const data = REGISTRY.enums.getEnum(id)!;
    return { id, source: data.source, valueCount: data.values.length, values: data.values };
  });
  return { kind: "enum-list", count: enums.length, enums };
}

function withTeamRecord(
  proj: LoadedProject,
  path: string,
  kind: string,
  mutate: (file: GameFile, entry: FaEntry) => boolean,
  failure: string,
): Record<string, unknown> {
  const record = getRecord(proj, path);
  const { file, entry } = entryForRecord(record);
  const format = entry.template.format.toLowerCase();
  if (format !== "mbtc" && format !== "team") {
    throw new CodedError("USAGE", `roster operations require .mbtc or .team (got ${entry.template.format})`);
  }
  if (!mutate(file, entry)) throw new CodedError("VALIDATION", failure);
  const updated = putRecord(proj, updatedRecord(file, record));
  const diagnostics = validateRecord(updated);
  return {
    kind, gamePath: updated.path, format: updated.format,
    classes: readTeamRoster(file, entry), diagnostics,
  };
}

export function gameDataRosterListOp(proj: LoadedProject, a: { path: string }): Record<string, unknown> {
  const record = getRecord(proj, a.path);
  const { file, entry } = entryForRecord(record);
  const format = entry.template.format.toLowerCase();
  if (format !== "mbtc" && format !== "team") {
    throw new CodedError("USAGE", `roster operations require .mbtc or .team (got ${entry.template.format})`);
  }
  return {
    kind: "game-data-roster-list", path: record.path, format: record.format,
    classes: readTeamRoster(file, entry),
  };
}

export function gameDataRosterClassAddOp(
  proj: LoadedProject, a: { path: string; className?: string },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-class-add",
    (file, entry) => addTeamClass(file, entry, a.className ?? ""), "no free class slot");
}

export function gameDataRosterClassRemoveOp(
  proj: LoadedProject, a: { path: string; slot: number },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-class-remove",
    (file, entry) => removeTeamClass(file, entry, a.slot), `no class slot ${a.slot}`);
}

export function gameDataRosterClassSetOp(
  proj: LoadedProject, a: { path: string; slot: number; className: string },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-class-set",
    (file, entry) => updateTeamClass(file, entry, a.slot, a.className),
    `no class slot ${a.slot}`);
}

export function gameDataRosterSubclassAddOp(
  proj: LoadedProject, a: { path: string; classSlot: number; className?: string },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-subclass-add",
    (file, entry) => addTeamSubclass(file, entry, a.classSlot, a.className ?? ""),
    `no free subclass slot in class ${a.classSlot}`);
}

export function gameDataRosterSubclassRemoveOp(
  proj: LoadedProject, a: { path: string; classSlot: number; key: string },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-subclass-remove",
    (file, entry) => removeTeamSubclass(file, entry, a.classSlot, a.key),
    `subclass "${a.key}" not found in class ${a.classSlot}`);
}

export function gameDataRosterSubclassSetOp(
  proj: LoadedProject, a: { path: string; classSlot: number; key: string; className: string },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-subclass-set",
    (file, entry) => updateTeamSubclass(file, entry, a.classSlot, a.key, a.className),
    `subclass "${a.key}" not found in class ${a.classSlot}`);
}

export function gameDataRosterSubclassMoveOp(
  proj: LoadedProject, a: { path: string; from: number; key: string; to: number },
): Record<string, unknown> {
  return withTeamRecord(proj, a.path, "game-data-roster-subclass-move",
    (file, entry) => moveTeamSubclass(file, entry, a.from, a.key, a.to),
    `cannot move subclass "${a.key}" from class ${a.from} to class ${a.to}`);
}
