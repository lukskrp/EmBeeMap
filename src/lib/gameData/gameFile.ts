import type { SetValueOptions } from "../fa/document";
import { FaDocument } from "../fa/document";
import { decodeFaBytes, encodeFaText, type FaEncoding } from "../fa/encoding";
import { base64ToBytes, normalizeGamePath, type GameTextRead } from "./profile";
import type { ResolvedTemplate } from "./template";

export type GameFileSource =
  | { kind: "pk3"; root?: string; pk3: string; entry: string }
  | { kind: "loose"; root?: string; path: string };

export interface GameFileInit {
  source: GameFileSource;
  virtualPath: string;
  bytes: Uint8Array;
  template?: ResolvedTemplate | null;
  id?: string;
}

export interface GameFileReadInit {
  source: GameFileSource;
  virtualPath: string;
  read: GameTextRead;
  template?: ResolvedTemplate | null;
  id?: string;
}

/**
 * One game text asset: original bytes/encoding plus a lazy, editable FA
 * document. `bytes()` always re-encodes the current document with the
 * original encoding/BOM; untouched files round-trip byte-identically.
 */
export class GameFile {
  readonly id: string;
  readonly source: GameFileSource;
  readonly virtualPath: string;
  readonly template: ResolvedTemplate | null;
  readonly originalBytes: Uint8Array;
  readonly originalText: string;
  readonly encoding: FaEncoding;
  readonly bom: boolean;
  private _document: FaDocument | undefined;

  constructor(init: GameFileInit) {
    this.source = init.source;
    this.virtualPath = normalizeGamePath(init.virtualPath);
    this.template = init.template ?? null;
    this.originalBytes = new Uint8Array(init.bytes);
    const decoded = decodeFaBytes(this.originalBytes);
    this.originalText = decoded.text;
    this.encoding = decoded.encoding;
    this.bom = decoded.bom;
    this.id = init.id ?? (init.source.kind === "pk3"
      ? `pk3:${init.source.pk3.replace(/\\/g, "/")}!${init.source.entry.replace(/\\/g, "/")}`
      : `loose:${init.source.path.replace(/\\/g, "/")}`);
  }

  static fromRead(init: GameFileReadInit): GameFile {
    return new GameFile({
      source: init.source,
      virtualPath: init.virtualPath,
      bytes: base64ToBytes(init.read.bytesBase64),
      template: init.template,
      id: init.id,
    });
  }

  get extension(): string {
    const normalized = this.virtualPath.toLowerCase();
    const slash = normalized.lastIndexOf("/");
    const dot = normalized.lastIndexOf(".");
    return dot > slash ? normalized.slice(dot) : "";
  }

  get format(): string {
    return this.template?.format ?? (this.extension.startsWith(".") ? this.extension.slice(1) : this.extension);
  }

  /** Lazy parsed document; reset by `revert()`. */
  get document(): FaDocument {
    if (!this._document) this._document = FaDocument.parse(this.originalText);
    return this._document;
  }

  /** Current serialized text. */
  get text(): string {
    return this.document.serialize();
  }

  get hasPendingEdits(): boolean {
    return this.text !== this.originalText;
  }

  /** Stable in-memory fingerprint for exact-copy detection. */
  get originalFingerprint(): string {
    return `${this.encoding}|${this.bom ? 1 : 0}|${this.originalText}`;
  }

  /** Current text encoded with the original encoding and BOM. */
  toBytes(): Uint8Array {
    return encodeFaText(this.text, this.encoding, this.bom);
  }

  setValue(key: string, value: string, options?: SetValueOptions): boolean {
    return this.document.setValue(key, value, options);
  }

  /** Replace the whole document (raw editor); parsing stays lazy until read. */
  replaceText(text: string): void {
    this._document = FaDocument.parse(text);
  }

  /** Discard all edits and return to the original bytes/text. */
  revert(): void {
    this._document = undefined;
  }
}
