import { describe, expect, it } from 'vitest';
import {
  DECK_EXPORT_FORMAT,
  DECK_EXPORT_VERSION,
  DeckImportError,
  MAX_IMPORT_BYTES,
  MAX_JSON_IMPORT_BYTES,
  createDeckExport,
  decodeUtf8File,
  parseDeckExportJson,
  stringifyDeckExport,
  utf8ByteLength,
} from '../draft';

describe('deck import validation', () => {
  it('decodes valid UTF-8 exactly, including Unicode and a BOM', () => {
    const value = '\uFEFF# Héllo 🚀\r\n— ready';
    const bytes = new TextEncoder().encode(value).buffer;
    expect(decodeUtf8File(bytes)).toBe(value);
  });

  it('rejects invalid UTF-8 and oversized files instead of replacing characters', () => {
    expect(() => decodeUtf8File(new Uint8Array([0xff, 0xfe, 0x61]).buffer)).toThrowError(DeckImportError);
    try {
      decodeUtf8File(new Uint8Array([0xff, 0xfe, 0x61]).buffer);
    } catch (error) {
      expect((error as DeckImportError).code).toBe('invalid-utf8');
    }
    expect(() => decodeUtf8File(new ArrayBuffer(MAX_IMPORT_BYTES + 1))).toThrow(/larger than/);
  });

  it('round-trips a versioned JSON envelope without changing Markdown', () => {
    const markdown = '---\nmarp: true\ntheme: gaia\n---\n\n# 日本語 🚀\n\n```yaml\n---\nstill code\n```\n\n<!-- _class: invert -->\n\n<!-- a note -->\n';
    const exported = createDeckExport(markdown, 'Demo', '2026-12-27T00:00:00.000Z');
    expect(exported).toMatchObject({
      format: DECK_EXPORT_FORMAT,
      version: DECK_EXPORT_VERSION,
      exportedAt: '2026-12-27T00:00:00.000Z',
      title: 'Demo',
      markdown,
    });
    expect(parseDeckExportJson(JSON.stringify(exported))).toEqual({ markdown, title: 'Demo' });
    expect(parseDeckExportJson(stringifyDeckExport(markdown, 'Demo')).markdown).toBe(markdown);
  });

  it('rejects malformed JSON and non-deck JSON', () => {
    for (const text of ['{nope', '[]', 'null', '"text"', '{"format":"other","version":1,"markdown":"# A"}']) {
      expect(() => parseDeckExportJson(text)).toThrowError(DeckImportError);
    }
    try {
      parseDeckExportJson('{nope');
    } catch (error) {
      expect((error as DeckImportError).code).toBe('invalid-json');
    }
    try {
      parseDeckExportJson('{"format":"other","version":1,"markdown":"# A"}');
    } catch (error) {
      expect((error as DeckImportError).code).toBe('unsupported-format');
    }
  });

  it('round-trips a near-limit escaped Markdown source in a JSON envelope larger than the file limit', () => {
    const prefix = '---\r\nmarp: true\r\nunknownDirective: keep-me\r\n---\r\n\r\n\uFEFF# Large "quoted" deck\r\n\r\n';
    const unit = '"quoted" \\\\ caf\u00e9 \ud83d\ude80\n';
    const repetitions = Math.floor((MAX_IMPORT_BYTES - utf8ByteLength(prefix) - 10) / utf8ByteLength(unit));
    const markdown = `${prefix}${unit.repeat(repetitions)}`;
    expect(utf8ByteLength(markdown)).toBeGreaterThan(900_000);
    const json = stringifyDeckExport(markdown, 'Large test');
    expect(utf8ByteLength(markdown)).toBeLessThanOrEqual(MAX_IMPORT_BYTES);
    expect(utf8ByteLength(json)).toBeGreaterThan(MAX_IMPORT_BYTES);
    expect(utf8ByteLength(json)).toBeLessThanOrEqual(MAX_JSON_IMPORT_BYTES);
    expect(parseDeckExportJson(json).markdown).toBe(markdown);
  });

  it('bounds the serialized JSON envelope separately from the decoded source', () => {
    const giant = ' '.repeat(MAX_JSON_IMPORT_BYTES + 1);
    expect(() => parseDeckExportJson(giant)).toThrow(/JSON import limit/);
    expect(() => decodeUtf8File(new ArrayBuffer(MAX_JSON_IMPORT_BYTES + 1), MAX_JSON_IMPORT_BYTES)).toThrow(/16 MB/);
    expect(MAX_JSON_IMPORT_BYTES).toBeGreaterThan(MAX_IMPORT_BYTES);
  });

  it('rejects unsupported versions, missing Markdown, wrong types and oversized Markdown', () => {
    const valid = { format: DECK_EXPORT_FORMAT, version: 1, markdown: '# A' };
    for (const value of [
      { ...valid, version: 2 },
      { ...valid, markdown: 42 },
      { format: DECK_EXPORT_FORMAT, version: 1 },
    ]) {
      expect(() => parseDeckExportJson(JSON.stringify(value))).toThrowError(DeckImportError);
    }
    const huge = { ...valid, markdown: 'a'.repeat(MAX_IMPORT_BYTES + 1) };
    expect(() => parseDeckExportJson(JSON.stringify(huge))).toThrow(/larger than/);
  });

  it('accepts a leading BOM in JSON that wraps a BOM-preserved Markdown source', () => {
    const markdown = '\uFEFF# Title';
    const json = `\uFEFF${JSON.stringify({ format: DECK_EXPORT_FORMAT, version: 1, markdown })}`;
    expect(parseDeckExportJson(json).markdown).toBe(markdown);
  });

  it('counts bytes rather than UTF-16 code units', () => {
    expect(utf8ByteLength('🚀')).toBe(4);
    expect(utf8ByteLength('é')).toBe(2);
  });
});
