import type { EnumRegistry } from "./enums";

export const FIELD_TYPES = [
  "string", "int", "float", "bool", "enum", "enumFlags", "enumLevels",
  "bitmask", "vector3", "multilineString", "modelRef", "skinRef", "shaderRef",
  "soundRef", "effectRef", "fileRef", "block", "blockList", "classList",
  "rawBlockList", "anonymousBlocks",
] as const;

export type FieldType = (typeof FIELD_TYPES)[number];

export interface RepeatSpec {
  from: number;
  to: number;
}

export interface VisibleWhen {
  field: string;
  equals?: string;
  oneOf?: string[];
  notEmpty?: boolean;
}

export interface FieldTemplate {
  field: string;
  label: string;
  type: FieldType;
  enumRef?: string;
  refKind?: string;
  blockName?: string;
  subclassesField?: string;
  hideInForm?: boolean;
  required?: boolean;
  quoted?: boolean;
  default?: string;
  min?: number;
  max?: number;
  minLevel?: number;
  maxLevel?: number;
  multi?: boolean;
  repeated?: boolean;
  perOccurrence?: boolean;
  standaloneValues?: string[];
  repeat?: RepeatSpec;
  visibleWhen?: VisibleWhen;
  variantGroup?: string;
  marker?: string;
  blockNamesFrom?: string;
  fields?: FieldTemplate[];
  description?: string;
  /** Set on expanded repeat fields: original template name and 0-based slot. */
  expandedFrom?: string;
  slot?: number;
}

export interface SectionTemplate {
  title: string;
  fields: string[];
}

export interface GridColumnTemplate {
  field: string;
  header?: string;
  format?: "plain" | "number" | "enum" | "count" | "computed";
}

export interface DynamicFieldTemplate {
  pattern: string;
  field: FieldTemplate;
}

export interface FormatTemplate {
  format: string;
  source: string;
  games: string[];
  extensions: string[];
  entryType: "file" | "block";
  entryNameField?: string;
  header: { topLevel?: boolean; block?: string };
  fields: FieldTemplate[];
  sections: SectionTemplate[];
  grid: { columns: GridColumnTemplate[] };
  computed: { field: string; kind: string; label?: string }[];
  dynamicFields: DynamicFieldTemplate[];
  rawOnly: boolean;
}

export interface ResolvedTemplate extends FormatTemplate {
  /** Lookup by concrete field name, lower-case. */
  fieldMap: Map<string, FieldTemplate>;
}

export interface TemplateResolveResult {
  template: ResolvedTemplate | null;
  errors: string[];
}

const FIELD_KEYS = new Set([
  "field", "label", "type", "enumRef", "refKind", "blockName", "subclassesField",
  "hideInForm", "required", "quoted", "default", "min", "max", "minLevel", "maxLevel",
  "multi", "repeated", "perOccurrence", "standaloneValues", "repeat", "visibleWhen",
  "variantGroup", "marker", "blockNamesFrom", "fields", "description",
]);
const TOP_KEYS = new Set([
  "format", "source", "games", "extensions", "entryType", "entryNameField", "header",
  "fields", "sections", "grid", "computed", "dynamicFields", "rawOnly",
]);
const GRID_FORMATS = new Set(["plain", "number", "enum", "count", "computed"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function unknownKeys(obj: Record<string, unknown>, allowed: Set<string>, path: string, errors: string[]): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) errors.push(`${path}: unknown option "${key}"`);
  }
}

function substitute(value: string, slot: number): string {
  return value.replaceAll("{i}", String(slot));
}

