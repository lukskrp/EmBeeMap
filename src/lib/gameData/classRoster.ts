// Pure .mbtc/.team class and subclass roster operations.
import {
  createBlockToken, createKeyValueToken, detectLineEnding, isBlockToken,
  isKeyValueToken, type FaBlockToken, type FaKeyValueToken,
} from "../fa/token";
import type { FaEntry } from "./format";
import type { GameFile } from "./gameFile";

export interface RosterSubclass {
  blockKey: string;
  key: string;
  slot: number;
  className: string;
}

export interface RosterClass {
  key: string;
  slot: number;
  className: string;
  subclasses: RosterSubclass[];
}

export function maxTeamClasses(format: string): number {
  return format.toLowerCase() === "team" ? 16 : 6;
}

function classesBlock(file: GameFile): FaBlockToken | undefined {
  return file.document.tokens.find((t): t is FaBlockToken =>
    isBlockToken(t) && t.key.toLowerCase() === "classes");
}

function subclassBlock(file: GameFile, classSlot: number): FaBlockToken | undefined {
  const wanted = `subclassesforclass${classSlot}`;
  return file.document.tokens.find((t): t is FaBlockToken =>
    isBlockToken(t) && t.key.toLowerCase() === wanted);
}

function classNumber(key: string): number | null {
  const m = /^class(\d+)$/i.exec(key);
  return m ? Number(m[1]) : null;
}

function subclassNumber(key: string): number | null {
  const m = /^subclass(\d+)$/i.exec(key);
  return m ? Number(m[1]) : null;
}

/** Read existing class slots and their nested subclasses. */
export function readTeamRoster(file: GameFile, _entry: FaEntry): RosterClass[] {
  const block = classesBlock(file);
  if (!block) return [];
  const out: RosterClass[] = [];
  for (const child of block.children) {
    if (!isKeyValueToken(child)) continue;
    const slot = classNumber(child.key);
    if (slot === null) continue;
    const subBlock = subclassBlock(file, slot);
    const subclasses: RosterSubclass[] = [];
    for (const sc of subBlock?.children ?? []) {
      if (!isKeyValueToken(sc)) continue;
      const subSlot = subclassNumber(sc.key);
      if (subSlot === null) continue;
      subclasses.push({ blockKey: subBlock!.key, key: sc.key, slot: subSlot, className: sc.value });
    }
    subclasses.sort((a, b) => a.slot - b.slot);
    out.push({ key: child.key, slot, className: child.value, subclasses });
  }
  out.sort((a, b) => a.slot - b.slot);
  return out;
}

function ensureBlock(file: GameFile, key: string): FaBlockToken {
  const existing = file.document.tokens.find((t): t is FaBlockToken =>
    isBlockToken(t) && t.key.toLowerCase() === key.toLowerCase());
  if (existing) return existing;
  const eol = detectLineEnding(file.originalText || "\n");
  const block = createBlockToken({
    line: 0, leadingWhitespace: "", key,
    headerSuffix: eol, braceOnSameLine: false, braceLeadingWhitespace: "",
    braceSuffix: eol, children: [], closed: true,
    closeLeadingWhitespace: "", closeSuffix: eol,
  });
  file.document.tokens.push(block);
  return block;
}

function appendChild(block: FaBlockToken, key: string, value: string,
  eol: string, quoted = false): FaKeyValueToken {
  const indent = block.children.find(isKeyValueToken)?.leadingWhitespace ?? "\t";
  const token = createKeyValueToken({
    line: 0, leadingWhitespace: indent, key,
    keySeparator: " ", hasValue: true, valueQuoted: quoted,
    value, suffix: eol,
  });
  block.children.push(token);
  return token;
}

export function updateTeamClass(file: GameFile, _entry: FaEntry, slot: number, className: string): boolean {
  const block = classesBlock(file);
  if (!block) return false;
  const child = block.children.find((t): t is FaKeyValueToken =>
    isKeyValueToken(t) && classNumber(t.key) === slot);
  if (!child) return false;
  child.value = className;
  child.hasValue = true;
  if (child.keySeparator.length === 0) child.keySeparator = " ";
  return true;
}

