import {
  createBlockToken, createKeyValueToken, detectLineEnding, isBlockToken,
  isKeyValueToken, serializeToken, serializeTokens,
  type FaBlockToken, type FaKeyValueToken, type FaSyntaxDiagnostic, type FaToken,
} from "./token";
import { parseFa } from "./parser";

export interface SetValueOptions {
  /** Target block name; omitted/null means the document root. */
  block?: string | null;
  /** Zero-based occurrence of the target block. */
  blockOccurrence?: number;
  /** Zero-based occurrence of the key inside the scope. */
  occurrence?: number;
  /** Force quoting when writing; omitted preserves existing quoting. */
  quoted?: boolean;
  /** Create the key at the end of the scope when missing (default true). */
  create?: boolean;
}

export interface AddBlockOptions {
  /** Insert position among the scope's tokens; appends by default. */
  at?: number;
  children?: FaToken[];
  headerValue?: string;
  headerValueQuoted?: boolean;
  quoted?: boolean;
  lineEnding?: string;
  indent?: string;
}

/** Deterministic document wrapper around the raw token list. */
export class FaDocument {
  tokens: FaToken[];
  diagnostics: FaSyntaxDiagnostic[];
  /** Original text as parsed, retained for provenance/diffing. */
  readonly originalText: string;

  constructor(tokens: FaToken[], diagnostics: FaSyntaxDiagnostic[] = [], originalText = "") {
    this.tokens = tokens;
    this.diagnostics = diagnostics;
    this.originalText = originalText;
  }

  static parse(text: string): FaDocument {
    const { tokens, diagnostics } = parseFa(text);
    return new FaDocument(tokens, diagnostics, text);
  }

  serialize(): string {
    return serializeTokens(this.tokens);
  }

  /** True when every byte still equals the text parsed into this document. */
  isUnchanged(): boolean {
    return this.serialize() === this.originalText;
  }

  /** Top-level block by key (case-insensitive), or null. */
  findBlock(key: string, occurrence = 0): FaBlockToken | null {
    return findBlockIn(this.tokens, key, occurrence);
  }

  /** Top-level blocks whose key starts with prefix (case-insensitive). */
  findBlocksByPrefix(prefix: string): FaBlockToken[] {
    return findBlocksByPrefixIn(this.tokens, prefix);
  }

  /** First scalar value for key in the root or a named block. */
  getValue(key: string, block?: string | null): string | undefined {
    return getValueIn(this.tokens, key, block);
  }

  /** All scalar values for key in document order within the scope. */
  getValues(key: string, block?: string | null): string[] {
    return getValuesIn(this.tokens, key, block);
  }

  /**
   * Update the first matching scalar, or create it in the scope when missing.
   * Only the target token's value/quoting changes; untouched tokens stay exact.
   */
  setValue(key: string, value: string, options: SetValueOptions = {}): boolean {
    const scope = options.block ? findBlockIn(this.tokens, options.block, options.blockOccurrence ?? 0)?.children : this.tokens;
    if (!scope) return false;
    const occurrence = options.occurrence ?? 0;
    const matches = scope.filter((t): t is FaKeyValueToken =>
      isKeyValueToken(t) && t.key.toLowerCase() === key.toLowerCase());
    const existing = matches[occurrence];
    if (existing) {
      existing.hasValue = true;
      existing.value = value;
      if (options.quoted !== undefined) {
        existing.valueQuoted = options.quoted;
        existing.hasClosingQuote = true;
      }
      if (existing.keySeparator.length === 0) existing.keySeparator = " ";
      return true;
    }
    if (options.create === false) return false;
    const indent = scope.find(isKeyValueToken)?.leadingWhitespace
      ?? scope.find(isBlockToken)?.leadingWhitespace ?? "";
    const suffix = scope.find((t): t is FaKeyValueToken => isKeyValueToken(t))?.suffix ?? detectLineEnding(this.serialize());
    scope.push(createKeyValueToken({
      line: 0,
      leadingWhitespace: indent,
      key,
      keySeparator: " ",
      hasValue: true,
      valueQuoted: options.quoted ?? false,
      value,
      suffix,
    }));
    return true;
  }