function validateField(raw: unknown, path: string, enums: EnumRegistry | undefined, errors: string[]): void {
  if (!isRecord(raw)) { errors.push(`${path}: must be an object`); return; }
  unknownKeys(raw, FIELD_KEYS, path, errors);
  if (typeof raw.field !== "string" || !raw.field.trim()) errors.push(`${path}.field must be a non-empty string`);
  if (typeof raw.type !== "string" || !(FIELD_TYPES as readonly string[]).includes(raw.type)) {
    errors.push(`${path}.type must be one of ${FIELD_TYPES.join(", ")}`);
    return;
  }
  const type = raw.type as FieldType;
  if (raw.label !== undefined && typeof raw.label !== "string") errors.push(`${path}.label must be a string`);
  if (raw.description !== undefined && typeof raw.description !== "string") errors.push(`${path}.description must be a string`);
  for (const key of ["required", "quoted", "hideInForm", "multi", "repeated", "perOccurrence"]) {
    if (raw[key] !== undefined && typeof raw[key] !== "boolean") errors.push(`${path}.${key} must be boolean`);
  }
  for (const key of ["min", "max", "minLevel", "maxLevel"]) {
    if (raw[key] !== undefined && (typeof raw[key] !== "number" || !Number.isFinite(raw[key] as number))) {
      errors.push(`${path}.${key} must be a finite number`);
    }
  }
  if (typeof raw.min === "number" && typeof raw.max === "number" && raw.min > raw.max) {
    errors.push(`${path}: min must be <= max`);
  }
  if (typeof raw.minLevel === "number" && typeof raw.maxLevel === "number" && raw.minLevel > raw.maxLevel) {
    errors.push(`${path}: minLevel must be <= maxLevel`);
  }
  for (const key of ["enumRef", "refKind", "blockName", "subclassesField", "default", "variantGroup", "marker", "blockNamesFrom"]) {
    if (raw[key] !== undefined && raw[key] !== null && typeof raw[key] !== "string") errors.push(`${path}.${key} must be a string`);
  }
  if (raw.enumRef !== undefined && raw.enumRef !== null) {
    if (typeof raw.enumRef !== "string" || !raw.enumRef.trim()) errors.push(`${path}.enumRef must be a non-empty string`);
    else if (enums && !enums.hasEnum(raw.enumRef)) errors.push(`${path}.enumRef "${raw.enumRef}" is not a loaded enum`);
  }
  if (type === "enum" || type === "enumFlags" || type === "enumLevels") {
    if (typeof raw.enumRef !== "string" || !raw.enumRef.trim()) errors.push(`${path}: type ${type} requires enumRef`);
  }
  if (raw.standaloneValues !== undefined) {
    if (!Array.isArray(raw.standaloneValues) || raw.standaloneValues.some(v => typeof v !== "string")) {
      errors.push(`${path}.standaloneValues must be an array of strings`);
    }
  }
  if (raw.repeat !== undefined) {
    if (!isRecord(raw.repeat)) errors.push(`${path}.repeat must be an object`);
    else {
      const { from, to } = raw.repeat;
      if (typeof from !== "number" || !Number.isInteger(from) || from < 0) errors.push(`${path}.repeat.from must be an integer >= 0`);
      if (typeof to !== "number" || !Number.isInteger(to) || to < 0) errors.push(`${path}.repeat.to must be an integer >= 0`);
      if (typeof from === "number" && typeof to === "number" && to < from) errors.push(`${path}.repeat.to must be >= from`);
      if (typeof from === "number" && typeof to === "number" && to - from + 1 > 10000) errors.push(`${path}.repeat spans more than 10000 slots`);
    }
    if (typeof raw.field === "string" && !raw.field.includes("{i}")) errors.push(`${path}: repeat field name must contain {i}`);
  }
  if (raw.visibleWhen !== undefined) {
    if (!isRecord(raw.visibleWhen) || typeof raw.visibleWhen.field !== "string" || !raw.visibleWhen.field.trim()) {
      errors.push(`${path}.visibleWhen must name a field`);
    } else {
      unknownKeys(raw.visibleWhen, new Set(["field", "equals", "oneOf", "notEmpty"]), `${path}.visibleWhen`, errors);
      if (raw.visibleWhen.oneOf !== undefined && (!Array.isArray(raw.visibleWhen.oneOf) || raw.visibleWhen.oneOf.some(v => typeof v !== "string"))) {
        errors.push(`${path}.visibleWhen.oneOf must be an array of strings`);
      }
      if (raw.visibleWhen.notEmpty !== undefined && typeof raw.visibleWhen.notEmpty !== "boolean") {
        errors.push(`${path}.visibleWhen.notEmpty must be boolean`);
      }
    }
  }
  if (["block", "blockList", "classList", "anonymousBlocks"].includes(type)) {
    if (!Array.isArray(raw.fields) || raw.fields.length === 0) {
      errors.push(`${path}: type ${type} requires a non-empty fields array`);
    } else {
      raw.fields.forEach((child, i) => validateField(child, `${path}.fields[${i}]`, enums, errors));
    }
  } else if (raw.fields !== undefined) {
    if (!Array.isArray(raw.fields)) errors.push(`${path}.fields must be an array`);
  }
}

function cleanScalarField(raw: Record<string, unknown>): FieldTemplate {
  const out: FieldTemplate = {
    field: (raw.field as string).trim(),
    label: typeof raw.label === "string" && raw.label ? raw.label : (raw.field as string),
    type: raw.type as FieldType,
  };
  const copy = <K extends keyof FieldTemplate>(key: K) => {
    if (raw[key] !== undefined && raw[key] !== null) (out as unknown as Record<string, unknown>)[key] = raw[key];
  };
  for (const key of [
    "enumRef", "refKind", "blockName", "subclassesField", "hideInForm", "required",
    "quoted", "default", "min", "max", "minLevel", "maxLevel", "multi", "repeated",
    "perOccurrence", "standaloneValues", "visibleWhen", "variantGroup", "marker",
    "blockNamesFrom", "description",
  ] as (keyof FieldTemplate)[]) copy(key);
  return out;
}