export function addTeamClass(file: GameFile, entry: FaEntry, className = ""): boolean {
  const max = maxTeamClasses(entry.template.format);
  const used = new Set(readTeamRoster(file, entry).map(c => c.slot));
  let slot = 1;
  while (slot <= max && used.has(slot)) slot++;
  if (slot > max) return false;
  const block = classesBlock(file) ?? ensureBlock(file, "Classes");
  appendChild(block, `class${slot}`, className, detectLineEnding(file.originalText || "\n"));
  return true;
}

export function removeTeamClass(file: GameFile, _entry: FaEntry, slot: number): boolean {
  const block = classesBlock(file);
  if (!block) return false;
  const index = block.children.findIndex((t) => isKeyValueToken(t) && classNumber(t.key) === slot);
  if (index < 0) return false;
  block.children.splice(index, 1);
  const subKey = `subclassesforclass${slot}`.toLowerCase();
  file.document.tokens = file.document.tokens.filter((t) =>
    !(isBlockToken(t) && t.key.toLowerCase() === subKey));
  return true;
}

export function updateTeamSubclass(file: GameFile, _entry: FaEntry, classSlot: number,
  subclassKey: string, className: string): boolean {
  const block = subclassBlock(file, classSlot);
  if (!block) return false;
  const child = block.children.find((t): t is FaKeyValueToken =>
    isKeyValueToken(t) && t.key.toLowerCase() === subclassKey.toLowerCase());
  if (!child) return false;
  child.value = className;
  child.hasValue = true;
  if (child.keySeparator.length === 0) child.keySeparator = " ";
  return true;
}

export function addTeamSubclass(file: GameFile, _entry: FaEntry, classSlot: number,
  className = ""): boolean {
  const blockKey = `SubclassesForClass${classSlot}`;
  const block = subclassBlock(file, classSlot) ?? ensureBlock(file, blockKey);
  const used = new Set(block.children.filter(isKeyValueToken)
    .map(t => subclassNumber(t.key)).filter((n): n is number => n !== null));
  let slot = 1;
  while (slot <= 41 && used.has(slot)) slot++;
  if (slot > 41) return false;
  appendChild(block, `Subclass${slot}`, className, detectLineEnding(file.originalText || "\n"));
  return true;
}

export function removeTeamSubclass(file: GameFile, _entry: FaEntry, classSlot: number,
  subclassKey: string): boolean {
  const block = subclassBlock(file, classSlot);
  if (!block) return false;
  const index = block.children.findIndex((t) =>
    isKeyValueToken(t) && t.key.toLowerCase() === subclassKey.toLowerCase());
  if (index < 0) return false;
  block.children.splice(index, 1);
  return true;
}

/** Move a subclass token to another class slot, using the next free slot there. */
export function moveTeamSubclass(file: GameFile, _entry: FaEntry, fromSlot: number,
  subclassKey: string, toSlot: number): boolean {
  if (fromSlot === toSlot) return false;
  const fromBlock = subclassBlock(file, fromSlot);
  if (!fromBlock) return false;
  const index = fromBlock.children.findIndex((t) =>
    isKeyValueToken(t) && t.key.toLowerCase() === subclassKey.toLowerCase());
  if (index < 0) return false;
  const source = fromBlock.children[index] as FaKeyValueToken;
  const toBlockKey = `SubclassesForClass${toSlot}`;
  const toBlock = subclassBlock(file, toSlot) ?? ensureBlock(file, toBlockKey);
  const used = new Set(toBlock.children.filter(isKeyValueToken)
    .map(t => subclassNumber(t.key)).filter((n): n is number => n !== null));
  let slot = 1;
  while (slot <= 41 && used.has(slot)) slot++;
  if (slot > 41) return false;
  fromBlock.children.splice(index, 1);
  const eol = detectLineEnding(file.originalText || "\n");
  const moved = createKeyValueToken({
    line: 0,
    leadingWhitespace: toBlock.children.find(isKeyValueToken)?.leadingWhitespace ?? source.leadingWhitespace,
    key: `Subclass${slot}`,
    keySeparator: " ",
    hasValue: true,
    valueQuoted: source.valueQuoted,
    value: source.value,
    hasClosingQuote: source.hasClosingQuote,
    suffix: eol,
  });
  toBlock.children.push(moved);
  return true;
}