  /** Add a block to the document root (or a named parent block). */
  addBlock(key: string, options: AddBlockOptions = {}, parent?: string | null): FaBlockToken | null {
    const scope = parent ? findBlockIn(this.tokens, parent, 0)?.children : this.tokens;
    if (!scope) return null;
    const eol = options.lineEnding ?? detectLineEnding(this.originalText || "\n");
    const indent = options.indent ?? "  ";
    const block = createBlockToken({
      line: 0,
      leadingWhitespace: indent,
      keyQuoted: options.quoted ?? false,
      key,
      headerSuffix: eol,
      braceOnSameLine: false,
      braceLeadingWhitespace: indent,
      braceSuffix: eol,
      children: options.children ?? [],
      closed: true,
      closeLeadingWhitespace: indent,
      closeSuffix: eol,
      hasHeaderValue: options.headerValue !== undefined,
      headerValueQuoted: options.headerValueQuoted ?? false,
      headerValue: options.headerValue ?? "",
    });
    const index = options.at === undefined ? scope.length : Math.max(0, Math.min(scope.length, options.at));
    scope.splice(index, 0, block);
    return block;
  }

  /** Remove a block by key/occurrence; returns true when one was removed. */
  removeBlock(key: string, occurrence = 0): boolean {
    const index = this.tokens.findIndex((t) => {
      if (!isBlockToken(t) || t.key.toLowerCase() !== key.toLowerCase()) return false;
      if (occurrence === 0) return true;
      occurrence--;
      return false;
    });
    if (index < 0) return false;
    this.tokens.splice(index, 1);
    return true;
  }

  /** Clone via re-parsing serialized text; diagnostics are recomputed. */
  clone(): FaDocument {
    return FaDocument.parse(this.serialize());
  }

  /** Exact per-token raw text, useful for diffing and tests. */
  rawTokens(): string[] {
    return this.tokens.map(serializeToken);
  }
}

export function findBlockIn(tokens: readonly FaToken[], key: string, occurrence = 0): FaBlockToken | null {
  const wanted = key.toLowerCase();
  for (const token of tokens) {
    if (isBlockToken(token) && token.key.toLowerCase() === wanted) {
      if (occurrence === 0) return token;
      occurrence--;
    }
  }
  return null;
}

export function findBlocksByPrefixIn(tokens: readonly FaToken[], prefix: string): FaBlockToken[] {
  const wanted = prefix.toLowerCase();
  return tokens.filter((t): t is FaBlockToken => isBlockToken(t) && t.key.toLowerCase().startsWith(wanted));
}

function scopeTokens(tokens: readonly FaToken[], block?: string | null): readonly FaToken[] | null {
  if (!block) return tokens;
  return findBlockIn(tokens, block)?.children ?? null;
}

export function getValueIn(tokens: readonly FaToken[], key: string, block?: string | null): string | undefined {
  const values = getValuesIn(tokens, key, block);
  return values[0];
}

export function getValuesIn(tokens: readonly FaToken[], key: string, block?: string | null): string[] {
  const scope = scopeTokens(tokens, block);
  if (!scope) return [];
  const wanted = key.toLowerCase();
  return scope
    .filter((t): t is FaKeyValueToken => isKeyValueToken(t) && t.key.toLowerCase() === wanted)
    .map((t) => t.value);
}

/** Find the first scalar token (not just its value). */
export function findValueToken(tokens: readonly FaToken[], key: string,
  scope: readonly FaToken[] = tokens): FaKeyValueToken | null {
  const wanted = key.toLowerCase();
  return scope.find((t): t is FaKeyValueToken => isKeyValueToken(t) && t.key.toLowerCase() === wanted) ?? null;
}

export { serializeToken };