function substituteSlot(value: unknown, slot: number): unknown {
  if (typeof value === "string") return substitute(value, slot);
  if (Array.isArray(value)) return value.map(item => substituteSlot(item, slot));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value)) {
      out[key] = substituteSlot(child, slot);
    }
    return out;
  }
  return value;
}

function expandField(raw: Record<string, unknown>, path: string, errors: string[]): FieldTemplate[] {
  const repeat = raw.repeat as RepeatSpec | undefined;
  const slots: (number | undefined)[] = repeat
    ? Array.from({ length: repeat.to - repeat.from + 1 }, (_, i) => repeat.from + i)
    : [undefined];
  const out: FieldTemplate[] = [];
  for (const slot of slots) {
    const concrete = cleanScalarField(raw);
    if (slot !== undefined) {
      concrete.field = substitute(concrete.field, slot);
      concrete.label = substitute(concrete.label, slot);
      if (concrete.description !== undefined) concrete.description = substitute(concrete.description, slot);
      if (concrete.default !== undefined) concrete.default = substitute(concrete.default, slot);
      concrete.expandedFrom = cleanScalarField(raw).field;
      concrete.slot = slot;
    }
    if (Array.isArray(raw.fields)) {
      const children = slot === undefined ? raw.fields : substituteSlot(raw.fields, slot) as unknown[];
      concrete.fields = resolveFields(children, `${path}.fields`, errors);
    }
    out.push(concrete);
  }
  return out;
}

function resolveFields(rawFields: unknown[], path: string, errors: string[]): FieldTemplate[] {
  const out: FieldTemplate[] = [];
  const seen = new Set<string>();
  rawFields.forEach((raw, index) => {
    if (!isRecord(raw)) return;
    const expanded = expandField(raw, `${path}[${index}]`, errors);
    for (const field of expanded) {
      const lower = field.field.toLowerCase();
      if (seen.has(lower)) {
        errors.push(`${path}[${index}]: duplicate field name "${field.field}"`);
        continue;
      }
      seen.add(lower);
      out.push(field);
    }
  });
  return out;
}

