// Tolerant, byte-exact parser for the generic FA / block-key-value grammar used
// by MB2 and JKA text game files. Unrecognized input is preserved verbatim.
import {
  createBlockToken, createKeyValueToken, createRawToken,
  type FaBlockToken, type FaKeyValueToken, type FaRawToken,
  type FaSyntaxDiagnostic, type FaToken,
} from "./token";

export interface FaParseResult {
  tokens: FaToken[];
  diagnostics: FaSyntaxDiagnostic[];
}

export function parseFa(text: string): FaParseResult {
  return new FaParser(text).parse();
}

class FaParser {
  private pos = 0;
  private line = 1;
  private readonly diagnostics: FaSyntaxDiagnostic[] = [];

  constructor(private readonly text: string) {}

  parse(): FaParseResult {
    const tokens = this.parseTokenList(false);
    return { tokens, diagnostics: this.diagnostics };
  }

  private diagnostic(code: FaSyntaxDiagnostic["code"], severity: FaSyntaxDiagnostic["severity"],
    message: string, line: number) {
    this.diagnostics.push({ code, severity, message, line });
  }

  private advanceTo(target: number) {
    for (let i = this.pos; i < target; i++) {
      if (this.text[i] === "\n") this.line++;
      else if (this.text[i] === "\r" && this.text[i + 1] !== "\n") this.line++;
    }
    this.pos = target;
  }

  private skipHorizontal(index: number): number {
    let i = index;
    while (i < this.text.length && isHorizontalWhitespace(this.text[i])) i++;
    return i;
  }

  /** End index of the content on the line containing `from`, plus its EOL. */
  private lineEnd(from: number): { contentEnd: number; eol: string } {
    let i = from;
    while (i < this.text.length && this.text[i] !== "\n" && this.text[i] !== "\r") i++;
    if (i >= this.text.length) return { contentEnd: i, eol: "" };
    if (this.text[i] === "\r" && this.text[i + 1] === "\n") return { contentEnd: i, eol: "\r\n" };
    return { contentEnd: i, eol: this.text[i] };
  }

  private endOfLine(from: number): number {
    const { contentEnd, eol } = this.lineEnd(from);
    return contentEnd + eol.length;
  }

