export const DECK_EXPORT_FORMAT = 'marp-live-deck';
export const DECK_EXPORT_VERSION = 1;
export const MAX_DECK_BYTES = 1_000_000;
export const MAX_IMPORT_BYTES = MAX_DECK_BYTES;
/** JSON escaping (up to six characters per source byte) can legitimately make an
 * envelope much larger than the decoded Markdown limit. Keep a separate bound. */
export const MAX_JSON_IMPORT_BYTES = MAX_DECK_BYTES * 16;
export const MARKDOWN_FILE_NAME = 'slides.md';
export const JSON_FILE_NAME = 'slides.json';
export const HTML_FILE_NAME = 'slides.html';

export const NEW_DECK_MARKDOWN = `---
marp: true
paginate: true
---

# New deck

Write your first slide here.
`;

export type ImportErrorCode =
  | 'too-large'
  | 'invalid-utf8'
  | 'invalid-json'
  | 'unsupported-format'
  | 'invalid-deck'
  | 'unreadable';

export class DeckImportError extends Error {
  readonly code: ImportErrorCode;

  constructor(code: ImportErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'DeckImportError';
    this.code = code;
  }
}

export interface DeckExportV1 {
  format: typeof DECK_EXPORT_FORMAT;
  version: typeof DECK_EXPORT_VERSION;
  exportedAt: string;
  title: string;
  markdown: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).byteLength;
}

/** Decode a UTF-8 file without silently replacing malformed byte sequences. */
export function decodeUtf8File(bytes: ArrayBuffer, maxBytes = MAX_IMPORT_BYTES): string {
  if (bytes.byteLength > maxBytes) {
    throw new DeckImportError(
      'too-large',
      `That file is larger than the ${Math.round(maxBytes / 1_000_000)} MB import limit.`,
    );
  }
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch (error) {
    throw new DeckImportError('invalid-utf8', 'That file is not valid UTF-8 text.', { cause: error });
  }
}

export function parseDeckExportJson(text: string): { markdown: string; title: string } {
  if (utf8ByteLength(text) > MAX_JSON_IMPORT_BYTES) {
    throw new DeckImportError(
      'too-large',
      `That JSON file is larger than the ${Math.round(MAX_JSON_IMPORT_BYTES / 1_000_000)} MB JSON import limit.`,
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new DeckImportError('invalid-json', 'That file is not valid JSON.', { cause: error });
  }

  if (!isRecord(parsed) || parsed.format !== DECK_EXPORT_FORMAT) {
    throw new DeckImportError(
      'unsupported-format',
      'That JSON file is not a Marp Live deck export.',
    );
  }
  if (parsed.version !== DECK_EXPORT_VERSION) {
    throw new DeckImportError(
      'unsupported-format',
      `Deck JSON version ${String(parsed.version)} is not supported. Import a version ${DECK_EXPORT_VERSION} export.`,
    );
  }
  if (typeof parsed.markdown !== 'string') {
    throw new DeckImportError(
      'invalid-deck',
      'That Marp Live export is missing its Markdown source.',
    );
  }
  if (utf8ByteLength(parsed.markdown) > MAX_DECK_BYTES) {
    throw new DeckImportError(
      'too-large',
      `That deck is larger than the ${Math.round(MAX_DECK_BYTES / 1_000_000)} MB deck limit.`,
    );
  }

  return {
    markdown: parsed.markdown,
    title: typeof parsed.title === 'string' ? parsed.title : '',
  };
}

export function createDeckExport(
  markdown: string,
  title: string,
  exportedAt = new Date().toISOString(),
): DeckExportV1 {
  return {
    format: DECK_EXPORT_FORMAT,
    version: DECK_EXPORT_VERSION,
    exportedAt,
    title,
    markdown,
  };
}

export function stringifyDeckExport(markdown: string, title: string): string {
  return `${JSON.stringify(createDeckExport(markdown, title), null, 2)}\n`;
}

export function isJsonFile(file: Pick<File, 'name' | 'type'>): boolean {
  return file.name.toLowerCase().endsWith('.json') || file.type === 'application/json';
}

export function readableImportError(error: unknown): string {
  if (error instanceof DeckImportError) return error.message;
  if (error instanceof DOMException && error.name === 'NotReadableError') {
    return 'That file could not be read. Check that it is still available and try again.';
  }
  return 'That file could not be read as a Markdown or JSON deck.';
}
