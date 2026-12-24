// Deterministic .mbch description generator.
// Preserves the existing "Details:" lore section and never mutates the document.
import type { FaDocument } from "../fa/document";
import type { EnumRegistry } from "./enums";
import { getScalarValuesInTokens } from "./format";

function getValue(document: FaDocument, key: string): string | undefined {
  const header = document.findBlock("ClassInfo");
  const inHeader = header ? getScalarValuesInTokens(header.children, key)[0] : undefined;
  return inHeader ?? getScalarValuesInTokens(document.tokens, key)[0];
}

function splitPipe(value: string | undefined): string[] {
  if (!value) return [];
  return value.split("|").map(v => v.trim())
    .filter(v => v.length > 0 && v !== "0" && v.toLowerCase() !== "wp_none");
}

/** Extract the text following the last "Details:" line of an existing description. */
export function extractExistingLore(oldDescription: string | undefined): string {
  if (!oldDescription || !oldDescription.trim()) return "";
  const lines = oldDescription.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  let detailsIndex = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i].trim().toLowerCase() === "details:") { detailsIndex = i; break; }
  }
  if (detailsIndex < 0 || detailsIndex === lines.length - 1) return "";
  return lines.slice(detailsIndex + 1).join("\n").trim();
}

function displayToken(token: string, enumId: string, enums?: EnumRegistry): { label: string; level: string } {
  const comma = token.indexOf(",");
  const id = (comma > 0 ? token.slice(0, comma) : token).trim();
  const level = comma > 0 ? token.slice(comma + 1).trim() : "";
  return { label: enums?.getLabel(enumId, id) ?? id, level };
}

function renderList(
  lines: string[],
  header: string | null,
  value: string | undefined,
  enumId: string,
  enums: EnumRegistry | undefined,
  withLevels: boolean,
): void {
  const rendered: string[] = [];
  for (const token of splitPipe(value)) {
    if (enumId === "force_powers" && token.toUpperCase().startsWith("FP_ALL")) continue;
    const { label, level } = displayToken(token, enumId, enums);
    if (!label) continue;
    rendered.push(withLevels && level && level !== "0" ? `${label} (${level})` : label);
  }
  if (rendered.length === 0) return;
  if (header) lines.push(header);
  lines.push(...rendered);
  lines.push("");
}

/** Generate a description from class fields; existing Details lore is preserved. */
export function generateClassDescription(document: FaDocument, enums?: EnumRegistry): string {
  const lines: string[] = [];
  const name = getValue(document, "name") ?? "";
  if (name) { lines.push(name, ""); }
  renderList(lines, "Weapons:", getValue(document, "weapons"), "weapons", enums, false);
  renderList(lines, "Force Attributes:", getValue(document, "forcepowers"), "force_powers", enums, true);
  renderList(lines, null, getValue(document, "attributes"), "attributes", enums, true);

  const balance: string[] = [];
  const stat = (key: string, label: string) => {
    const value = getValue(document, key);
    if (value !== undefined && value.trim() !== "") balance.push(`${label}: (${value.trim()})`);
  };
  stat("forcepool", "Force Pool");
  stat("forceregen", "Force Pool Regen");
  stat("APmultiplier", "Attack Power");
  stat("BPmultiplier", "Defense Power");
  stat("CSmultiplier", "Clash Speed");
  stat("ASmultiplier", "Swing Speed");
  stat("FPmultiplier", "Force Regen");
  if (balance.length > 0) lines.push("Balance:", ...balance, "");

  renderList(lines, "Inventory:", getValue(document, "holdables"), "holdables", enums, false);

  const abilities: string[] = [];
  for (let i = 0; i < 45; i++) {
    const custom = (getValue(document, `c_att_names_${i}`) ?? "").trim();
    if (custom) abilities.push(custom);
  }
  if (abilities.length > 0) lines.push("Abilities:", ...abilities, "");

  const lore = extractExistingLore(getValue(document, "description"));
  if (lore) lines.push("Details:", lore);

  return lines.join("\n").trimEnd().replace(/"/g, "'");
}
