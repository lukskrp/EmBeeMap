import { buildEnumRegistry, type EnumRegistry } from "./enums";
import { BUILTIN_ENUM_DATA } from "./enums/index";
import { resolveTemplate, type ResolvedTemplate } from "./template";
import { BUILTIN_TEMPLATE_DATA } from "./templates/index";

export interface RegistryLoadError {
  kind: "enum" | "template";
  id: string;
  errors: string[];
}

export interface TemplateRegistry {
  enums: EnumRegistry;
  templates: ResolvedTemplate[];
  byFormat: Map<string, ResolvedTemplate>;
  byExtension: Map<string, ResolvedTemplate>;
  errors: RegistryLoadError[];
  get(format: string): ResolvedTemplate | undefined;
  getByExtension(extension: string): ResolvedTemplate | undefined;
}

/** Resolve all templates and enum data; malformed entries are reported and skipped. */
export function buildTemplateRegistry(
  templateInputs: unknown[] = BUILTIN_TEMPLATE_DATA,
  enumInputs: unknown[] = BUILTIN_ENUM_DATA,
): TemplateRegistry {
  const enumResult = buildEnumRegistry(enumInputs);
  const errors: RegistryLoadError[] = enumResult.errors.map(e => ({ kind: "enum", id: e.id, errors: e.errors }));
  const templates: ResolvedTemplate[] = [];
  const byFormat = new Map<string, ResolvedTemplate>();
  const byExtension = new Map<string, ResolvedTemplate>();

  templateInputs.forEach((input, index) => {
    const id = input && typeof input === "object" && !Array.isArray(input)
      && typeof (input as { format?: unknown }).format === "string"
      ? String((input as { format: string }).format)
      : `#${index}`;
    const result = resolveTemplate(input, enumResult.registry);
    if (!result.template) {
      errors.push({ kind: "template", id, errors: result.errors });
      return;
    }
    const template = result.template;
    const lowerFormat = template.format.toLowerCase();
    if (byFormat.has(lowerFormat)) {
      errors.push({ kind: "template", id, errors: [`duplicate format "${template.format}"`] });
      return;
    }
    for (const ext of template.extensions) {
      if (byExtension.has(ext)) {
        errors.push({ kind: "template", id, errors: [`extension "${ext}" already registered by "${byExtension.get(ext)!.format}"`] });
        return;
      }
    }
    templates.push(template);
    byFormat.set(lowerFormat, template);
    for (const ext of template.extensions) byExtension.set(ext, template);
  });

  return {
    enums: enumResult.registry,
    templates,
    byFormat,
    byExtension,
    errors,
    get: (format: string) => byFormat.get(format.toLowerCase()),
    getByExtension: (extension: string) => {
      const ext = extension.includes(".") ? extension.toLowerCase() : `.${extension.toLowerCase()}`;
      return byExtension.get(ext);
    },
  };
}

/** Built-in registry loaded from the committed JSON metadata. */
export const BUILTIN_TEMPLATE_REGISTRY: TemplateRegistry = buildTemplateRegistry();