  private parseTokenList(stopAtClosingBrace: boolean): FaToken[] {
    const tokens: FaToken[] = [];
    while (this.pos < this.text.length) {
      const startPos = this.pos;
      const startLine = this.line;
      const p = this.skipHorizontal(startPos);
      const ch = this.text[p];

      // Blank line (including a line with only indentation).
      if (p >= this.text.length || ch === "\n" || ch === "\r") {
        const end = this.endOfLine(p);
        if (end === startPos) break;
        const raw = this.text.slice(startPos, end);
        this.advanceTo(end);
        tokens.push(createRawToken("blank", raw, startLine));
        continue;
      }

      // Full-line comment.
      if (this.text.startsWith("//", p)) {
        const end = this.endOfLine(p);
        const raw = this.text.slice(startPos, end);
        this.advanceTo(end);
        tokens.push(createRawToken("comment", raw, startLine));
        continue;
      }

      // Closing brace: ends a block's child list.
      if (ch === "}") {
        if (stopAtClosingBrace) return tokens;
        const end = this.endOfLine(p);
        const raw = this.text.slice(startPos, end);
        this.advanceTo(end);
        this.diagnostic("FA001", "error", "unexpected closing brace", startLine);
        tokens.push(createRawToken("unknown", raw, startLine));
        continue;
      }

      // Anonymous block, e.g. a shader stage.
      if (ch === "{") {
        tokens.push(this.parseBlock(startLine, {
          leadingWhitespace: this.text.slice(startPos, p),
          keyQuoted: false,
          key: "",
          keyHasClosingQuote: true,
          keySeparator: "",
          hasHeaderValue: false,
          headerValueQuoted: false,
          headerValue: "",
          headerHasClosingQuote: true,
          headerSuffix: "",
          betweenHeaderAndBraceRaw: "",
          braceOnSameLine: true,
        }, p));
        continue;
      }

      // Named key: key-value pair, header line, or inline block header.
      const leadingWhitespace = this.text.slice(startPos, p);
      let q = p;
      let keyQuoted = false;
      let keyHasClosingQuote = true;
      let key = "";
      if (this.text[q] === '"') {
        keyQuoted = true;
        const close = this.text.indexOf('"', q + 1);
        if (close < 0) {
          keyHasClosingQuote = false;
          key = this.text.slice(q + 1);
          this.diagnostic("FA002", "warning", "unterminated quoted key", startLine);
          q = this.text.length;
        } else {
          key = this.text.slice(q + 1, close);
          q = close + 1;
        }
      } else {
        const keyStart = q;
        while (q < this.text.length && !isHorizontalWhitespace(this.text[q])
          && this.text[q] !== "\n" && this.text[q] !== "\r"
          && this.text[q] !== "{" && this.text[q] !== "}") q++;
        key = this.text.slice(keyStart, q);
      }
      if (key.length === 0) {
        const end = this.endOfLine(q);
        const raw = this.text.slice(startPos, end);
        this.advanceTo(end);
        this.diagnostic("FA003", "warning", "unrecognized token", startLine);
        tokens.push(createRawToken("unknown", raw, startLine));
        continue;
      }

      const afterKey = q;
      const k = this.skipHorizontal(afterKey);
      const next = this.text[k];

      // Header line with the brace on the same line: `ClassInfo {`.
      if (next === "{") {
        tokens.push(this.parseBlock(startLine, {
          leadingWhitespace, keyQuoted, key, keyHasClosingQuote, keySeparator: "",
          hasHeaderValue: false, headerValueQuoted: false, headerValue: "",
          headerHasClosingQuote: true, headerSuffix: "",
          betweenHeaderAndBraceRaw: "", braceOnSameLine: true,
        }, k, this.text.slice(afterKey, k)));
        continue;
      }

      // No value on this line: either a block header with a later `{`, or a
      // presence-style key.
      if (k >= this.text.length || next === "\n" || next === "\r"
        || this.text.startsWith("//", k)) {
        const headerLineEnd = this.endOfLine(k);
        const brace = this.findBlockBrace(headerLineEnd);
        if (brace) {
          tokens.push(this.parseBlock(startLine, {
            leadingWhitespace, keyQuoted, key, keyHasClosingQuote, keySeparator: "",
            hasHeaderValue: false, headerValueQuoted: false, headerValue: "",
            headerHasClosingQuote: true,
            headerSuffix: this.text.slice(afterKey, headerLineEnd),
            betweenHeaderAndBraceRaw: this.text.slice(headerLineEnd, brace.lineStart),
            braceOnSameLine: false,
          }, brace.bracePos));
        } else {
          const suffix = this.text.slice(afterKey, headerLineEnd);
          this.advanceTo(headerLineEnd);
          tokens.push(createKeyValueToken({
            line: startLine, leadingWhitespace, keyQuoted, key, keyHasClosingQuote,
            keySeparator: "", hasValue: false, valueQuoted: false, value: "",
            hasClosingQuote: true, suffix,
          }));
        }
        continue;
      }

      // A value follows the key.
      const keySeparator = this.text.slice(afterKey, k);
      let valueQuoted = false;
      let hasClosingQuote = true;
      let value = "";
      let valueEnd = k;
      if (next === '"') {
        valueQuoted = true;
        const close = this.text.indexOf('"', k + 1);
        if (close < 0) {
          hasClosingQuote = false;
          value = this.text.slice(k + 1);
          valueEnd = this.text.length;
          this.diagnostic("FA002", "warning", "unterminated quoted value", startLine);
        } else {
          value = this.text.slice(k + 1, close);
          valueEnd = close + 1;
        }
      } else {
        // Bare values may contain several whitespace-separated tokens
        // (blendFunc, tcMod, deformVertexes, etc.). Stop at an inline brace,
        // a whitespace-preceded `//` comment, or the end of the line.
        const valueStart = k;
        const contentEnd = this.lineEnd(k).contentEnd;
        while (valueEnd < contentEnd) {
          const ch = this.text[valueEnd];
          if (ch === "{" || ch === "}") break;
          if (ch === "/" && this.text[valueEnd + 1] === "/" && valueEnd > valueStart
            && isHorizontalWhitespace(this.text[valueEnd - 1])) break;
          valueEnd++;
        }
        while (valueEnd > valueStart && isHorizontalWhitespace(this.text[valueEnd - 1])) valueEnd--;
        value = this.text.slice(valueStart, valueEnd);
      }

      const afterValue = valueEnd;
      const t = this.skipHorizontal(afterValue);
      // Inline block header with a header value: `myBlock "arg" {`.
      if (hasClosingQuote && this.text[t] === "{") {
        tokens.push(this.parseBlock(startLine, {
          leadingWhitespace, keyQuoted, key, keyHasClosingQuote, keySeparator,
          hasHeaderValue: true, headerValueQuoted: valueQuoted, headerValue: value,
          headerHasClosingQuote: hasClosingQuote, headerSuffix: "",
          betweenHeaderAndBraceRaw: "", braceOnSameLine: true,
        }, t, this.text.slice(afterValue, t)));
        continue;
      }

      // A closing brace on the same line belongs to the block, not this value.
      const suffixEnd = this.text[t] === "}" ? t : this.endOfLine(afterValue);
      const suffix = this.text.slice(afterValue, suffixEnd);
      this.advanceTo(suffixEnd);
      const token: FaKeyValueToken = createKeyValueToken({
        line: startLine, leadingWhitespace, keyQuoted, key, keyHasClosingQuote, keySeparator,
        hasValue: true, valueQuoted, value, hasClosingQuote, suffix,
      });
      tokens.push(token);
    }
    return tokens;
  }