/** Validate one raw template object and expand numbered fields. */
export function resolveTemplate(input: unknown, enums?: EnumRegistry): TemplateResolveResult {
  const errors: string[] = [];
  if (!isRecord(input)) return { template: null, errors: ["template must be an object"] };
  unknownKeys(input, TOP_KEYS, "template", errors);

  const format = typeof input.format === "string" ? input.format.trim() : "";
  if (!format) errors.push("format must be a non-empty string");
  if (typeof input.source !== "string" || !input.source.trim()) errors.push("source must be a non-empty string");

  const source = typeof input.source === "string" ? input.source.trim() : "";
  const games: string[] = [];
  if (!Array.isArray(input.games) || input.games.length === 0) errors.push("games must be a non-empty string array");
  else {
    for (const g of input.games) {
      if (typeof g !== "string" || !g.trim()) errors.push("games entries must be non-empty strings");
      else games.push(g.trim());
    }
  }

  const extensions: string[] = [];
  if (!Array.isArray(input.extensions) || input.extensions.length === 0) errors.push("extensions must be a non-empty string array");
  else {
    for (const ext of input.extensions) {
      if (typeof ext !== "string" || !/^\.[A-Za-z0-9]+$/.test(ext)) errors.push(`invalid extension "${String(ext)}"`);
      else extensions.push(ext.toLowerCase());
    }
  }

  const entryType = input.entryType === undefined ? "file" : input.entryType;
  if (entryType !== "file" && entryType !== "block") errors.push('entryType must be "file" or "block"');
  if (input.entryNameField !== undefined && (typeof input.entryNameField !== "string" || !input.entryNameField.trim())) {
    errors.push("entryNameField must be a non-empty string");
  }

  let header: { topLevel?: boolean; block?: string } = { block: "ClassInfo" };
  if (input.header !== undefined) {
    if (!isRecord(input.header)) errors.push("header must be an object");
    else {
      unknownKeys(input.header, new Set(["topLevel", "block"]), "header", errors);
      if (input.header.topLevel !== undefined && typeof input.header.topLevel !== "boolean") errors.push("header.topLevel must be boolean");
      if (input.header.block !== undefined && (typeof input.header.block !== "string" || !input.header.block.trim())) {
        errors.push("header.block must be a non-empty string");
      }
      header = {
        ...(input.header.topLevel === true ? { topLevel: true } : {}),
        ...(typeof input.header.block === "string" ? { block: input.header.block } : {}),
      };
      if (!header.topLevel && !header.block) errors.push("header must set topLevel or block");
    }
  }

  const rawFields = input.fields === undefined ? [] : input.fields;
  if (!Array.isArray(rawFields)) errors.push("fields must be an array");
  const fields: FieldTemplate[] = Array.isArray(rawFields) ? resolveFields(rawFields, "fields", errors) : [];

  // Validate nested fields and enum refs on the raw definitions (with placeholders).
  if (Array.isArray(rawFields)) {
    rawFields.forEach((raw, i) => validateField(raw, `fields[${i}]`, enums, errors));
  }

  const sections: SectionTemplate[] = [];
  if (input.sections !== undefined) {
    if (!Array.isArray(input.sections)) errors.push("sections must be an array");
    else input.sections.forEach((section, i) => {
      if (!isRecord(section)) { errors.push(`sections[${i}] must be an object`); return; }
      unknownKeys(section, new Set(["title", "fields"]), `sections[${i}]`, errors);
      if (typeof section.title !== "string" || !section.title.trim()) errors.push(`sections[${i}].title must be a non-empty string`);
      if (!Array.isArray(section.fields) || section.fields.some(f => typeof f !== "string")) {
        errors.push(`sections[${i}].fields must be an array of strings`);
      } else sections.push({ title: section.title as string, fields: section.fields as string[] });
    });
  }

  const columns: GridColumnTemplate[] = [];
  if (input.grid !== undefined) {
    if (!isRecord(input.grid)) errors.push("grid must be an object");
    else {
      unknownKeys(input.grid, new Set(["columns"]), "grid", errors);
      if (input.grid.columns !== undefined) {
        if (!Array.isArray(input.grid.columns)) errors.push("grid.columns must be an array");
        else input.grid.columns.forEach((col, i) => {
          if (!isRecord(col) || typeof col.field !== "string" || !col.field.trim()) { errors.push(`grid.columns[${i}] needs a field`); return; }
          unknownKeys(col, new Set(["field", "header", "format"]), `grid.columns[${i}]`, errors);
          if (col.format !== undefined && (typeof col.format !== "string" || !GRID_FORMATS.has(col.format))) {
            errors.push(`grid.columns[${i}].format is invalid`);
          }
          columns.push({ field: col.field, ...(typeof col.header === "string" ? { header: col.header } : {}), ...(typeof col.format === "string" ? { format: col.format as GridColumnTemplate["format"] } : {}) });
        });
      }
    }
  }

  const computed: FormatTemplate["computed"] = [];
  if (input.computed !== undefined) {
    if (!Array.isArray(input.computed)) errors.push("computed must be an array");
    else input.computed.forEach((item, i) => {
      if (!isRecord(item) || typeof item.field !== "string" || typeof item.kind !== "string") errors.push(`computed[${i}] needs field and kind`);
      else computed.push({ field: item.field, kind: item.kind, ...(typeof item.label === "string" ? { label: item.label } : {}) });
    });
  }

  const dynamicFields: DynamicFieldTemplate[] = [];
  if (input.dynamicFields !== undefined) {
    if (!Array.isArray(input.dynamicFields)) errors.push("dynamicFields must be an array");
    else input.dynamicFields.forEach((item, i) => {
      if (!isRecord(item)) { errors.push(`dynamicFields[${i}] must be an object`); return; }
      unknownKeys(item, new Set(["pattern", "field"]), `dynamicFields[${i}]`, errors);
      if (typeof item.pattern !== "string" || !item.pattern) errors.push(`dynamicFields[${i}].pattern must be a string`);
      else { try { new RegExp(item.pattern); } catch { errors.push(`dynamicFields[${i}].pattern is not a valid regex`); } }
      validateField(item.field, `dynamicFields[${i}].field`, enums, errors);
      if (isRecord(item.field)) dynamicFields.push({ pattern: String(item.pattern), field: cleanScalarField(item.field) });
    });
  }

  if (errors.length > 0 || !format) return { template: null, errors };

  const resolved: FormatTemplate = {
    format,
    source,
    games,
    extensions,
    entryType: entryType as "file" | "block",
    ...(typeof input.entryNameField === "string" ? { entryNameField: input.entryNameField.trim() } : {}),
    header,
    fields,
    sections,
    grid: { columns },
    computed,
    dynamicFields,
    rawOnly: input.rawOnly === true,
  };
  const fieldMap = new Map(fields.map(field => [field.field.toLowerCase(), field]));
  return { template: { ...resolved, fieldMap }, errors: [] };
}

/** Expand a template's numbered fields without loading it into a registry. */
export function expandTemplateFields(fields: unknown[]): FieldTemplate[] {
  const errors: string[] = [];
  return resolveFields(fields, "fields", errors);
}
