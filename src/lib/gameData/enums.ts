import { BUILTIN_ENUM_DATA } from "./enums/index";

export interface EnumValue {
  value: string;
  label: string;
}

export interface EnumData {
  id: string;
  source: string;
  values: EnumValue[];
}

export interface EnumLoadError {
  id: string;
  errors: string[];
}

export interface EnumBuildResult {
  registry: EnumRegistry;
  errors: EnumLoadError[];
}

/** Case-insensitive token registry loaded from JSON enum data. */
export class EnumRegistry {
  private readonly byId: Map<string, EnumData>;
  private readonly byIdLower = new Map<string, EnumData>();
  private readonly valueSets = new Map<string, Set<string>>();
  private readonly labelMaps = new Map<string, Map<string, string>>();

  constructor(entries: EnumData[] = []) {
    this.byId = new Map(entries.map((entry) => [entry.id, entry]));
    for (const entry of entries) this.register(entry);
  }

  private register(entry: EnumData): void {
    const lower = entry.id.toLowerCase();
    this.byIdLower.set(lower, entry);
    const values = new Set(entry.values.map((v) => v.value.toLowerCase()));
    const labels = new Map(entry.values.map((v) => [v.value.toLowerCase(), v.label]));
    this.valueSets.set(lower, values);
    this.labelMaps.set(lower, labels);
  }

  ids(): string[] {
    return [...this.byId.keys()];
  }

  getEnum(id: string): EnumData | undefined {
    return this.byId.get(id) ?? this.byIdLower.get(id.toLowerCase());
  }

  values(id: string): EnumValue[] {
    return this.getEnum(id)?.values ?? [];
  }

  hasEnum(id: string): boolean {
    return this.getEnum(id) !== undefined;
  }

  hasValue(id: string, value: string): boolean {
    return this.valueSets.get(id.toLowerCase())?.has(value.toLowerCase()) ?? false;
  }

  getLabel(id: string, value: string): string | undefined {
    return this.labelMaps.get(id.toLowerCase())?.get(value.toLowerCase());
  }

  /** Closest allowed token by edit distance, for FD008-style diagnostics. */
  suggest(id: string, value: string): string | undefined {
    const wanted = value.toLowerCase();
    let best: string | undefined;
    let bestDistance = Infinity;
    for (const candidate of this.values(id)) {
      const distance = levenshtein(wanted, candidate.value.toLowerCase());
      if (distance < bestDistance) {
        bestDistance = distance;
        best = candidate.value;
      }
    }
    const limit = Math.max(2, Math.floor(wanted.length / 3));
    return bestDistance <= limit ? best : undefined;
  }
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/** Validate and load raw enum JSON objects; invalid entries are reported and skipped. */
export function buildEnumRegistry(inputs: unknown[] = BUILTIN_ENUM_DATA): EnumBuildResult {
  const entries: EnumData[] = [];
  const errors: EnumLoadError[] = [];
  const seen = new Set<string>();
  inputs.forEach((input, index) => {
    const issues: string[] = [];
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      errors.push({ id: `#${index}`, errors: ["enum data must be an object"] });
      return;
    }
    const raw = input as Record<string, unknown>;
    const id = typeof raw.id === "string" ? raw.id.trim() : "";
    if (!id) issues.push("id must be a non-empty string");
    if (typeof raw.source !== "string" || !raw.source.trim()) issues.push("source must be a non-empty string");
    const values: EnumValue[] = [];
    if (!Array.isArray(raw.values)) issues.push("values must be an array");
    else {
      const seenValues = new Set<string>();
      raw.values.forEach((value, vi) => {
        if (!value || typeof value !== "object" || Array.isArray(value)) {
          issues.push(`values[${vi}] must be an object`);
          return;
        }
        const v = value as Record<string, unknown>;
        const token = typeof v.value === "string" ? v.value.trim() : "";
        if (!token) issues.push(`values[${vi}].value must be a non-empty string`);
        else if (seenValues.has(token.toLowerCase())) issues.push(`duplicate value "${token}"`);
        const label = typeof v.label === "string" && v.label.trim() ? v.label : token;
        seenValues.add(token.toLowerCase());
        if (token) values.push({ value: token, label });
      });
    }
    if (id && seen.has(id.toLowerCase())) issues.push(`duplicate enum id "${id}"`);
    if (issues.length) {
      errors.push({ id: id || `#${index}`, errors: issues });
      return;
    }
    seen.add(id.toLowerCase());
    entries.push({ id, source: raw.source as string, values });
  });
  return { registry: new EnumRegistry(entries), errors };
}