  /**
   * Find the opening brace for a block header that had no brace on its own
   * line. Only blank and comment lines may sit between header and brace.
   */
  private findBlockBrace(from: number): { lineStart: number; bracePos: number } | null {
    let i = from;
    while (i < this.text.length) {
      const lineStart = i;
      const p = this.skipHorizontal(i);
      if (p >= this.text.length) return null;
      if (this.text[p] === "\n" || this.text[p] === "\r") {
        i = this.endOfLine(p);
        continue;
      }
      if (this.text.startsWith("//", p)) {
        i = this.endOfLine(p);
        continue;
      }
      if (this.text[p] === "{") return { lineStart, bracePos: p };
      return null;
    }
    return null;
  }

  private parseBlock(
    startLine: number,
    header: Pick<FaBlockToken,
      "leadingWhitespace" | "keyQuoted" | "key" | "keyHasClosingQuote" | "keySeparator"
      | "hasHeaderValue" | "headerValueQuoted" | "headerValue" | "headerHasClosingQuote"
      | "headerSuffix" | "betweenHeaderAndBraceRaw" | "braceOnSameLine">,
    bracePos: number,
    inlineBraceLeading = "",
  ): FaBlockToken {
    // `bracePos` points at `{`.
    const afterBrace = bracePos + 1;
    const braceLineEnd = this.endOfLine(afterBrace);
    const braceSuffix = this.text.slice(afterBrace, braceLineEnd);
    const braceLeadingWhitespace = header.braceOnSameLine
      ? inlineBraceLeading
      : this.text.slice(this.lineStartBefore(bracePos), bracePos);
    this.advanceTo(braceLineEnd);
    const children = this.parseTokenList(true);
    let closed = false;
    let closeLeadingWhitespace = "";
    let closeSuffix = "";
    if (this.pos < this.text.length) {
      // parseTokenList(true) stopped at the start of a line whose first
      // non-horizontal character is `}`.
      const lineStart = this.pos;
      const p = this.skipHorizontal(lineStart);
      if (p < this.text.length && this.text[p] === "}") {
        closeLeadingWhitespace = this.text.slice(lineStart, p);
        const afterClose = p + 1;
        const end = this.endOfLine(afterClose);
        closeSuffix = this.text.slice(afterClose, end);
        this.advanceTo(end);
        closed = true;
      }
    }
    if (!closed) {
      this.diagnostic("FA001", "error",
        `block "${header.key || "(anonymous)"}" has no closing brace`, startLine);
    }
    return createBlockToken({
      line: startLine,
      leadingWhitespace: header.leadingWhitespace,
      keyQuoted: header.keyQuoted,
      key: header.key,
      keyHasClosingQuote: header.keyHasClosingQuote,
      keySeparator: header.keySeparator,
      hasHeaderValue: header.hasHeaderValue,
      headerValueQuoted: header.headerValueQuoted,
      headerValue: header.headerValue,
      headerHasClosingQuote: header.headerHasClosingQuote,
      headerSuffix: header.headerSuffix,
      betweenHeaderAndBraceRaw: header.betweenHeaderAndBraceRaw,
      braceOnSameLine: header.braceOnSameLine,
      braceLeadingWhitespace,
      braceSuffix,
      children,
      closed,
      closeLeadingWhitespace,
      closeSuffix,
    });
  }

  private lineStartBefore(index: number): number {
    let i = index;
    while (i > 0 && this.text[i - 1] !== "\n" && this.text[i - 1] !== "\r") i--;
    return i;
  }
}

function isHorizontalWhitespace(ch: string): boolean {
  return ch === " " || ch === "\t" || ch === "\f" || ch === "\v";
}

// Keep the raw-token type reachable for consumers that narrow by kind.
export type { FaRawToken };

