// Byte-exact FA token model shared by the editor, CLI and MCP.
// Every token reconstructs its original text; untouched tokens never normalize.

export type FaTokenKind = "keyValue" | "block" | "comment" | "blank" | "unknown";

export type FaSyntaxCode = "FA001" | "FA002" | "FA003" | "FA004";

export interface FaSyntaxDiagnostic {
  code: FaSyntaxCode;
  severity: "error" | "warning";
  message: string;
  line: number;
}

export interface FaKeyValueToken {
  kind: "keyValue";
  line: number;
  leadingWhitespace: string;
  keyQuoted: boolean;
  key: string;
  /** False only when a quoted key never closes before EOF. */
  keyHasClosingQuote: boolean;
  /** Whitespace between key and value; empty when the key has no value. */
  keySeparator: string;
  hasValue: boolean;
  valueQuoted: boolean;
  value: string;
  /** False only when a quoted value never closes before EOF. */
  hasClosingQuote: boolean;
  /** Trailing whitespace, trailing comment and line ending after the value/key. */
  suffix: string;
  readonly raw: string;
}

export interface FaBlockToken {
  kind: "block";
  line: number;
  /** Indentation before the header key or before `{` for an anonymous block. */
  leadingWhitespace: string;
  keyQuoted: boolean;
  /** Empty and unquoted for an anonymous block (shader stages, nested blocks). */
  key: string;
  /** False only when a quoted block key never closes before EOF. */
  keyHasClosingQuote: boolean;
  keySeparator: string;
  hasHeaderValue: boolean;
  headerValueQuoted: boolean;
  headerValue: string;
  headerHasClosingQuote: boolean;
  /** Trailing whitespace/comment/line ending on the header line. */
  headerSuffix: string;
  /** Complete blank/comment lines between a header line and a later `{`. */
  betweenHeaderAndBraceRaw: string;
  braceOnSameLine: boolean;
  /** Indentation before `{` (or spaces between the header and an inline `{`). */
  braceLeadingWhitespace: string;
  /** Everything after `{` through its line ending. */
  braceSuffix: string;
  children: FaToken[];
  closed: boolean;
  closeLeadingWhitespace: string;
  /** Everything after `}` through its line ending. */
  closeSuffix: string;
  readonly raw: string;
}

export interface FaRawToken {
  kind: "comment" | "blank" | "unknown";
  line: number;
  text: string;
  readonly raw: string;
}

export type FaToken = FaKeyValueToken | FaBlockToken | FaRawToken;

/** Attach a computed, non-enumerable `raw` getter so edits never leave it stale. */
function withRaw<T extends object>(token: T): T & { readonly raw: string } {
  Object.defineProperty(token, "raw", {
    enumerable: false,
    configurable: true,
    get() {
      return serializeToken(this as unknown as FaToken);
    },
  });
  return token as T & { readonly raw: string };
}

export function createKeyValueToken(
  fields: Partial<Omit<FaKeyValueToken, "kind" | "raw">> & { key: string },
): FaKeyValueToken {
  return withRaw<Omit<FaKeyValueToken, "raw">>({
    kind: "keyValue",
    line: fields.line ?? 0,
    leadingWhitespace: fields.leadingWhitespace ?? "",
    keyQuoted: fields.keyQuoted ?? false,
    key: fields.key,
    keyHasClosingQuote: fields.keyHasClosingQuote ?? true,
    keySeparator: fields.keySeparator ?? " ",
    hasValue: fields.hasValue ?? fields.value !== undefined,
    valueQuoted: fields.valueQuoted ?? false,
    value: fields.value ?? "",
    hasClosingQuote: fields.hasClosingQuote ?? true,
    suffix: fields.suffix ?? "\n",
  }) as FaKeyValueToken;
}

export function createBlockToken(
  fields: Partial<Omit<FaBlockToken, "kind" | "raw">> = {},
): FaBlockToken {
  return withRaw<Omit<FaBlockToken, "raw">>({
    kind: "block",
    line: fields.line ?? 0,
    leadingWhitespace: fields.leadingWhitespace ?? "",
    keyQuoted: fields.keyQuoted ?? false,
    key: fields.key ?? "",
    keyHasClosingQuote: fields.keyHasClosingQuote ?? true,
    keySeparator: fields.keySeparator ?? "",
    hasHeaderValue: fields.hasHeaderValue ?? false,
    headerValueQuoted: fields.headerValueQuoted ?? false,
    headerValue: fields.headerValue ?? "",
    headerHasClosingQuote: fields.headerHasClosingQuote ?? true,
    headerSuffix: fields.headerSuffix ?? "\n",
    betweenHeaderAndBraceRaw: fields.betweenHeaderAndBraceRaw ?? "",
    braceOnSameLine: fields.braceOnSameLine ?? false,
    braceLeadingWhitespace: fields.braceLeadingWhitespace ?? "",
    braceSuffix: fields.braceSuffix ?? "\n",
    children: fields.children ?? [],
    closed: fields.closed ?? true,
    closeLeadingWhitespace: fields.closeLeadingWhitespace ?? "",
    closeSuffix: fields.closeSuffix ?? "\n",
  }) as FaBlockToken;
}

export function createRawToken(
  kind: FaRawToken["kind"], text: string, line = 0,
): FaRawToken {
  return withRaw<Omit<FaRawToken, "raw">>({ kind, line, text }) as FaRawToken;
}

export function isKeyValueToken(token: FaToken): token is FaKeyValueToken {
  return token.kind === "keyValue";
}

export function isBlockToken(token: FaToken): token is FaBlockToken {
  return token.kind === "block";
}

function wrapQuote(text: string, quoted: boolean, closing = true): string {
  if (!quoted) return text;
  return `"${text}${closing ? '"' : ""}`;
}

/** Exact source text of one token. */
export function serializeToken(token: FaToken): string {
  switch (token.kind) {
    case "keyValue": {
      const key = wrapQuote(token.key, token.keyQuoted, token.keyHasClosingQuote);
      if (!token.hasValue) return token.leadingWhitespace + key + token.suffix;
      return token.leadingWhitespace + key + token.keySeparator
        + wrapQuote(token.value, token.valueQuoted, token.hasClosingQuote) + token.suffix;
    }
    case "block": {
      const key = wrapQuote(token.key, token.keyQuoted, token.keyHasClosingQuote);
      const headerValue = token.hasHeaderValue
        ? token.keySeparator + wrapQuote(token.headerValue, token.headerValueQuoted, token.headerHasClosingQuote)
        : "";
      const children = token.children.map(serializeToken).join("");
      const close = token.closed ? token.closeLeadingWhitespace + "}" + token.closeSuffix : "";
      return token.leadingWhitespace + key + headerValue + token.headerSuffix
        + token.betweenHeaderAndBraceRaw + token.braceLeadingWhitespace + "{"
        + token.braceSuffix + children + close;
    }
    case "comment":
    case "blank":
    case "unknown":
      return token.text;
  }
}

/** Exact source text of an ordered token list. */
export function serializeTokens(tokens: readonly FaToken[]): string {
  return tokens.map(serializeToken).join("");
}

/** Dominant line ending of a text, defaulting to LF. */
export function detectLineEnding(text: string): string {
  const index = text.search(/\r\n|\n|\r/);
  if (index < 0) return "\n";
  if (text.startsWith("\r\n", index)) return "\r\n";
  return text[index];
}

/** Walk every token in document order, descending into blocks. */
export function* walkTokens(tokens: readonly FaToken[]): Generator<FaToken> {
  for (const token of tokens) {
    yield token;
    if (token.kind === "block") yield* walkTokens(token.children);
  }
}
